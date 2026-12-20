import { readFileSync } from 'node:fs';
import pg from 'pg';
import { postgresRfq } from './postgres-rfq.mjs';
import { postgresPreview } from './postgres-preview.mjs';

class PreviewSetupError extends Error {}

let pool;
try {
  const env = process.env;
  if (env.NODE_ENV === 'production' || env.PUBLIC_ORIGIN || (env.HOST && env.HOST !== '127.0.0.1'))
    throw new PreviewSetupError('Use loopback HOST with no PUBLIC_ORIGIN in a non-production environment.');
  const port = Number(env.PORT || 3001);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new PreviewSetupError('Set PORT to a valid port.');
  if (!env.MALABAR_PREVIEW_DATABASE_URL) throw new PreviewSetupError('Set MALABAR_PREVIEW_DATABASE_URL.');
  let url;
  try { url = new URL(env.MALABAR_PREVIEW_DATABASE_URL); }
  catch { throw new PreviewSetupError('Invalid MALABAR_PREVIEW_DATABASE_URL.'); }
  if (!['postgresql:', 'postgres:'].includes(url.protocol) || url.search || url.hash ||
      !url.hostname || !url.password || !/^\/[^/]+$/.test(url.pathname) ||
      !/^malabar_preview(?:\.[a-z0-9]+)?$/.test(url.username))
    throw new PreviewSetupError('Use a malabar_preview PostgreSQL URL with a password and no query options.');
  const useLocalPlaintext = env.MALABAR_LOCAL_DB_INSECURE === '1';
  if (useLocalPlaintext && url.hostname !== '127.0.0.1')
    throw new PreviewSetupError('Unencrypted database connections are allowed only to local PostgreSQL.');
  let ca;
  try { if (env.MALABAR_DB_CA_FILE) ca = readFileSync(env.MALABAR_DB_CA_FILE, 'utf8'); }
  catch { throw new PreviewSetupError('Could not read MALABAR_DB_CA_FILE.'); }
  pool = new pg.Pool({
    connectionString: url.href,
    port: Number(url.port || 5432),
    ssl: useLocalPlaintext ? false : { rejectUnauthorized: true, ...(ca ? { ca } : {}) },
    max: 3, connectionTimeoutMillis: 5000, statement_timeout: 5000, query_timeout: 6000
  });
  pool.on('error', () => console.error('A staging database connection was lost.'));
  const rfq = postgresRfq(pool);
  try { await rfq.verifyRole(); }
  catch { throw new PreviewSetupError('Could not verify the staging database, TLS, migrations and restricted login.'); }
  const server = postgresPreview(rfq, {
    deliverDemo: ({ emailCode, phoneCode }) => console.log(
      '[LOCAL POSTGRES TEST ONLY] Email code: ' + emailCode + ' | Phone code: ' + phoneCode
    ),
    onError: () => console.error('The staging preview could not complete a request.')
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  }).catch(() => { throw new PreviewSetupError('Could not bind the preview to the local port.'); });
  console.log('Malabar Coirs PostgreSQL preview: http://127.0.0.1:' + port);
  for (const signal of ['SIGINT', 'SIGTERM'])
    process.once(signal, () => server.close(() => void pool.end()));
} catch (error) {
  // Only messages generated above are printed. Never print pg error details or a URL.
  console.error(error instanceof PreviewSetupError ? error.message : 'Could not start the staging preview.');
  if (pool) await pool.end();
  process.exitCode = 1;
}
