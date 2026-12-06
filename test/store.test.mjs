import assert from 'node:assert/strict';
import { test } from 'node:test';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { app } from '../src/server.mjs';
import { database } from '../src/db.mjs';
import { DatabaseSync } from 'node:sqlite';
import { demoVerification } from '../src/verification.mjs';
const sample={company:'Sample Wholesale',contact:'Demo Buyer',email:'buyer@example.com',phone:'+12025550123',productId:'door-mats',quantity:250,unit:'pieces',destination:'Newark, NJ, United States',consent:true,message:'Sample only'};
async function setup(t,options,file=':memory:'){
  let codes;
  const db=database(file),server=app(db,{deliverDemo:value=>{codes=value;},...options});
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));db.close();});
  const url='http://127.0.0.1:'+server.address().port;
  const call=(route,body,headers={})=>fetch(url+route,{method:'POST',headers:{Origin:url,'Content-Type':'application/json',...headers},body:typeof body==='string'?body:JSON.stringify(body)});
  const post=(body=sample,headers={})=>call('/api/quotes',body,headers);
  const issue=(body=sample)=>call('/api/verification/start',body);
  const confirm=(challengeId, extra={})=>call('/api/verification/confirm',{challengeId,...codes,...extra});
  async function verify(body=sample){
    const request=await issue(body);
    assert.equal(request.status,201);
    const {challengeId}=await request.json();
    assert.equal((await confirm(challengeId)).status,200);
    return challengeId;
  }
  return {db,url,post,call,issue,confirm,verify,getCodes:()=>codes};
}
test('storefront, assets, catalog and health are served',async t=>{
  const {url}=await setup(t);
  const page=await fetch(url);
  assert.equal(page.status,200);const html=await page.text();
  for(const part of [/Malabar Coirs/,/id="about"/,/id="contact"/,/<header/,/<footer/])assert.match(html,part);
  assert.match(page.headers.get('content-security-policy'),/frame-ancestors 'none'/);
  for(const asset of ['styles.css','app.js','contact.js','coir.svg'])assert.equal((await fetch(url+'/'+asset)).status,200);
  const list=await (await fetch(url+'/api/products')).json();
  assert.equal(list.products.length,59);
  assert.deepEqual(await (await fetch(url+'/health')).json(),{status:'ok'});
});
test('valid quote returns reference and is persisted',async t=>{
  const folder=mkdtempSync(join(tmpdir(),'malabar-test-'));
  const path=join(folder,'db.sqlite');let ref;
  try{
    await t.test('submit from the storefront origin',async sub=>{
      const {url,post,db,verify}=await setup(sub,{},path);
      const r=await post({...sample,challengeId:await verify()},{Origin:url});
      assert.equal(r.status,201);
      ({reference:ref}=await r.json());
      assert.match(ref,/^MC-[0-9a-f-]{36}$/);
      assert.equal(db.prepare('SELECT quantity FROM quotes WHERE id=?').get(ref).quantity,250);
    });
    const reopened=database(path);
    try{
      const row=reopened.prepare('SELECT company,product_id,status,phone,verification_mode,product_name FROM quotes WHERE id=?').get(ref);
      assert.equal(row.company,'Sample Wholesale');assert.equal(row.product_id,'door-mats');assert.equal(row.status,'new');
      assert.equal(row.phone,sample.phone);assert.equal(row.verification_mode,'local-demo');assert.ok(row.product_name);
    }finally{reopened.close();}
  }finally{rmSync(folder,{recursive:true,force:true});}
});
test('invalid and malformed submissions are rejected',async t=>{
  const {post,db}=await setup(t);
  for(const payload of [{...sample,consent:false},{...sample,quantity:0},{...sample,quantity:1.5},{...sample,productId:'unlisted'},{...sample,email:'not-an-email'},{...sample,company:'x'.repeat(121)},'{bad',[]])
    assert.equal((await post(payload)).status,400);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM quotes').get().n,0);
});
test('cross-site, unsupported, oversized requests and quote reads are blocked',async t=>{
  const {post,url}=await setup(t);
  assert.equal((await post(sample,{Origin:'https://example.org'})).status,403);
  assert.equal((await post(sample,{'Sec-Fetch-Site':'cross-site'})).status,403);
  assert.equal((await post(sample,{'Content-Type':'text/plain'})).status,415);
  assert.equal((await post({...sample,message:'x'.repeat(9000)})).status,413);
  assert.equal((await fetch(url+'/api/quotes')).status,404);
  assert.equal((await fetch(url+'/data/quotes.sqlite')).status,404);
});
test('rate limit rejects subsequent rapid submissions',async t=>{
  const {post,db,verify}=await setup(t,{rateMax:2});
  const next={...sample,email:'next@example.com',phone:'+12025550124'};
  assert.equal((await post({...sample,challengeId:await verify()})).status,201);
  assert.equal((await post({...next,challengeId:await verify(next)})).status,201);
  assert.equal((await post()).status,429);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM quotes').get().n,2);
});
test('unconfigured contact links are not published',async t=>{
  const {url}=await setup(t);
  const r=await fetch(url+'/api/contact');
  assert.equal(r.status,200);
  assert.deepEqual(await r.json(),{links:[]});
});
test('only configured, valid public contact destinations are published',async t=>{
  const {url}=await setup(t,{contactEnv:{
    CONTACT_WHATSAPP:'+15550100100', CONTACT_INSTAGRAM:'https://www.instagram.com/sample_coirs/?utm_source=test#bio',
    CONTACT_FACEBOOK:'https://www.facebook.com/profile.php?id=12345&tracking=yes',
    CONTACT_EMAIL:'sales@example.com', DB_PATH:'should-not-leak'
  }});
  assert.deepEqual(await (await fetch(url+'/api/contact')).json(),{links:[
    {label:'WhatsApp',href:'https://wa.me/15550100100'},
    {label:'Instagram',href:'https://www.instagram.com/sample_coirs/'},
    {label:'Facebook',href:'https://www.facebook.com/profile.php?id=12345'},
    {label:'Email',href:'mailto:sales@example.com'}
  ]});
});
test('invalid contact settings are omitted',async t=>{
  const {url}=await setup(t,{contactEnv:{
    CONTACT_WHATSAPP:'+1 555 0100100', CONTACT_INSTAGRAM:'javascript:alert(1)',
    CONTACT_FACEBOOK:'https://facebook.com@other.example/malabar',
    CONTACT_EMAIL:'sales@example.com?bcc=other@example.com'
  }});
  assert.deepEqual(await (await fetch(url+'/api/contact')).json(),{links:[]});
});

