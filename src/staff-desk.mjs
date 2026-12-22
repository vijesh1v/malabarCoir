import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { validReference } from './staff-quotes.mjs';

const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const token = () => randomBytes(32).toString('base64url');
const hash = value => createHash('sha256').update(value).digest();
const cookieName = '__Secure-malabarStaff';
const ttl = 60 * 60 * 1000;
const css = 'body{margin:0;background:#f3f6f1;color:#183d32;font:16px system-ui,sans-serif;line-height:1.5}header,main{max-width:1050px;margin:auto;padding:1.2rem}header{display:flex;justify-content:space-between;align-items:center;gap:1rem;flex-wrap:wrap}header a{font-weight:700}h1{font-size:clamp(1.8rem,4vw,2.8rem);margin:.3rem 0}h2{margin:.2rem 0;font-size:1.3rem}.card{background:white;border:1px solid #d8e0d8;border-radius:12px;padding:1rem;margin:1rem 0;overflow-wrap:anywhere}.login{max-width:460px;margin:2rem auto}label{display:block;font-weight:600;margin:.7rem 0}input{box-sizing:border-box;width:100%;font:inherit;padding:.7rem;border:1px solid #9aafa1;border-radius:6px}button{font:inherit;font-weight:600;cursor:pointer;padding:.65rem 1rem;background:#245440;color:white;border:1px solid #245440;border-radius:6px}button.decline{background:white;color:#9b2e2e;border-color:#9b2e2e}a{color:#245440}.actions,.search{display:flex;gap:.7rem;align-items:end;flex-wrap:wrap}.search label{flex:1;min-width:200px}.search button{margin-bottom:.7rem}dl{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:.7rem}dt{font-weight:700}dd{margin:0}.badge{font-weight:700;border:1px solid #a5b8a9;border-radius:100px;padding:.2rem .65rem;display:inline-block}.note{font-size:.94rem;color:#53675e}button:focus-visible,a:focus-visible,input:focus-visible{outline:3px solid #e6a84a;outline-offset:2px}';
const html = (title, body) => '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+escape(title)+' | Malabar Coirs</title><link rel="stylesheet" href="/staff/style.css"><header><a href="/staff">Malabar Coirs · Staff desk</a><span>Private demo</span></header><main>'+body+'</main></html>';

function parseCookie(req) {
  const matched = String(req.headers.cookie ?? '').split(';').map(s=>s.trim())
    .filter(s=>s.startsWith(cookieName+'='));
  const value = matched.length === 1 ? matched[0].slice(cookieName.length+1) : '';
  return /^[A-Za-z0-9_-]{43}$/.test(value) ? value : null;
}
function cookie(value, age) {
  return cookieName+'='+value+'; Path=/staff; HttpOnly; Secure; SameSite=Strict; Max-Age='+age;
}
async function form(req) {
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/x-www-form-urlencoded')
    return null;
  if (Number(req.headers['content-length']) > 4096) {req.resume(); return null;}
  const chunks=[]; let size=0;
  for await (const chunk of req.iterator({destroyOnReturn:false})) {
    size+=chunk.length;
    if (size > 4096) {req.resume(); return null;}
    chunks.push(chunk);
  }
  const fields = new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
  if (new Set(fields.keys()).size !== Array.from(fields.keys()).length) return null;
  return fields;
}

