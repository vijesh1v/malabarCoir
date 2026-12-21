import pg from 'pg';
import { privateDemoAccess } from './private-demo-access.mjs';
import { postgresRfq } from './postgres-rfq.mjs';
import { postgresPreview } from './postgres-preview.mjs';

class SetupError extends Error {}
const role = 'malabar_demo_web';
let pool;
try {
  const env = process.env;
  if (env.MALABAR_DEMO_MODE !== '1') throw new SetupError('The private hosted demo mode is not enabled.');
  const port = Number(env.PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new SetupError('Invalid demo PORT.');
  const hosted = { origin: env.RENDER_EXTERNAL_URL, password: env.MALABAR_DEMO_ACCESS_PASSWORD };
  try { privateDemoAccess(hosted); }
  catch (error) { throw new SetupError(error.message); }
  let url;
  try { url = new URL(env.MALABAR_DEMO_DATABASE_URL); }
  catch { throw new SetupError('Set the restricted demo PostgreSQL URL.'); }
  if (!['postgresql:', 'postgres:'].includes(url.protocol) ||
      !/^malabar_demo_web\.[a-z0-9]+$/.test(url.username) ||
      !/^aws-\d+-[a-z0-9-]+\.pooler\.supabase\.com$/.test(url.hostname) ||
      !url.password || url.pathname !== '/postgres' || url.port !== '5432' || url.search || url.hash)
    throw new SetupError('Use the restricted Supabase session pooler connection on port 5432.');
  const ca = env.MALABAR_DEMO_DATABASE_CA;
  pool = new pg.Pool({
    connectionString: url.href,
    ssl: { rejectUnauthorized: true, ...(ca ? { ca: ca.replaceAll('\\n','\n') } : {}) },
    max: 3, connectionTimeoutMillis: 5000, statement_timeout: 5000, query_timeout: 6000
  });
  pool.on('error', () => console.error('A private demo database connection was lost.'));
  const rfq = postgresRfq(pool, { role, fixtureOnly: true });
  try { await rfq.verifyRole(); }
  catch { throw new SetupError('Could not verify the restricted demo database login, TLS, or migrations.'); }
  const server = postgresPreview(rfq, {
    hosted, onError: () => console.error('A private demo request could not be completed.')
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '0.0.0.0', resolve);
  }).catch(() => { throw new SetupError('Could not start the private demo listener.'); });
  console.log('Private hosted demo is ready.');
  for (const signal of ['SIGINT', 'SIGTERM'])
    process.once(signal, () => server.close(() => void pool.end()));
} catch (error) {
  console.error(error instanceof SetupError ? error.message : 'Could not start the private hosted demo.');
  if (pool) await pool.end();
  process.exitCode = 1;
}
