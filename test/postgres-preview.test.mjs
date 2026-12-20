import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { postgresPreview } from '../src/postgres-preview.mjs';
import { postgresRfq } from '../src/postgres-rfq.mjs';

const sql = path => readFile(new URL('../' + path, import.meta.url), 'utf8');

test('PostgreSQL preview: existing quote form, restricted role and durable sample quote', async t => {
  // The embedded engine runs the exact migrations without cloud credentials.
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec('create role anon; create role authenticated; create role service_role');
  await db.exec(await sql('supabase/migrations/20261220092000_malabar_rfq.sql'));
  await db.exec(await sql('supabase/migrations/20261220094000_malabar_preview_role.sql'));
  await db.exec(await sql('database/staging/sample-catalog.sql'));
  await db.exec(await sql('database/staging/verify.sql'));

  for (const role of ['anon', 'authenticated', 'service_role']) {
    await db.exec('set role ' + role);
    await assert.rejects(db.query('select * from malabar.quotes'), { code: '42501' });
    await db.exec('reset role');
  }

  const rfq = postgresRfq({
    async query(query, values) {
      const { rows, affectedRows } = await db.query(query, values);
      return { rows, rowCount: affectedRows };
    }
  });
  await assert.rejects(rfq.verifyRole(), /restricted/);
  await db.exec('set role malabar_preview');
  await rfq.verifyRole();
  await assert.rejects(db.query('select * from malabar.quotes'), { code: '42501' });
  await assert.rejects(db.query("update malabar.products set active = true"), { code: '42501' });
  await assert.rejects(db.query("delete from malabar.quotes"), { code: '42501' });
  assert.deepEqual((await db.query('select id from malabar.products order by id')).rows.map(row => row.id),
    ['sample-coir-liner', 'sample-coir-mat']);

  let codes;
  const server = postgresPreview(rfq, { deliverDemo: info => { codes = info; } });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const get = (path, headers) => fetch(origin + path, { headers });
  const post = (path, body, source = origin) => fetch(origin + path, {
    method: 'POST', headers: { origin: source, 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });
  const base = {
    company: 'Fixture Wholesale', contact: 'Sample Buyer', email: 'buyer@sample.test',
    phone: '+1 202 555 0123', productId: 'sample-coir-mat', quantity: 24, unit: 'cartons',
    destination: 'Test City', consent: true, product_name: 'Do not use this field'
  };

  const home = await get('/');
  assert.equal(home.status, 200);
  const html = await home.text();
  assert.match(html, /Submit test quote/);
  assert.doesNotMatch(html, /Buyer sign-in/);
  assert.equal((await get('/api/products', { 'x-forwarded-for': '127.0.0.1' })).status, 403);
  assert.equal((await get('/api/products', { 'sec-fetch-site': 'cross-site' })).status, 403);
  for (const path of ['/admin', '/api/admin/quotes', '/buyer/login', '/checkout'])
    assert.equal((await get(path)).status, 404);
  const { categories, products } = await (await get('/api/products')).json();
  assert.equal(categories.length, 2);
  assert.deepEqual(products.map(p => p.id), ['sample-coir-mat', 'sample-coir-liner']);
  assert.equal((await post('/api/quotes', base)).status, 403);
  assert.equal((await post('/api/verification/start', base, 'https://outside.test')).status, 403);
  assert.equal((await post('/api/verification/start', { ...base, email: 'buyer@sample.com' })).status, 400);
  assert.equal((await post('/api/verification/start', { ...base, phone: '+1 202 555 0200' })).status, 400);
  assert.equal(codes, undefined);
  const start = await post('/api/verification/start', base);
  assert.equal(start.status, 201);
  const proof = await start.json();
  const { challengeId } = proof;
  assert.deepEqual(Object.keys(proof), ['challengeId', 'expiresIn']);
  assert.equal((await post('/api/verification/confirm', { challengeId, emailCode: codes.emailCode, phoneCode: codes.emailCode })).status, 400);
  assert.equal((await post('/api/verification/confirm', { challengeId, ...codes })).status, 200);
  assert.equal((await post('/api/quotes', { ...base, challengeId, consent: false })).status, 400);
  assert.equal((await post('/api/quotes', { ...base, challengeId, email: 'different@sample.test' })).status, 403);
  const requests = await Promise.all(Array.from({ length: 2 }, () => post('/api/quotes', { ...base, challengeId })));
  assert.deepEqual(requests.map(r => r.status).sort(), [201, 403]);
  const { reference } = await requests.find(r => r.status === 201).json();
  assert.equal((await post('/api/quotes', { ...base, challengeId })).status, 403);

  const second = { ...base, email: 'buyer2@sample.test', phone: '+1 202 555 0124',
    productId: 'sample-inactive-mat' };
  const verification = await (await post('/api/verification/start', second)).json();
  assert.equal((await post('/api/verification/confirm', { ...verification, ...codes })).status, 200);
  assert.equal((await post('/api/quotes', { ...second, ...verification })).status, 400);
  await assert.rejects(rfq.submit({ ...base, email: 'some@sample.com', message: '' }, new Date().toISOString()), { code: '23514' });
  assert.equal((await get('/api/quotes')).status, 404);

  await db.exec('reset role');
  const { rows } = await db.query(`select id, product_name, sku_snapshot, quantity,
    verification_mode, status from malabar.quotes`);
  assert.deepEqual(rows, [{ id: reference, product_name: 'Sample Coir Doormat',
    sku_snapshot: 'DEMO-MAT-001', quantity: 24, verification_mode: 'local-demo', status: 'new' }]);
});

test('PostgreSQL preview launcher refuses production and non-loopback', async () => {
  const { spawnSync } = await import('node:child_process');
  for (const attempted of [{ NODE_ENV: 'production' }, { HOST: '0.0.0.0' }, { PUBLIC_ORIGIN: 'https://example.test' }]) {
    const result = spawnSync(process.execPath, ['src/postgres-preview-main.mjs'], {
      encoding: 'utf8', env: { ...process.env, ...attempted }
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /non-production/);
  }
});