export function staffDesk(quotes, { origin, password, buyerPassword, now=Date.now }) {
  if (!/^https:\/\/[a-z0-9][a-z0-9-]*\.onrender\.com$/.test(origin))
    throw new Error('Staff needs the exact HTTPS Render URL.');
  if (typeof password !== 'string' || !/^[A-Za-z0-9_-]{32,128}$/.test(password) || password === buyerPassword)
    throw new Error('Set a separate, randomly generated staff access password.');
  const expected = hash('staff:'+password);
  const sessions = new Map();
  let windowStart=0, attempts=0;
  function clean() {
    const current=now();
    for (const [key, value] of sessions) if (value.expires <= current) sessions.delete(key);
  }
  const loginPage = error => html('Staff sign-in','<section class="card login"><h1>Staff sign-in</h1><p>Review fictional wholesale quote requests. Staff credentials are separate from the buyer demo.</p>'+(error?'<p role="alert">'+escape(error)+'</p>':'')+'<form action="/staff/login" method="post"><label>Username<input name="username" autocomplete="username" required maxlength="64"></label><label>Password<input name="password" type="password" autocomplete="current-password" required maxlength="128"></label><button>Sign in</button></form></section>');
  const field = (title, value) => '<div><dt>'+escape(title)+'</dt><dd>'+escape(value)+'</dd></div>';
  function quoteCard(q, csrf) {
    const decision = q.decision === 'accepted' ? 'Accepted for processing' : q.decision === 'declined' ? 'Declined' : 'New';
    return '<article class="card"><h2>'+escape(q.product_name)+'</h2><p><span class="badge">'+decision+'</span> <span class="note">'+escape(q.id)+'</span></p><dl>'+
      field('Submitted (UTC)',new Date(q.created_at).toISOString())+
      field('Company',q.company)+field('Contact',q.contact)+field('Email',q.email)+field('Phone',q.phone)+
      field('SKU',q.sku_snapshot)+field('Quantity',q.quantity+' '+q.unit)+field('Destination',q.destination)+
      (q.message?field('Details',q.message):'')+'</dl>'+
      (q.decision?'<p class="note">Decision saved '+escape(new Date(q.decided_at).toISOString())+' (UTC).</p>':
        '<form class="actions" method="post" action="/staff/decision"><input type="hidden" name="csrf" value="'+csrf+'"><input type="hidden" name="reference" value="'+escape(q.id)+'"><button type="submit" name="decision" value="accepted">Accept</button><button type="submit" class="decline" name="decision" value="declined">Decline</button></form>')+'</article>';
  }
  function inbox(rows, reference, csrf) {
    return html('Quote inbox','<div class="actions"><h1>Quote inbox</h1><form method="post" action="/staff/logout"><input type="hidden" name="csrf" value="'+csrf+'"><button>Sign out</button></form></div><p>Accept means the request is accepted for staff processing. Decline closes staff review for this demo. Neither action sets a price, confirms an order or sends a message. Decisions cannot be changed in this demo.</p><form class="search" method="get" action="/staff"><label>Quote reference<input name="reference" value="'+escape(reference)+'" placeholder="MC-…" maxlength="39"></label><button>Find quote</button><a href="/staff">Show latest 100</a></form>'+(rows.length ? rows.map(q=>quoteCard(q,csrf)).join('') : '<p class="card" role="status">No matching demo quote requests.</p>'));
  }
  return async (req, res, path, common) => {
    const render = (status, body, extra={}) => {
      // Chromium sends Origin: null on form POSTs governed by no-referrer.
      // Same-origin retains the real Origin for our exact-origin checks, while
      // still withholding the referrer entirely when navigating off-site.
      res.writeHead(status, {...common, 'Referrer-Policy':'same-origin', 'Content-Type':'text/html; charset=utf-8', ...extra});
      res.end(req.method === 'HEAD' ? undefined : body);
    };
    const redirect = (location, extra={}) => render(303,'',{Location:location,...extra});
    const isGet = req.method === 'GET' || req.method === 'HEAD';
    if (path === '/staff/style.css' && isGet) return render(200,css,{'Content-Type':'text/css; charset=utf-8'});
    if (req.method === 'POST' && req.headers.origin !== origin)
      return render(403,html('Request denied','<p>Request origin not allowed.</p>'));
    clean();
    const key = parseCookie(req);
    const session = sessions.get(key);
    if (path === '/staff/login' && req.method === 'POST') {
      if (attempts === 0 || now()-windowStart >= 600000) {windowStart=now(); attempts=0;}
      if (attempts >= 10) {req.resume();return render(429,loginPage('Too many sign-in attempts. Try again later.'),{'Retry-After':'600'});}
      attempts++;
      const data=await form(req);
      const username=data?.get('username') ?? '', supplied=data?.get('password') ?? '';
      if (!data || username !== 'staff' || supplied.length > 128 || !timingSafeEqual(hash(username+':'+supplied),expected))
        return render(401,loginPage('Sign-in details are incorrect.'));
      if (key) sessions.delete(key);
      if (sessions.size >= 128) sessions.delete(sessions.keys().next().value);
      const id=token();
      sessions.set(id,{csrf:token(),expires:now()+ttl});
      attempts=0;
      return redirect('/staff',{'Set-Cookie':cookie(id,ttl/1000)});
    }
    if (!session) {
      if (isGet && (path === '/staff' || path === '/staff/login')) return render(200,loginPage());
      req.resume();
      return render(401,loginPage('Please sign in first.'));
    }
    if (isGet && path === '/staff/login') return redirect('/staff');
    if (isGet && path === '/staff') {
      const query = req.url.includes('?') ? new URLSearchParams(req.url.split('?').slice(1).join('?')) : new URLSearchParams();
      const reference = (query.get('reference') || '').trim();
      if (reference && !validReference(reference))
        return render(400,html('Invalid reference','<p>Enter a complete MC quote reference.</p><a href="/staff">Back to quote inbox</a>'));
      return render(200,inbox(await quotes.list(reference || null),reference,session.csrf));
    }
    if (req.method === 'POST' && (path === '/staff/decision' || path === '/staff/logout')) {
      const data=await form(req);
      if (!data || data.get('csrf') !== session.csrf)
        return render(403,html('Request denied','<p>Request not authorized.</p><a href="/staff">Back to quote inbox</a>'));
      if (path === '/staff/logout') {
        sessions.delete(key);
        return redirect('/staff',{'Set-Cookie':cookie('',0)});
      }
      const reference=data.get('reference'), decision=data.get('decision');
      if (!validReference(reference) || !['accepted','declined'].includes(decision))
        return render(400,html('Invalid decision','<p>Invalid quote reference or decision.</p><a href="/staff">Back to quote inbox</a>'));
      if (!await quotes.decide(reference, decision))
        return render(409,html('Decision not changed','<p>The quote does not exist or already has a saved decision.</p><a href="/staff">Back to quote inbox</a>'));
      return redirect('/staff?reference='+encodeURIComponent(reference));
    }
    return render(404,html('Not found','<p>Not found.</p><a href="/staff">Back to quote inbox</a>'));
  };
}
