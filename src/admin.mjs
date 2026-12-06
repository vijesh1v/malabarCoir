import { categories } from './catalog.mjs';
import { sampleArt } from './catalog-art.mjs';
import { shipmentJoin,shipmentState,shipmentDetail } from './shipping.mjs';
import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import sharp from 'sharp';
import { latestPaymentJoin,paymentFields } from './checkout.mjs';

const derive = promisify(scrypt);
const lifetime = 4 * 60 * 60 * 1000;
const imageLimit = 2 * 1024 * 1024;
const bodyLimit = Math.ceil(imageLimit / 3) * 4 + 4096;
const token = () => randomBytes(32).toString('hex');
const hash = value => createHash('sha256').update(value).digest('hex');
const options = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const equal = (a,b) => typeof a === 'string' && typeof b === 'string' &&
  Buffer.byteLength(a) === Buffer.byteLength(b) && timingSafeEqual(Buffer.from(a),Buffer.from(b));
const usernamePattern = /^[a-z0-9][a-z0-9._-]{2,39}$/;
const idPattern = /^(?:[a-z0-9]+-)*[a-z0-9]+$/;
const photoPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const loopbackHost = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::[0-9]+)?$/i;
const safeText = (value, max, multiline=false) => typeof value === 'string' && value.trim().length>0 &&
  value.trim().length<=max && !(multiline?/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/:/[\x00-\x1f\x7f]/).test(value);
const invalid = message => Object.assign(new Error(message),{invalid:true});
const types = new Set(['jpeg','png','webp']);

export async function setAdmin(db, name, password) {
  const username = typeof name === 'string' ? name.trim().toLowerCase() : '';
  if(!usernamePattern.test(username))throw new Error('Use 3–40 letters, numbers, dots, hyphens or underscores for the username.');
  if(typeof password !== 'string' || password.length<14 || Buffer.byteLength(password)>256)
    throw new Error('Use a unique passphrase of at least 14 characters and no more than 256 bytes.');
  const salt=token();
  const derived=await derive(password,salt,64,options);
  db.prepare(
    'INSERT INTO catalog_admin (id,username,salt,digest,revision) VALUES (1,?,?,?,1) ON CONFLICT(id) DO UPDATE SET username=excluded.username, salt=excluded.salt, digest=excluded.digest, revision=revision+1'
  ).run(username,salt,derived.toString('hex'));
  return username;
}

export function adminOrigin(req, configured) {
  if(configured) {
    const u = new URL(configured);
    if(u.protocol==='https:') return u.origin;
    if(u.protocol==='http:' && loopbackHost.test(u.host)) return u.origin;
    return null;
  }
  return loopbackHost.test(req.headers.host || '') ? 'http://'+req.headers.host.toLowerCase() : null;
}

async function json(req,max) {
  if(req.headers['content-type']?.split(';')[0].trim().toLowerCase()!=='application/json')
    return {error:415,message:'Send JSON.'};
  if(Number(req.headers['content-length'])>max){
    req.resume();return {error:413,message:'The uploaded request is too large.'};
  }
  const out=[];let size=0;
  for await(const chunk of req.iterator({destroyOnReturn:false})){
    size+=chunk.length;
    if(size>max){req.resume();return {error:413,message:'The uploaded request is too large.'};}
    out.push(chunk);
  }
  try{
    const value=JSON.parse(Buffer.concat(out).toString('utf8'));
    if(!value || typeof value!=='object' || Array.isArray(value))throw new Error();
    return {value};
  }catch{return {error:400,message:'Invalid JSON data.'};}
}

async function picture(data) {
  if(typeof data!=='string' || !data || data.length>bodyLimit || !/^[A-Za-z0-9+/]+={0,2}$/.test(data))
    throw invalid('Choose a JPEG, PNG or WebP photo (up to 2 MB).');
  const source=Buffer.from(data,'base64');
  if(source.length>imageLimit || source.toString('base64')!==data)
    throw invalid('Choose a JPEG, PNG or WebP photo (up to 2 MB).');
  try{
    const signature=(source[0]===0xff && source[1]===0xd8 && source[2]===0xff) ||
      source.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])) ||
      (source.toString('ascii',0,4)==='RIFF' && source.toString('ascii',8,12)==='WEBP');
    if(!signature)throw new Error();
    const decoder=sharp(source,{limitInputPixels:20000000,failOn:'warning'});
    const meta=await decoder.metadata();
    if(!types.has(meta.format) || (meta.pages||1)>1 || !meta.width || !meta.height)
      throw new Error();
    return await decoder.rotate().resize(1200,1200,{fit:'inside',withoutEnlargement:true}).webp({quality:83}).toBuffer();
  }catch{throw invalid('The photo could not be read. Use a still JPEG, PNG or WebP image up to 20 megapixels.');}
}

