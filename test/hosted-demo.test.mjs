import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { postgresPreview } from '../src/postgres-preview.mjs';
import { postgresRfq } from '../src/postgres-rfq.mjs';
import { privateDemoAccess } from '../src/private-demo-access.mjs';

const sql = path => readFile(new URL('../' + path, import.meta.url), 'utf8');
const origin = 'https://malabar-coirs-demo.onrender.com';

test('the hosted demo keeps the site, fixed codes and sample quote writes behind access control', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  for (const path of [
    'supabase/migrations/20261220092000_malabar_rfq.sql',
    'supabase/migrations/20261220094000_malabar_preview_role.sql',
    'supabase/migrations/20261221134000_malabar_demo_web_role.sql',
    'database/staging/sample-catalog.sql'
  ]) await db.exec(await sql(path));
  await db.exec(`insert into malabar.products (id, category_id, name)
                 values ('non-fixture-product', 'sample-doormats', 'Never show')`);
  await db.exec('set role malabar_demo_web');
  const rfq = postgresRfq({
    async query(query, values) {
      const { rows, affectedRows } = await db.query(query, values);
      return { rows, rowCount: affectedRows };
    }
  }, { role:'malabar_demo_web', fixtureOnly:true });
  await rfq.verifyRole();
  assert.equal((await db.query("select pg_has_role(current_user, 'malabar_preview', 'SET') as can_switch")).rows[0].can_switch,false);
  assert.equal((await db.query("select id from malabar.products where id='non-fixture-product'")).rows.length,0);
  await assert.rejects(db.query('select id from malabar.quotes'), { code:'42501' });

  const password = randomBytes(32).toString('base64url');
  const server = postgresPreview(rfq, { hosted: { origin, password } });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const auth = 'Basic ' + Buffer.from('demo:' + password).toString('base64');
  const invoke = (path, { method = 'GET', body, headers = {} } = {}) => new Promise((resolve, reject) => {
    const req = http.request({
      hostname:'127.0.0.1', port:server.address().port, path, method,
      headers: { host:new URL(origin).host, 'x-forwarded-proto':'https', authorization:auth,
        ...(body ? { origin, 'content-type':'application/json' } : {}), ...headers }
    }, res => {
      const data=[];
      res.on('data', c=>data.push(c));res.on('end',()=>resolve({
        status:res.statusCode, headers:res.headers, text:Buffer.concat(data).toString()
      }));
    });
    req.on('error',reject);
    req.end(body ? JSON.stringify(body) : undefined);
  });
  const base = { email:'buyer@example.test',phone:'+12025550123',company:'Sample Company',
    contact:'Sample Buyer',productId:'sample-coir-mat',quantity:8,unit:'cartons',
    destination:'Test destination',consent:true };
  const post = (path, body, headers) => invoke(path, { method:'POST', body, headers });
  for (const path of ['/', '/app.js', '/api/products', '/api/verification/status', '/api/quotes']) {
    const denied = await invoke(path, { headers:{ authorization:'' } });
    assert.equal(denied.status, 401);
    assert.match(denied.headers['www-authenticate'], /^Basic realm=/);
  }
  assert.equal((await invoke('/',{headers:{authorization:'Basic YTpi'}})).status,401);
  assert.equal((await invoke('/',{headers:{'x-forwarded-proto':'http'}})).status,403);
  assert.equal((await invoke('/',{headers:{host:'elsewhere.example'}})).status,403);
  const home = await invoke('/', {headers:{'sec-fetch-site':'cross-site','sec-fetch-mode':'navigate','sec-fetch-dest':'document'}});
  assert.equal(home.status, 200);
  assert.match(home.text, /Private hosted demo/);
  assert.equal(home.headers['cache-control'], 'no-store');
  assert.match(home.headers['x-robots-tag'],/noindex/);
  assert.equal((await invoke('/healthz',{headers:{authorization:''}})).status,200);
  assert.equal((await invoke('/admin')).status,404);
  assert.equal((await invoke('/checkout')).status,404);
  assert.equal((await invoke('/buyer/login')).status,404);
  const items = JSON.parse((await invoke('/api/products')).text);
  assert.equal(items.products.length,2);
  assert.ok(items.products.every(p=>p.id.startsWith('sample-')));
  const settings = JSON.parse((await invoke('/api/verification/status')).text);
  assert.deepEqual(settings,{mode:'hosted-demo',demoCodes:{emailCode:'123456',phoneCode:'654321'}});
  assert.equal((await post('/api/verification/start',base,{authorization:''})).status,401);
  assert.equal((await post('/api/verification/start',base,{origin:'https://elsewhere.example'})).status,403);
  assert.equal((await post('/api/verification/start',{...base,email:'buyer@example.com'})).status,400);
  assert.equal((await post('/api/quotes',base)).status,403);
  const start=await post('/api/verification/start',base);
  assert.equal(start.status,201);
  const {challengeId}=JSON.parse(start.text);
  assert.equal((await post('/api/verification/confirm',{challengeId,emailCode:'111111',phoneCode:'111111'})).status,400);
  assert.equal((await post('/api/verification/confirm',{challengeId,...settings.demoCodes})).status,200);
  assert.equal((await post('/api/quotes',{...base,challengeId},{authorization:''})).status,401);
  const saved=await post('/api/quotes',{...base,challengeId});
  assert.equal(saved.status,201);
  const {reference}=JSON.parse(saved.text);
  assert.equal((await post('/api/quotes',{...base,challengeId})).status,403);
  await db.exec('reset role');
  assert.deepEqual((await db.query('select id, quantity, verification_mode from malabar.quotes')).rows,
    [{id:reference, quantity:8, verification_mode:'local-demo'}]);
});

test('hosted demo refuses insecure origins, weak access passwords, and accidental activation', () => {
  assert.throws(()=>privateDemoAccess({origin:'http://malabar-coirs-demo.onrender.com',password:'a'.repeat(32)}), /HTTPS/);
  assert.throws(()=>privateDemoAccess({origin,password:'123456'}), /password/);
  const { status, stderr }=spawnSync(process.execPath,['src/hosted-demo-main.mjs'], {
    encoding:'utf8', env:{...process.env,MALABAR_DEMO_MODE:''}
  });
  assert.equal(status,1);
  assert.match(stderr,/not enabled/);
});
