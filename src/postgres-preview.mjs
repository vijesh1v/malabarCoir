import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { sampleArt } from './catalog-art.mjs';
import { demoVerification, loopbackPeer, normalizeContacts } from './verification.mjs';
import { headers, validate, readJson } from './rfq-http.mjs';
import { privateDemoAccess } from './private-demo-access.mjs';

const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/catalog-ui.js', ['catalog-ui.js', 'text/javascript; charset=utf-8']],
  ['/contact.js', ['contact.js', 'text/javascript; charset=utf-8']],
  ['/coir.svg', ['coir.svg', 'image/svg+xml']]
].map(([route, [file, type]]) => {
  const fileData = readFileSync(new URL('../public/' + file, import.meta.url));
  const body = route === '/' ? Buffer.from(fileData.toString('utf8')
    .replace(/<a href="\/buyer\/login">Buyer sign-in<\/a>/g, '')
    .replace('Use sample contact details only.', 'Use a fictional email ending in .test and a test phone from +1 202 555 0100 to +1 202 555 0199.')
    .replace('+1 or +91.', '+1 202 555 0123.')) : fileData;
  return [route, { type, body }];
}));
const writePaths = new Set(['/api/verification/start', '/api/verification/confirm', '/api/quotes']);

function fictional(contacts) {
  return contacts && /[.]test$/.test(contacts.email.split('@')[1])
    && /^\+120255501\d{2}$/.test(contacts.phone);
}

export function postgresPreview(rfq, { deliverDemo, hosted, staff, onError = () => {} }) {
  const access = hosted ? privateDemoAccess(hosted) : null;
  const demoCodes = access ? { emailCode: '123456', phoneCode: '654321' } : null;
  const verification = demoVerification(access ? () => {} : deliverDemo, Date.now, demoCodes);
  const windows = new Map();
  return createServer({ requestTimeout: 12000, headersTimeout: 8000, maxHeaderSize: 8192 }, async (req, res) => {
    const guardedHeaders = access ? { ...headers, 'X-Robots-Tag': 'noindex, nofollow',
      'Strict-Transport-Security': 'max-age=31536000' } : headers;
    const send = (status, payload, extra = {}) => {
      res.writeHead(status, { ...guardedHeaders, ...extra, 'Content-Type': 'application/json; charset=utf-8' });
      res.end(req.method === 'HEAD' ? undefined : JSON.stringify(payload));
    };
    const asset = (type, body) => {
      res.writeHead(200, { ...guardedHeaders, 'Content-Type': type, 'Content-Length': body.length });
      res.end(req.method === 'HEAD' ? undefined : body);
    };
    const path = (req.url || '').split('?')[0];
    const host = '127.0.0.1:' + req.socket.localPort;
    const ownOrigin = access?.origin ?? 'http://' + host;
    if (access && path === '/healthz' && (req.method === 'GET' || req.method === 'HEAD'))
      return send(200, { status: 'ok' });
    const crossSite = req.headers['sec-fetch-site'] === 'cross-site';
    const staffRoute = access && staff && (path === '/staff' || path.startsWith('/staff/'));
    const topLevelDemoLink = access && (path === '/' || (staffRoute && path === '/staff')) && req.method === 'GET' &&
      req.headers['sec-fetch-mode'] === 'navigate' && req.headers['sec-fetch-dest'] === 'document';
    if ((crossSite && !topLevelDemoLink) ||
        (!access && (!loopbackPeer(req) || req.headers.host !== host)) ||
        (access && !access.isHttpsOrigin(req)))
      return send(403, { error: 'This request is not allowed in the preview.' });
    if (staffRoute) {
      try { return await staff(req, res, path, guardedHeaders); }
      catch { onError(); if (!res.headersSent && !res.destroyed) return send(503, { error: 'Staff service unavailable.' }); return; }
    }
    if (access && !access.authorized(req)) return send(401, { error: 'Private demo sign-in required.' },
      { 'WWW-Authenticate': 'Basic realm="Malabar Coirs Private Demo", charset="UTF-8"' });
    try {
      if (req.method === 'GET' || req.method === 'HEAD') {
        if (assets.has(path)) {
          const { type, body } = assets.get(path);
          if (access && path === '/') return asset(type, Buffer.from(body.toString('utf8')
            .replace('<a href="#quote">Request a Quote</a></nav>', '<a href="#quote">Request a Quote</a>' + (staff ? '<a href="/staff">Staff sign-in</a>' : '') + '</nav>')
            .replace('Private test build', 'Private hosted demo')
            .replace('No email or SMS is sent in local demo mode.', 'Fixed test codes only. No email or SMS is sent. Do not enter real customer data.')));
          return asset(type, body);
        }
        const match = /^\/media\/sample-catalog\/([a-z0-9-]{1,55})\.svg$/.exec(path);
        if (match) {
          const svg = sampleArt(match[1]);
          if (svg) return asset('image/svg+xml', Buffer.from(svg));
        }
      }
      if (req.method === 'GET' && path === '/api/products') return send(200, await rfq.catalog());
      if (req.method === 'GET' && path === '/api/contact') return send(200, { links: [] });
      if (req.method === 'GET' && path === '/api/verification/status') return send(200, access ? { mode: 'hosted-demo', demoCodes } : { mode: 'local-demo' });
      if (req.method !== 'POST' || !writePaths.has(path)) return send(404, { error: 'Not found.' });
      if (req.headers.origin !== ownOrigin) return send(403, { error: 'Request origin not allowed.' });
      if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json')
        return send(415, { error: 'Send JSON.' });
      if (Number(req.headers['content-length']) > 8192) {
        req.resume();
        return send(413, { error: 'Request is too large.' });
      }
      const now = Date.now();
      const entry = windows.get(path);
      const current = entry && entry.end > now ? entry : { count: 0, end: now + 600000 };
      if (current.count >= 24) return send(429, { error: 'Too many requests. Try again later.' });
      current.count++;
      windows.set(path, current);
      const { body, oversize } = await readJson(req);
      if (oversize) return send(413, { error: 'Request is too large.' });
      if (path === '/api/verification/start') {
        if (!fictional(normalizeContacts(body)))
          return send(400, { error: 'Use a .test email and a fictional +1 202 555 01xx number.' });
        const result = await verification.create(body);
        return send(result.status, result.body ?? { error: result.error });
      }
      if (path === '/api/verification/confirm') {
        const result = verification.verify(body);
        return send(result.status, result.body ?? { error: result.error });
      }
      const q = validate(body, () => true);
      if (!fictional(q) || q.message.includes('\0'))
        return send(400, { error: 'Check the sample contact details, product, quantity and consent.' });
      const verifiedAt = verification.check(body.challengeId, q);
      if (!verifiedAt) return send(403, {
        error: 'Verify both contact details before submitting.', code: 'verification_required'
      });
      // Claim this proof synchronously before awaiting PostgreSQL, including on
      // failed/uncertain writes. Parallel submissions must not save twice.
      verification.consume(body.challengeId);
      const reference = await rfq.submit(q, verifiedAt);
      if (!reference) return send(400, {
        error: 'This product is no longer available. Reload the catalog and verify again.',
        code: 'verification_required'
      });
      return send(201, { reference });
    } catch {
      onError();
      if (!res.headersSent && !res.destroyed) send(503, {
        error: path === '/api/quotes'
          ? 'Could not confirm whether the test quote was saved. Check the staging database before retrying.'
          : 'The staging service is unavailable.',
        ...(path === '/api/quotes' ? { code: 'verification_required' } : {})
      });
    }
  });
}