test('no public quote flow without an explicitly enabled local demo',async t=>{
  const {url,post,issue,call,db}=await setup(t,{deliverDemo:undefined});
  assert.deepEqual(await (await fetch(url+'/api/verification/status')).json(),{mode:'unavailable'});
  assert.equal((await post()).status,503);
  assert.equal((await issue()).status,503);
  assert.equal((await call('/api/verification/confirm',{})).status,503);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM quotes').get().n,0);
});

test('both codes must match and proof is bound to contact details and single-use',async t=>{
  const {url,post,issue,confirm,call,getCodes,db}=await setup(t);
  assert.deepEqual(await (await fetch(url+'/api/verification/status')).json(),{mode:'local-demo'});
  assert.equal((await call('/api/verification/start',sample,{'X-Forwarded-For':'192.0.2.5'})).status,503);
  assert.equal((await call('/api/verification/start',sample,{Origin:'https://other.example'})).status,403);
  assert.equal((await issue({...sample,phone:'5550123'})).status,400);
  assert.equal((await issue({...sample,email:'a..b@example.com'})).status,400);
  const started=await issue();
  assert.equal(started.status,201);
  assert.equal(started.headers.get('cache-control'),'no-store');
  const body=await started.json();
  assert.deepEqual(Object.keys(body).sort(),['challengeId','expiresIn']);
  const {challengeId}=body;
  assert.equal((await issue()).status,429);
  assert.equal((await post({...sample,challengeId})).status,403);
  assert.equal((await confirm(challengeId,{phoneCode:getCodes().emailCode})).status,400);
  assert.equal((await confirm(challengeId)).status,200);
  assert.equal((await confirm(challengeId)).status,400);
  assert.equal((await post({...sample,challengeId,email:'other@example.com'})).status,403);
  assert.equal((await post({...sample,challengeId,phone:'+12025550124'})).status,403);
  const quote={...sample,challengeId,email:'buyer@EXAMPLE.COM',phone:'+1 (202) 555-0123'};
  const statuses=(await Promise.all([post(quote),post(quote)])).map(r=>r.status).sort();
  assert.deepEqual(statuses,[201,403]);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM quotes').get().n,1);
});

test('verification expires and locks after five incorrect attempts',async ()=>{
  let ms=Date.now(), codes;
  const verifier=demoVerification(value=>{codes=value;},()=>ms);
  const first=(await verifier.create(sample)).body.challengeId;
  for(let i=0;i<5;i++)assert.equal(verifier.verify({challengeId:first,emailCode:'bad',phoneCode:'bad'}).status,400);
  assert.equal(verifier.verify({challengeId:first,...codes}).status,400);
  ms+=31_000;
  const second=(await verifier.create(sample)).body.challengeId;
  ms+=301_000;
  assert.equal(verifier.verify({challengeId:second,...codes}).status,400);
  const third=(await verifier.create(sample)).body.challengeId;
  assert.equal(verifier.verify({challengeId:third,...codes}).status,200);
  assert.ok(verifier.check(third,sample));
  ms+=901_000;
  assert.equal(verifier.check(third,sample),null);
});

