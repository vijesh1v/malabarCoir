import { createHash, timingSafeEqual } from 'node:crypto';

export function privateDemoAccess({ origin, password }) {
  if (typeof origin !== 'string' || !/^https:\/\/[a-z0-9][a-z0-9-]*\.onrender\.com$/.test(origin))
    throw new Error('The private demo needs its exact HTTPS Render URL.');
  if (typeof password !== 'string' || !/^[A-Za-z0-9_-]{32,128}$/.test(password))
    throw new Error('Set a long, randomly generated demo access password.');
  const host = new URL(origin).host;
  const digest = value => createHash('sha256').update(value).digest();
  const expected = digest(Buffer.from('demo:' + password));
  return {
    origin,
    isHttpsOrigin: req => req.headers.host === host && req.headers['x-forwarded-proto'] === 'https',
    authorized(req) {
      const auth = req.headers.authorization;
      const token = typeof auth === 'string' && /^Basic ([A-Za-z0-9+/]{1,200}={0,2})$/i.exec(auth)?.[1];
      return Boolean(token && timingSafeEqual(digest(Buffer.from(token, 'base64')), expected));
    }
  };
}
