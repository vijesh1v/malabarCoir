import { prepareShipping } from './shipping.mjs';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { adminApi, adminOrigin, catalogStore } from './admin.mjs';
import { demoVerification,loopbackPeer,normalizeContacts } from './verification.mjs';
import { prepareBuyerWorkflow } from './buyer.mjs';
import { publicContact } from './contact.mjs';
const assets=new Map([
  ['/', ['index.html','text/html; charset=utf-8']],
  ['/styles.css',['styles.css','text/css; charset=utf-8']],
  ['/contact.js',['contact.js','text/javascript; charset=utf-8']],
  ['/app.js',['app.js','text/javascript; charset=utf-8']],
  ['/checkout',['checkout.html','text/html; charset=utf-8']],
  ['/checkout.js',['checkout.js','text/javascript; charset=utf-8']],
  ['/buyer',['buyer.html','text/html; charset=utf-8']],
  ['/buyer.js',['buyer.js','text/javascript; charset=utf-8']],
  ['/admin',['admin.html','text/html; charset=utf-8']],
  ['/admin/',['admin.html','text/html; charset=utf-8']],
  ['/admin.js',['admin.js','text/javascript; charset=utf-8']],
  ['/admin.css',['admin.css','text/css; charset=utf-8']],
  ['/coir.svg',['coir.svg','image/svg+xml']]
].map(([route,[name,mime]])=>[route,{body:readFileSync(new URL('../public/'+name,import.meta.url)),mime}]));
const headers={
  'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY',
  'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  'Permissions-Policy':'camera=(), microphone=(), geolocation=()','Cache-Control':'no-store'
};
const units=new Set(['pieces','cartons','kilograms','pallets']);
function validate(value, hasProduct) {
  if(!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const limits={company:120,contact:100,productId:55,unit:20,destination:120,message:1200};
  const result={};
  for(const [field,max] of Object.entries(limits)){
    const raw=value[field] ?? '';
    if(typeof raw!=='string') return null;
    const v=raw.trim();
    if(v.length>max || (!v && field!=='message') || (field!=='message' && /[\x00-\x1f\x7f]/.test(v))) return null;
    result[field]=v;
  }
  const contacts=normalizeContacts(value);
  if(!contacts || !hasProduct(result.productId) || !units.has(result.unit)) return null;
  const q=value.quantity;
  if(!Number.isSafeInteger(q) || q<1 || q>1000000) return null;
  if(value.consent!==true) return null;
  result.quantity=q;
  return {...result,...contacts};
}
async function readJson(req) {
  const chunks=[];
  let size=0;
  for await(const chunk of req.iterator({destroyOnReturn:false})){
    size+=chunk.length;
    if(size>8192){req.resume();return {oversize:true};}
    chunks.push(chunk);
  }
  try{return {body:JSON.parse(Buffer.concat(chunks).toString('utf8'))};}
  catch{return {};}
}
export function app(db,{allowedOrigin, rateMax=12, contactEnv,deliverDemo}={}) {
  const contactLinks=publicContact(contactEnv);
  const windows=new Map();
  const verification=!allowedOrigin && typeof deliverDemo==='function' ? demoVerification(deliverDemo) : null;
  const quoteRoutes=new Set(['/api/quotes','/api/verification/start','/api/verification/confirm']);
  const demoRequest=req=>verification && loopbackPeer(req) && adminOrigin(req,undefined);
  const products=catalogStore(db);
  const buyerWorkflow=prepareBuyerWorkflow(db,{demoOrigin:demoRequest,readJson});
  const shipping=prepareShipping(db,{demoOrigin:demoRequest});
  const handleAdmin=adminApi(db,{allowedOrigin,buyerWorkflow,shipping});
  const productName=db.prepare('SELECT name FROM products WHERE id=?');
  const insert=db.prepare('INSERT INTO quotes (id,created_at,company,contact,email,product_id,quantity,unit,destination,message,phone,verified_at,verification_mode,product_name) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
  return createServer({requestTimeout:12000,headersTimeout:8000,maxHeaderSize:8192},async(req,res)=>{
    const send=(status,payload)=>{res.writeHead(status,{...headers,'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(payload));};
    const path=(req.url || '').split('?')[0];
    try{
      if(path.startsWith('/api/buyer/'))return await buyerWorkflow.handle(req,res,path,send);
      if(path.startsWith('/api/admin/'))return await handleAdmin(req,res,path,send);
      if((path==='/admin' || path==='/admin/') && !adminOrigin(req,allowedOrigin))
        return send(403,{error:'Admin requires a local or configured HTTPS origin.'});
      if((req.method==='GET' || req.method==='HEAD') && path.startsWith('/media/products/')){
        const match=/^\/media\/products\/([a-z0-9-]{36})\.webp$/.exec(path);
        const photo=match?products.photo(match[1]):null;
        if(!photo)return send(404,{error:'Photo not found.'});
        res.writeHead(200,{...headers,'Content-Type':'image/webp','Content-Length':photo.byteLength});
        return res.end(req.method==='HEAD'?undefined:photo);
      }
      if((req.method==='GET'||req.method==='HEAD') && assets.has(path)){
        const {body,mime}=assets.get(path);
        res.writeHead(200,{...headers,'Content-Type':mime,'Content-Length':body.length});
        return res.end(req.method==='HEAD'?undefined:body);
      }
      if(req.method==='GET' && path==='/api/contact')return send(200,{links:contactLinks});
      if(req.method==='GET' && path==='/api/products')return send(200,{products:products.list()});
      if(req.method==='GET' && path==='/health'){
        db.prepare('SELECT 1').get();
        return send(200,{status:'ok'});
      }
      if(req.method==='GET' && path==='/api/verification/status')return send(200,{mode:demoRequest(req)?'local-demo':'unavailable'});
      if(!quoteRoutes.has(path) || req.method!=='POST')return send(404,{error:'Not found.'});
      const origin=req.headers.origin;
      const expected=demoRequest(req);
      if(!expected)return send(503,{error:'Buyer contact verification is not available.'});
      if(req.headers['sec-fetch-site']==='cross-site' || origin!==expected)return send(403,{error:'Request origin not allowed.'});
      if(req.headers['content-type']?.split(';')[0].trim().toLowerCase()!=='application/json')return send(415,{error:'Send JSON.'});
      if(Number(req.headers['content-length'])>8192){req.resume();return send(413,{error:'Request is too large.'});}
      const now=Date.now(), ip=path+':'+(req.socket.remoteAddress || 'unknown');
      for(const [key,item] of windows) if(item.until<=now)windows.delete(key);
      const entry=windows.get(ip) || {count:0,until:now+600000};
      if(entry.count>=rateMax || (!windows.has(ip) && windows.size>=2000))return send(429,{error:'Too many requests. Try again later.'});
      entry.count++;windows.set(ip,entry);
      const input=await readJson(req);
      if(input.oversize)return send(413,{error:'Request is too large.'});
      if(path!=='/api/quotes'){
        const result=path.endsWith('/start')?await verification.create(input.body):verification.verify(input.body);
        return send(result.status,result.body ?? {error:result.error});
      }
      const q=validate(input.body,products.has);
      if(!q)return send(400,{error:'Check your contact details, product, quantity and consent.'});
      const proof=input.body.challengeId;
      const verifiedAt=verification.check(proof,q);
      if(!verifiedAt)return send(403,{error:'Verify both your email and phone before submitting.',code:'verification_required'});
      const id='MC-'+randomUUID();
      insert.run(id,new Date().toISOString(),q.company,q.contact,q.email,q.productId,q.quantity,q.unit,q.destination,q.message,
        q.phone,verifiedAt,'local-demo',productName.get(q.productId).name);
      verification.consume(proof);
      return send(201,{reference:id});
    }catch{
      console.error('Request failed:',req.method,path.startsWith('/api/')?'API route':'site route');
      if(!res.headersSent)send(500,{error:'Unable to complete the request. Try again later.'});
      else res.end();
    }
  });
}