const select = 'SELECT id,sku,category,name,description,badge,illustration AS image,photo_id AS photoId,active FROM products';
function publicRow({photoId,active,...p}) {
  return {...p,photoUrl:photoId?'/media/products/'+photoId+'.webp':null,
    sampleUrl:sampleArt(p.id)?'/media/sample-catalog/'+p.id+'.svg':null};
}
const coverPath = id => '/media/category-covers/'+id+'.webp';
const previewPath = (type,id) => '/api/admin/catalog-image/'+type+'/'+id;
function categoryList(db,activeOnly=false) {
  const rows=db.prepare(activeOnly?`SELECT p.category AS name, count(*) AS count, c.photo_id AS photoId
    FROM products p LEFT JOIN category_covers c ON c.category=p.category
    WHERE p.active=1 GROUP BY p.category ORDER BY p.category COLLATE NOCASE`:
    `SELECT g.name,count(p.id) AS count,c.photo_id AS photoId FROM catalog_categories g
    LEFT JOIN products p ON p.category=g.name COLLATE NOCASE
    LEFT JOIN category_covers c ON c.category=g.name
    GROUP BY g.name ORDER BY g.name COLLATE NOCASE`).all();
  const builtin=new Map(categories.map((c,i)=>[c.name,i]));
  return rows.sort((a,b)=>(builtin.get(a.name)??Infinity)-(builtin.get(b.name)??Infinity))
    .map(({photoId,...row})=>({...row,coverUrl:photoId?coverPath(photoId):null,
      ...(!activeOnly?{previewUrl:photoId?previewPath('category',photoId):null}:{})}));
}
export function catalogStore(db) {
  const list=db.prepare(select+' WHERE active=1 ORDER BY position,id');
  const active=db.prepare('SELECT 1 FROM products WHERE id=? AND active=1');
  const photo=db.prepare('SELECT photo FROM products WHERE photo_id=? AND active=1');
  const cover=db.prepare('SELECT photo FROM category_covers c WHERE photo_id=? AND EXISTS (SELECT 1 FROM products WHERE active=1 AND category=c.category)');
  return { list:()=>list.all().map(publicRow), categories:()=>categoryList(db,true), has:id=>!!active.get(id),
    cover:id=>photoPattern.test(id)?cover.get(id)?.photo:undefined,
    photo:id=>photoPattern.test(id)?photo.get(id)?.photo:undefined };
}

