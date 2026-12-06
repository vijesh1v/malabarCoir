import { shipmentJoin,shipmentState,shipmentDetail } from './shipping.mjs';
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { prepareCheckout,latestPaymentJoin,paymentFields } from './checkout.mjs';

const derive=promisify(scrypt);
const hash=value=>createHash('sha256').update(value).digest('hex');
const random=()=>randomBytes(32).toString('hex');
const tokenPattern=/^[0-9a-f]{64}$/;
const sessionMs=4*60*60_000, inviteMs=24*60*60_000;
const options={N:32768,r:8,p:3,maxmem:64*1024*1024};
const cookie='malabar_demo_buyer';
const validPassword=value=>typeof value==='string' && value.length>=14 && Buffer.byteLength(value)<=256;
const fail=(status,error)=>({status,payload:{error}});
const done=(payload,status=200)=>({status,payload});

function cents(value){
  if(typeof value!=='string' || !/^\d{1,7}(?:\.\d{1,2})?$/.test(value))return null;
  const [whole,part='']=value.split('.');
  const integer=Number(whole)*100+Number(part.padEnd(2,'0'));
  return integer>0?integer:null;
}

export function prepareBuyerWorkflow(db,{demoOrigin,readJson,returningQuotes}){
  const lookup=db.prepare('SELECT id,status,email,phone,verification_mode FROM quotes WHERE id=?');
  const account=db.prepare('SELECT email,salt,digest FROM demo_buyers WHERE email=?');
  const addAccount=db.prepare('INSERT INTO demo_buyers(email,salt,digest) VALUES (?,?,?)');
  const price=db.prepare('SELECT total_cents,currency,terms,approved_at FROM demo_approvals WHERE quote_id=?');
  const addPrice=db.prepare('INSERT INTO demo_approvals(quote_id,total_cents,currency,terms,approved_at) VALUES (?,?,?,?,?)');
  const updateQuote=db.prepare("UPDATE quotes SET status='approved' WHERE id=? AND status='new'");
  const invite=db.prepare('SELECT i.email,i.expires_at FROM demo_invites i JOIN quotes q ON q.id=i.quote_id WHERE i.digest=? AND q.status=\'approved\' AND q.verification_mode=\'local-demo\'');
  const putInvite=db.prepare('INSERT INTO demo_invites(quote_id,email,digest,expires_at) VALUES (?,?,?,?) ON CONFLICT(quote_id) DO UPDATE SET digest=excluded.digest,expires_at=excluded.expires_at');
  const removeInvites=db.prepare('DELETE FROM demo_invites WHERE email=?');
  const checkout=prepareCheckout(db);
  const mine=db.prepare(`SELECT q.id,q.status,q.created_at,q.company,q.contact,q.message,q.quantity,q.unit,q.destination,
    COALESCE(q.product_name,p.name,q.product_id) AS product_name,a.total_cents,a.currency,a.terms,a.approved_at,`+paymentFields+','+shipmentState+','+shipmentDetail+`
    FROM quotes q LEFT JOIN demo_approvals a ON q.id=a.quote_id LEFT JOIN products p ON p.id=q.product_id `+latestPaymentJoin+shipmentJoin+`
    WHERE q.email=? AND q.verification_mode='local-demo' ORDER BY q.created_at DESC,q.id DESC LIMIT ? OFFSET ?`);
  const sessions=new Map(), limits=new Map(), dummySalt=random();
  let busy=0;

  function issue(req,res,email){
    const now=Date.now();
    for(const [k,v] of sessions)if(v.until<=now)sessions.delete(k);
    const previous=sessionKey(req);
    if(previous)sessions.delete(previous);
    if(sessions.size>=128)sessions.delete(sessions.keys().next().value);
    const secret=random();
    sessions.set(hash(secret),{email,until:now+sessionMs});
    res.setHeader('Set-Cookie',cookie+'='+secret+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+sessionMs/1000);
  }
  function sessionKey(req){
    const matches=(req.headers.cookie||'').split(';').map(x=>x.trim()).filter(x=>x.startsWith(cookie+'='));
    const token=matches.length===1?matches[0].slice(cookie.length+1):'';
    return tokenPattern.test(token)?hash(token):null;
  }
  function session(req){
    const key=sessionKey(req), found=sessions.get(key);
    if(!found)return null;
    if(found.until<=Date.now()){sessions.delete(key);return null;}
    return found;
  }
  function allow(req){
    const now=Date.now(), ip=req.socket.remoteAddress||'unknown';
    for(const [k,v] of limits)if(v.until<=now)limits.delete(k);
    if(busy>=2 || (!limits.has(ip) && limits.size>=256))return false;
    const limit=limits.get(ip)??{until:now+15*60_000,n:0};
    if(limit.n>=12)return false;
    limit.n++;limits.set(ip,limit);return true;
  }

  function approvalInfo(req,quote){
    if(!demoOrigin(req)||quote.verification_mode!=='local-demo')return null;
    return {price:price.get(quote.id)??null};
  }
  function approve(req,id,body){
    if(!demoOrigin(req))return fail(503,'Approvals are available only in the local demo.');
    const quote=lookup.get(id);
    if(!quote)return fail(404,'Quote not found.');
    if(quote.verification_mode!=='local-demo')return fail(409,'Submit a new verified demo quote before approving.');
    const existing=price.get(id);
    const resend=body.action==='new-preview';
    if(resend && (!existing || quote.status!=='approved'))return fail(409,'Approve this quote first.');
    if(!resend && (existing || quote.status!=='new'))return fail(409,'This quote has already been processed.');
    const total=resend?existing.total_cents:cents(body.total);
    const currency=resend?existing.currency:body.currency;
    const terms=resend?existing.terms:typeof body.terms==='string'?body.terms.trim():'';
    if(total===null || !['USD','INR'].includes(currency) || !terms || terms.length>800 || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(terms))
      return fail(400,'Enter a positive total (up to two decimals), currency, and what the price includes.');
    const amount=currency+' '+(total/100).toFixed(2);
    const hasAccount=!!account.get(quote.email);
    const token=hasAccount?null:random();
    const buyerPath=token?'/buyer#invite='+token:'/buyer/login';
    db.exec('BEGIN IMMEDIATE');
    try{
      if(!resend){
        if(updateQuote.run(id).changes!==1){db.exec('ROLLBACK');return fail(409,'This quote has already been processed.');}
        addPrice.run(id,total,currency,terms,new Date().toISOString());
      }
      if(token)putInvite.run(id,quote.email,hash(token),Date.now()+inviteMs);
      db.exec('COMMIT');
    }catch(error){db.exec('ROLLBACK');throw error;}
    return done({buyerPath,emailTo:quote.email,phoneTo:quote.phone,
      emailSubject:'Malabar Coirs quote '+id+' is ready',
      emailBody:'Your approved quote '+id+' totals '+amount+'. Review the quote and its terms in your buyer account. '+(token?'Set your own password using the one-time link below (expires in 24 hours).':'Sign in with your existing buyer account.'),
      smsBody:'Malabar Coirs: Quote '+id+' is ready. Check your email for details. No payment has been taken.'
    },resend?200:201);
  }

  async function handle(req,res,path,send){
    const origin=demoOrigin(req);
    if(!origin)return send(503,{error:'The buyer portal is available only in the local demo.'});
    const received=req.headers.origin;
    if(req.headers['sec-fetch-site']==='cross-site'||(received && received!==origin)||
       (req.method==='POST' && received!==origin))return send(403,{error:'Request origin not allowed.'});
    const current=session(req);
    if(req.method==='GET' && path==='/api/buyer/session')return send(200,{authenticated:!!current,...(current?{repeatQuote:returningQuotes.profile(current.email)}:{})});
    if(req.method==='GET' && path==='/api/buyer/quotes'){
      if(!current)return send(401,{error:'Sign in first.'});
      const raw=new URL(req.url,origin).searchParams.get('page')??'1';
      if(!/^[1-9]\d{0,4}$/.test(raw))return send(400,{error:'Invalid orders page.'});
      const page=Number(raw), rows=mine.all(current.email,26,(page-1)*25);
      return send(200,{quotes:rows.slice(0,25),page,hasNext:rows.length>25});
    }
    const newQuote=path==='/api/buyer/quotes'&&req.method==='POST';
    if(newQuote||path==='/api/buyer/checkout'||path.startsWith('/api/buyer/checkout/')){
      if(!current)return send(401,{error:'Sign in first.'});
      let body={};
      if(req.method==='POST'){
        if(req.headers['content-type']?.split(';')[0].trim().toLowerCase()!=='application/json')return send(415,{error:'Send JSON.'});
        if(Number(req.headers['content-length'])>8192){req.resume();return send(413,{error:'Request is too large.'});}
        const input=await readJson(req);
        if(input.oversize)return send(413,{error:'Request is too large.'});
        if(!input.body||typeof input.body!=='object'||Array.isArray(input.body))return send(400,{error:newQuote?'Enter valid quote details.':'Enter valid checkout details.'});
        if(session(req)!==current)return send(401,{error:'Sign in again.'});
        body=input.body;
      }
      const response=newQuote?returningQuotes.submit(current.email,body):checkout.action(req.method,path,body,current.email);
      return send(response.status,response.payload);
    }
    if(req.method==='POST' && path==='/api/buyer/logout'){
      const key=sessionKey(req);if(key)sessions.delete(key);
      res.setHeader('Set-Cookie',cookie+'=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0');
      return send(200,{ok:true});
    }
    if(req.method!=='POST'||!['/api/buyer/register','/api/buyer/login'].includes(path))return send(404,{error:'Not found.'});
    if(req.headers['content-type']?.split(';')[0].trim().toLowerCase()!=='application/json')return send(415,{error:'Send JSON.'});
    if(Number(req.headers['content-length'])>8192){req.resume();return send(413,{error:'Request is too large.'});}
    const input=await readJson(req), body=input.body;
    if(input.oversize)return send(413,{error:'Request is too large.'});
    if(!body||typeof body!=='object'||Array.isArray(body))return send(400,{error:'Enter valid account details.'});
    if(!allow(req))return send(429,{error:'Too many attempts. Try again later.'});
    if(path.endsWith('/register')){
      if(typeof body.token!=='string'||!tokenPattern.test(body.token)||!validPassword(body.password))
        return send(400,{error:'Use an invitation and a unique passphrase of at least 14 characters (maximum 256 bytes).'});
      const digest=hash(body.token), pending=invite.get(digest);
      const expired=()=>send(400,{error:'This link is invalid, expired, or already used. Sign in or request a fresh invitation.'});
      if(!pending || pending.expires_at<=Date.now() || account.get(pending.email))return expired();
      const salt=random();
      busy++;
      let saved;
      try{saved=(await derive(body.password,salt,64,options)).toString('hex');}finally{busy--;}
      // Recheck and consume under the same database write lock.
      db.exec('BEGIN IMMEDIATE');
      let fresh;
      try{
        fresh=invite.get(digest);
        if(!fresh || fresh.expires_at<=Date.now() || account.get(fresh.email)){db.exec('ROLLBACK');return expired();}
        addAccount.run(fresh.email,salt,saved);removeInvites.run(fresh.email);db.exec('COMMIT');
      }catch(error){db.exec('ROLLBACK');throw error;}
      issue(req,res,fresh.email);return send(201,{authenticated:true});
    }
    const raw=typeof body.email==='string'?body.email.trim():'';
    const at=raw.lastIndexOf('@');
    if(at<1||raw.length>254||typeof body.password!=='string'||Buffer.byteLength(body.password)>256)
      return send(400,{error:'Enter your email and password.'});
    const user=account.get(raw.slice(0,at+1)+raw.slice(at+1).toLowerCase());
    busy++;
    let derived;
    try{derived=await derive(body.password,user?.salt??dummySalt,64,options);}finally{busy--;}
    const match=timingSafeEqual(derived,Buffer.from(user?.digest??'0'.repeat(128),'hex'));
    if(!user||!match)return send(401,{error:'Incorrect email or password.'});
    limits.delete(req.socket.remoteAddress||'unknown');
    issue(req,res,user.email);return send(200,{authenticated:true});
  }
  return {approve,approvalInfo,handle};
}
