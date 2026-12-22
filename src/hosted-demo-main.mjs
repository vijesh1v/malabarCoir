import pg from 'pg';
import { staffQuotes } from './staff-quotes.mjs';
import { staffDesk } from './staff-desk.mjs';
import { privateDemoAccess } from './private-demo-access.mjs';
import { postgresRfq } from './postgres-rfq.mjs';
import { postgresPreview } from './postgres-preview.mjs';

function databaseStartupReason(error) {
  const codes = {
    28000: 'authentication-rejected', '28P01': 'password-rejected',
    42501: 'role-permission-denied', '3F000': 'schema-not-found', '42P01': 'catalog-table-not-found',
    '3D000': 'database-not-found', '57P03': 'database-not-accepting-connections',
    XX000: 'database-or-pooler-internal-error',
    SELF_SIGNED_CERT_IN_CHAIN: 'tls-untrusted-certificate-chain',
    DEPTH_ZERO_SELF_SIGNED_CERT: 'tls-untrusted-server-certificate',
    UNABLE_TO_VERIFY_LEAF_SIGNATURE: 'tls-untrusted-server-certificate',
    UNABLE_TO_GET_ISSUER_CERT: 'tls-issuer-certificate-not-found',
    UNABLE_TO_GET_ISSUER_CERT_LOCALLY: 'tls-issuer-certificate-not-found',
    CERT_HAS_EXPIRED: 'tls-certificate-expired',
    ERR_TLS_CERT_ALTNAME_INVALID: 'tls-hostname-mismatch',
    ERR_OSSL_PEM_NO_START_LINE: 'tls-ca-not-valid-pem',
    ERR_OSSL_PEM_BAD_END_LINE: 'tls-ca-not-valid-pem',
    ENOTFOUND: 'pooler-dns-lookup-failed', EAI_AGAIN: 'pooler-dns-lookup-failed',
    ETIMEDOUT: 'connection-timeout', ECONNREFUSED: 'connection-refused',
    ECONNRESET: 'connection-reset', ENETUNREACH: 'network-unreachable',
    57014: 'database-query-canceled'
  };
  for (const entry of [error, error?.cause]) {
    if (typeof entry?.code === 'string' && Object.hasOwn(codes, entry.code))
      return codes[entry.code];
    if (entry?.message === 'Connection terminated due to connection timeout' ||
        entry?.message === 'timeout expired') return 'connection-timeout';
    if (entry?.message === 'The preview requires its restricted database role.')
      return 'unexpected-role-or-row-security';
  }
  return 'unclassified';
}

class SetupError extends Error {}
const role = 'malabar_demo_web';
let pool;
let staffPool;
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
  catch (error) {
    // Do not log raw driver messages: they can contain connection details.
    throw new SetupError('Could not verify the restricted demo database login, TLS, or migrations. Diagnostic: ' +
      databaseStartupReason(error) + '.');
  }
  let staff;
  if (env.MALABAR_STAFF_MODE === '1') {
    let staffUrl;
    try { staffUrl = new URL(env.MALABAR_STAFF_DATABASE_URL); }
    catch { throw new SetupError('Set the restricted staff PostgreSQL URL.'); }
    if (!['postgresql:', 'postgres:'].includes(staffUrl.protocol) ||
        staffUrl.username !== url.username.replace(/^malabar_demo_web\./,'malabar_demo_staff.') ||
        staffUrl.hostname !== url.hostname || staffUrl.pathname !== '/postgres' || staffUrl.port !== '5432' ||
        !staffUrl.password || staffUrl.search || staffUrl.hash ||
        decodeURIComponent(staffUrl.password) === decodeURIComponent(url.password) ||
        decodeURIComponent(staffUrl.password) === env.MALABAR_STAFF_ACCESS_PASSWORD)
      throw new SetupError('Use the separate staff login on the same restricted Supabase session pooler.');
    staffPool = new pg.Pool({connectionString:staffUrl.href,
      ssl:{rejectUnauthorized:true, ...(ca ? {ca:ca.replaceAll('\\n','\n')} : {})},
      max:2, connectionTimeoutMillis:5000, statement_timeout:5000, query_timeout:6000});
    staffPool.on('error',()=>console.error('A private staff database connection was lost.'));
    const quotes=staffQuotes(staffPool);
    try { staff=staffDesk(quotes,{origin:hosted.origin,password:env.MALABAR_STAFF_ACCESS_PASSWORD,buyerPassword:hosted.password}); }
    catch (error) { throw new SetupError(error.message); }
    try { await quotes.verifyRole(); }
    catch (error) { throw new SetupError('Could not verify staff database login, TLS, or migration. Diagnostic: '+databaseStartupReason(error)+'.'); }
  }
  const server = postgresPreview(rfq, {
    hosted, staff, onError: () => console.error('A private demo request could not be completed.')
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '0.0.0.0', resolve);
  }).catch(() => { throw new SetupError('Could not start the private demo listener.'); });
  console.log('Private hosted demo is ready.');
  for (const signal of ['SIGINT', 'SIGTERM'])
    process.once(signal, () => server.close(() => void Promise.all([pool.end(), staffPool?.end()])));
} catch (error) {
  console.error(error instanceof SetupError ? error.message : 'Could not start the private hosted demo.');
  if (pool) await pool.end();
  if (staffPool) await staffPool.end();
  process.exitCode = 1;
}