export function adminApi(db,{allowedOrigin,buyerWorkflow,shipping}={}) {
  const admins=db.prepare('SELECT username, salt, digest, revision FROM catalog_admin WHERE id=1');
  const browse=db.prepare(select+' ORDER BY position,id');
  const lookup=db.prepare(select+' WHERE id=?');
  const add=db.prepare('INSERT INTO products (id,category,name,description,badge,sku,photo_id,photo,position) VALUES (?,?,?,?,?,?,?,?,(SELECT COALESCE(MAX(position),-1)+1 FROM products))');
  const change=db.prepare('UPDATE products SET category=?, name=?, description=?, badge=?, sku=?, active=?, photo_id=COALESCE(?,photo_id), photo=COALESCE(?,photo) WHERE id=?');
  const lookupCategory=db.prepare('SELECT name FROM catalog_categories WHERE name=?');
  const addCategory=db.prepare('INSERT INTO catalog_categories(name) VALUES (?)');
  const renameCategory=db.prepare('UPDATE catalog_categories SET name=? WHERE name=?');
  const moveProducts=db.prepare('UPDATE products SET category=? WHERE category=? COLLATE NOCASE');
  const moveCover=db.prepare('UPDATE category_covers SET category=? WHERE category=?');
  const previewProduct=db.prepare('SELECT photo FROM products WHERE photo_id=?');
  const previewCover=db.prepare('SELECT photo FROM category_covers WHERE photo_id=?');
  const updateCover=db.prepare('INSERT INTO category_covers (category,photo_id,photo) VALUES (?,?,?) ON CONFLICT(category) DO UPDATE SET photo_id=excluded.photo_id,photo=excluded.photo');
  const removeCover=db.prepare('DELETE FROM category_covers WHERE category=?');
  const skuOwner=db.prepare('SELECT id FROM products WHERE sku=? COLLATE NOCASE');
  const quotePageSize=25;
  const quoteFields='q.id,q.created_at,q.status,q.company,q.product_id,q.quantity,q.unit,q.verification_mode,COALESCE(q.product_name,p.name,q.product_id) AS product_name,'+paymentFields+','+shipmentState+',repeat.source_quote_id AS repeat_verified_from';
  const quoteJoin=' FROM quotes q LEFT JOIN products p ON p.id=q.product_id'+latestPaymentJoin+shipmentJoin+' LEFT JOIN demo_repeat_quotes repeat ON repeat.quote_id=q.id';
  const quoteList=Object.fromEntries(Object.entries({
    all:'',ready:" WHERE pay.status='paid' AND ship.quote_id IS NULL",shipped:' WHERE ship.quote_id IS NOT NULL'
  }).map(([key,clause])=>[key,db.prepare('SELECT '+quoteFields+quoteJoin+clause+' ORDER BY q.created_at DESC,q.id DESC LIMIT ? OFFSET ?')]));
  const quoteDetail=db.prepare('SELECT '+quoteFields+',q.contact,q.email,q.phone,q.verified_at,q.destination,q.message,'+shipmentDetail+quoteJoin+' WHERE q.id=?');
  const sessions=new Map(), attempts=new Map();
  let busy=0, imageBusy=0;
  const fakeSalt=token(), fakeDigest=token()+token();
  const adminCookie = secure => secure?'__Host-malabar_admin':'malabar_admin';
  const cookie = (name,value,ttl,secure) => name+'='+value+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+ttl+(secure?'; Secure':'');
  function session(req, name){
    const entry=(req.headers.cookie||'').split(';').map(v=>v.trim()).filter(v=>v.startsWith(name+'='));
    if(entry.length!==1)return null;
    const v=entry[0].slice(name.length+1); if(!/^[a-f0-9]{64}$/.test(v))return null;
    const key=hash(v), saved=sessions.get(key);
    if(!saved)return null;
    if(saved.expires<=Date.now() || admins.get()?.revision!==saved.revision){sessions.delete(key);return null;}
    return {key,...saved};
  }
  function loginAllowed(ip) {
    const now=Date.now();
    for(const [k,v] of attempts)if(v.end<=now)attempts.delete(k);
    if(busy>=2 || (!attempts.has(ip) && attempts.size>=1000))return false;
    const a=attempts.get(ip)||{count:0,end:now+15*60*1000};
    if(a.count>=6)return false;
    a.count++;attempts.set(ip,a);
    return true;
  }
  function issue(saved,req,name) {
    const now=Date.now();
    for(const [k,v] of sessions)if(v.expires<=now)sessions.delete(k);
    const old=session(req,name);if(old)sessions.delete(old.key);
    if(sessions.size>=128)sessions.delete(sessions.keys().next().value);
    const id=token(), csrf=token();
    sessions.set(hash(id),{csrf,expires:now+lifetime,revision:saved.revision});
    return {id,csrf};
  }
  const view = row => {
    const publicProduct=publicRow(row);
    return {...publicProduct,active:row.active===1,previewUrl:row.photoId?previewPath('product',row.photoId):publicProduct.sampleUrl};
  };
  return async function handle(req,res,path,send) {
    const expected=adminOrigin(req,allowedOrigin);
    if(!expected)return send(403,{error:'Admin requires a local or configured HTTPS origin.'});
    const secure=expected.startsWith('https:'), name=adminCookie(secure), method=req.method;
    if(method==='POST' && (req.headers.origin!==expected || req.headers['sec-fetch-site']==='cross-site'))
      return send(403,{error:'Request origin not allowed.'});
    const configured=admins.get();
    const current=session(req,name);
    if(path==='/api/admin/session' && method==='GET')
      return send(200,{configured:!!configured,authenticated:!!current,...(current?{csrf:current.csrf,username:configured.username}:{})});
    if(path==='/api/admin/login' && method==='POST'){
      if(!configured)return send(503,{error:'Run npm run admin:setup in the server terminal first.'});
      const input=await json(req,2048);
      if(input.error)return send(input.error,{error:input.message});
      const {username,password}=input.value;
      if(typeof username!=='string'||username.length>40||typeof password!=='string'||Buffer.byteLength(password)>256)
        return send(400,{error:'Enter a username and password.'});
      const ip=req.socket.remoteAddress||'unknown';
      if(!loginAllowed(ip)){res.setHeader('Retry-After','900');return send(429,{error:'Too many sign-in attempts. Try again later.'});}
      const matched=equal(username.trim().toLowerCase(),configured.username);
      busy++;
      let digest;
      try{digest=(await derive(password,matched?configured.salt:fakeSalt,64,options)).toString('hex');}
      finally{busy--;}
      const valid=equal(digest,matched?configured.digest:fakeDigest);
      if(!matched || !valid || configured.revision!==admins.get()?.revision)return send(401,{error:'Incorrect username or password.'});
      attempts.delete(ip);
      const next=issue(configured,req,name);
      res.setHeader('Set-Cookie',cookie(name,next.id,lifetime/1000,secure));
      return send(200,{username:configured.username,csrf:next.csrf});
    }
    if(!current)return send(401,{error:'Sign in to access the admin workspace.'});
    if(method==='POST' && !equal(req.headers['x-csrf-token'],current.csrf))
      return send(403,{error:'Session could not be verified. Refresh and try again.'});
    if(path==='/api/admin/logout' && method==='POST'){
      sessions.delete(current.key);
      res.setHeader('Set-Cookie',cookie(name,'',0,secure));
      return send(200,{ok:true});
    }
    if(method==='GET' && (path==='/api/admin/quotes' || path.startsWith('/api/admin/quotes/'))){
      if(req.headers['sec-fetch-site']==='cross-site' || (req.headers.origin && req.headers.origin!==expected))
        return send(403,{error:'Request origin not allowed.'});
      if(path==='/api/admin/quotes'){
        const params=new URL(req.url,expected).searchParams;
        const page=params.get('page')??'1', filter=params.get('shipping')??'all';
        if(!Object.hasOwn(quoteList,filter))return send(400,{error:'Invalid shipping filter.'});
        if(!/^[1-9]\d{0,4}$/.test(page))return send(400,{error:'Invalid quote page.'});
        const rows=quoteList[filter].all(quotePageSize+1,(Number(page)-1)*quotePageSize);
        return send(200,{quotes:rows.slice(0,quotePageSize),page:Number(page),hasNext:rows.length>quotePageSize});
      }
      const id=path.slice('/api/admin/quotes/'.length);
      const quote=id.startsWith('MC-') && photoPattern.test(id.slice(3))?quoteDetail.get(id):null;
      return quote?send(200,{quote,approval:buyerWorkflow?.approvalInfo(req,quote)??null,canShip:Boolean(shipping?.available(req)&&quote.payment_status==='paid')}):send(404,{error:'Quote not found.'});
    }
    const quoteAction=/^\/api\/admin\/quotes\/(MC-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\/(approve|ship)$/.exec(path);
    if(method==='POST' && quoteAction){
      const input=await json(req,4096);
      if(input.error)return send(input.error,{error:input.message});
      if(!sessions.has(current.key) || current.expires<=Date.now() || admins.get()?.revision!==current.revision)
        return send(401,{error:'Sign in again before saving quote changes.'});
      const [,id,action]=quoteAction;
      const result=action==='approve'?buyerWorkflow?.approve(req,id,input.value):shipping?.save(req,id,input.value);
      return result?send(result.status,result.payload):send(404,{error:'Not found.'});
    }
    if(path==='/api/admin/products' && method==='GET')return send(200,{products:browse.all().map(view),categories:categoryList(db)});
    const preview=/^\/api\/admin\/catalog-image\/(product|category)\/([0-9a-f-]{36})$/.exec(path);
    if(preview && (method==='GET'||method==='HEAD')){
      if(req.headers['sec-fetch-site']==='cross-site' || (req.headers.origin && req.headers.origin!==expected))
        return send(403,{error:'Request origin not allowed.'});
      const [,type,id]=preview;
      const photo=photoPattern.test(id)?(type==='product'?previewProduct:previewCover).get(id)?.photo:null;
      if(!photo)return send(404,{error:'Image not found.'});
      res.writeHead(200,{'Content-Type':'image/webp','Content-Length':photo.byteLength,
        'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'});
      return res.end(method==='HEAD'?undefined:photo);
    }
    if(method==='POST' && (path==='/api/admin/categories'||path==='/api/admin/category-cover')){
      const coverOnly=path==='/api/admin/category-cover';
      const input=await json(req,bodyLimit);
      if(input.error)return send(input.error,{error:input.message});
      const {photo}=input.value;
      const requested=coverOnly?input.value.category:input.value.name;
      const original=coverOnly?input.value.category:input.value.original;
      if(!safeText(requested,80) || (original!==null && !safeText(original,80)))
        return send(400,{error:'Enter a category name up to 80 characters.'});
      if(coverOnly && photo===undefined)return send(400,{error:'Choose an image or restore the automatic collage.'});
      let image;
      if(photo!==null && photo!==undefined){
        if(imageBusy>=2)return send(429,{error:'Image processing is busy. Try again shortly.'});
        imageBusy++;
        try{image=await picture(photo);}
        catch(e){if(e.invalid)return send(400,{error:e.message});throw e;}
        finally{imageBusy--;}
      }
      if(!sessions.has(current.key) || current.expires<=Date.now() || admins.get()?.revision!==current.revision)
        return send(401,{error:'Sign in again before saving.'});
      const currentName=original===null?null:lookupCategory.get(original)?.name;
      if(original!==null && (!currentName||currentName!==original))return send(coverOnly?400:404,{error:'Category not found. Reload the catalog and try again.'});
      const nextName=requested.trim(), duplicate=lookupCategory.get(nextName)?.name;
      if(duplicate && duplicate!==currentName)return send(409,{error:'A category with that name already exists.'});
      db.exec('BEGIN IMMEDIATE');
      try{
        if(currentName===null)addCategory.run(nextName);
        else if(currentName!==nextName){
          renameCategory.run(nextName,currentName);
          moveProducts.run(nextName,currentName);
          moveCover.run(nextName,currentName);
        }
        if(image)updateCover.run(nextName,randomUUID(),image);
        else if(photo===null)removeCover.run(nextName);
        db.exec('COMMIT');
      }catch(error){db.exec('ROLLBACK');throw error;}
      return send(currentName===null?201:200,{category:categoryList(db).find(row=>row.name===nextName)});
    }
    const existingId=path.startsWith('/api/admin/products/')?path.slice('/api/admin/products/'.length):'';
    if(method!=='POST' || (path!=='/api/admin/products' && !idPattern.test(existingId)))
      return send(404,{error:'Not found.'});
    const existing=existingId ? lookup.get(existingId) : null;
    if(existingId && !existing)return send(404,{error:'Product not found.'});
    const input=await json(req,bodyLimit);
    if(input.error)return send(input.error,{error:input.message});
    const p=input.value;
    if(!safeText(p.name,100)||!safeText(p.category,80)||!safeText(p.description,400,true)||
       (p.badge!==undefined && p.badge!=='' && !safeText(p.badge,40)) ||
       (p.active!==undefined && typeof p.active!=='boolean'))
      return send(400,{error:'Enter a valid name, category and description.'});
    const sku=p.sku===undefined?existing?.sku??null:typeof p.sku==='string'?p.sku.trim().toUpperCase():false;
    if(sku===false || (sku && !/^[A-Z0-9][A-Z0-9._-]{0,47}$/.test(sku)))
      return send(400,{error:'Use up to 48 letters, numbers, hyphens, dots or underscores for the SKU.'});
    if(!existing && !p.photo)return send(400,{error:'Choose a product photo.'});
    let img=null, imgId=null;
    if(p.photo!==undefined && p.photo!==null){
      if(imageBusy>=2)return send(429,{error:'Image processing is busy. Try again shortly.'});
      imageBusy++;
      try{img=await picture(p.photo);imgId=randomUUID();}
      catch(e){if(e.invalid)return send(400,{error:e.message});throw e;}
      finally{imageBusy--;}
    }
    if(!sessions.has(current.key) || current.expires<=Date.now() || admins.get()?.revision!==current.revision)
      return send(401,{error:'Sign in again before saving.'});
    const category = p.category.trim();
    const registered=lookupCategory.get(category)?.name;
    const stableCategory=registered||category;
    const productId = existing?.id || randomUUID();
    const owner=sku?skuOwner.get(sku):null;
    if(owner && owner.id!==productId)return send(409,{error:'That SKU is already assigned to another product.'});
    const fields=[stableCategory,p.name.trim(),p.description.trim(),p.badge?.trim()||stableCategory,sku||null];
    db.exec('BEGIN IMMEDIATE');
    try{
      if(!registered)addCategory.run(stableCategory);
      if(existing)change.run(...fields,p.active===undefined?existing.active:Number(p.active),imgId,img,productId);
      else add.run(productId,...fields,imgId,img);
      db.exec('COMMIT');
    }catch(error){db.exec('ROLLBACK');throw error;}
    return send(existing?200:201,{product:view(lookup.get(productId))});
  };
}