test('legacy SQLite quote history survives and is not marked verified',()=>{
  const folder=mkdtempSync(join(tmpdir(),'malabar-legacy-'));
  const path=join(folder,'legacy.sqlite');
  const old=new DatabaseSync(path);
  old.exec(`CREATE TABLE quotes (id TEXT PRIMARY KEY, created_at TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'new',
    company TEXT NOT NULL, contact TEXT NOT NULL, email TEXT NOT NULL, product_id TEXT NOT NULL,
    quantity INTEGER NOT NULL, unit TEXT NOT NULL, destination TEXT NOT NULL, message TEXT NOT NULL) STRICT;
    INSERT INTO quotes VALUES ('test-old','2026-12-05','new','Example','Buyer','buyer@example.com','door-mats',10,'pieces','NJ','Old quote');`);
  old.close();
  try{
    const migrated=database(path);
    const row=migrated.prepare('SELECT * FROM quotes').get();
    assert.equal(row.id,'test-old');
    assert.equal(row.phone,null);
    assert.equal(row.verified_at,null);
    assert.equal(row.verification_mode,null);
    migrated.close();
    database(path).close();
  }finally{rmSync(folder,{recursive:true,force:true});}
});

test('buyer portal data and signup are disabled outside local test mode',async t=>{
  const {url,call}=await setup(t,{deliverDemo:undefined});
  assert.equal((await fetch(url+'/buyer')).status,200);
  const login=await fetch(url+'/buyer/login');
  assert.match(await login.text(),/<title>Buyer sign-in/);
  assert.equal((await call('/api/buyer/quotes',{})).status,503);
  assert.equal((await fetch(url+'/api/buyer/quotes')).status,503);
  assert.equal((await call('/api/buyer/register',{})).status,503);
  assert.equal((await call('/api/buyer/checkout',{})).status,503);
  assert.equal((await fetch(url+'/checkout.js')).status,200);
});

test('catalog migration preserves existing product edits and never overwrites updated seeded SKUs',()=>{
  const dir=mkdtempSync(join(tmpdir(),'malabar-catalog-upgrade-'));
  try{
    const path=join(dir,'db.sqlite');
    const old=new DatabaseSync(path);
    old.exec(`CREATE TABLE products (
      id TEXT PRIMARY KEY, category TEXT NOT NULL, name TEXT NOT NULL, description TEXT NOT NULL,
      badge TEXT NOT NULL, illustration TEXT, photo_id TEXT UNIQUE, photo BLOB, position INTEGER NOT NULL,
      active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)), CHECK((photo_id IS NULL) = (photo IS NULL))
    ) STRICT;
    INSERT INTO products VALUES ('door-mats','Entrance','Seller custom mat','My saved description','Saved','mat',NULL,NULL,0,0);
    INSERT INTO products VALUES ('coir-fiber','Custom fibers','Seller custom fibers','My saved description','Saved','fiber',NULL,NULL,2,1);
    CREATE TABLE category_covers (category TEXT PRIMARY KEY,photo_id TEXT NOT NULL UNIQUE,photo BLOB NOT NULL) STRICT;
    INSERT INTO category_covers VALUES ('Custom fibers','old-cover-id',x'010203');`);
    old.close();
    const upgraded=database(path);
    const before=upgraded.prepare('SELECT name,category,active FROM products WHERE id=?');
    assert.equal(before.get('door-mats').name,'Seller custom mat');
    assert.equal(before.get('door-mats').active,0);
    assert.equal(before.get('coir-fiber').category,'Custom fibers');
    assert.equal(upgraded.prepare("SELECT name FROM catalog_categories WHERE name='Custom fibers'").get().name,'Custom fibers');
    assert.deepEqual([...upgraded.prepare("SELECT photo FROM category_covers WHERE category='Custom fibers'").get().photo],[1,2,3]);
    upgraded.prepare("INSERT INTO catalog_categories VALUES ('Empty category')").run();
    upgraded.prepare("UPDATE products SET name='Updated Washed Block',active=0 WHERE sku='IND-CP-BLK-501'").run();
    upgraded.close();
    const reopened=database(path);
    try{
      const updated=reopened.prepare("SELECT name,active FROM products WHERE sku='IND-CP-BLK-501'").get();
      assert.equal(updated.name,'Updated Washed Block');
      assert.equal(updated.active,0);
      assert.equal(reopened.prepare('SELECT count(*) n FROM products').get().n,59);
      assert.ok(reopened.prepare("SELECT name FROM catalog_categories WHERE name='Empty category'").get());
    }finally{reopened.close();}
  }finally{rmSync(dir,{recursive:true,force:true});}
});
