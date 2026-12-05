import assert from 'node:assert/strict';
import { test } from 'node:test';
import { once } from 'node:events';
import { get as httpGet } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { app } from '../src/server.mjs';
import { database } from '../src/db.mjs';
import { adminOrigin,setAdmin } from '../src/admin.mjs';

const passphrase='A unique local test passphrase!';
const green=await sharp({create:{width:16,height:12,channels:3,background:'#557755'}}).png().toBuffer();
const photo=green.toString('base64');
const product={name:'Sample grow bag',category:'Grow Bags',description:'A test listing.\nOnly for local tests.',photo};
async function setup(t,file=':memory:'){
  let codes;
  const db=database(file), server=app(db,{deliverDemo:value=>{codes=value;}});
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));db.close();});
  const root='http://127.0.0.1:'+server.address().port;
  const get=(route,headers={})=>fetch(root+route,{headers});
  const post=(route,data,headers={})=>fetch(root+route,{
    method:'POST',headers:{Origin:root,'Content-Type':'application/json',...headers},body:JSON.stringify(data)
  });
  async function login(){
    const r=await post('/api/admin/login',{username:'admin',password:passphrase});
    assert.equal(r.status,200);
    const cookie=r.headers.get('set-cookie');
    assert.match(cookie,/HttpOnly/);assert.match(cookie,/SameSite=Strict/);
    assert.doesNotMatch(cookie,/;\s*Secure/);
    const body=await r.json();
    return {Cookie:cookie.split(';')[0],'X-CSRF-Token':body.csrf};
  }
  async function verify(quote){
    const {challengeId}=await (await post('/api/verification/start',quote)).json();
    assert.equal((await post('/api/verification/confirm',{challengeId,...codes})).status,200);
    return challengeId;
  }
  return {db,root,get,post,login,verify};
}

test('requires explicit account setup and serves protected catalog controls',async t=>{
  const {db,get,post,login}=await setup(t);
  const view=await get('/admin');assert.equal(view.status,200);assert.match(await view.text(),/Store administration/);
  const state=await (await get('/api/admin/session')).json();
  assert.deepEqual(state,{configured:false,authenticated:false});
  assert.equal((await post('/api/admin/login',{username:'admin',password:passphrase})).status,503);
  assert.equal((await post('/api/admin/products',product)).status,401);
  await setAdmin(db,'admin',passphrase);
  const stored=db.prepare('SELECT * FROM catalog_admin').get();
  assert.notEqual(stored.digest,passphrase);assert.equal(stored.salt.length,64);
  assert.equal((await post('/api/admin/login',{username:'admin',password:'not the password'})).status,401);
  const credentials=await login();
  assert.equal((await get('/api/admin/products',credentials)).status,200);
  assert.equal((await post('/api/admin/logout',{},credentials)).status,200);
  assert.equal((await get('/api/admin/products',credentials)).status,401);
});
test('blocks untrusted origins and forged or missing write tokens',async t=>{
  const {db,root,post,login}=await setup(t);
  await setAdmin(db,'admin',passphrase);
  const foreignHost=await new Promise((resolve,reject)=>httpGet(root+'/api/admin/session',{headers:{Host:'untrusted.example'}},response=>{response.resume();resolve(response.statusCode);}).on('error',reject));
  assert.equal(foreignHost,403);
  assert.equal((await post('/api/admin/login',{username:'admin',password:passphrase},{Origin:'https://untrusted.example'})).status,403);
  const auth=await login();
  assert.equal((await post('/api/admin/products',product,{Cookie:auth.Cookie})).status,403);
  assert.equal((await post('/api/admin/products',product,{...auth,Origin:'https://untrusted.example'})).status,403);
  assert.equal((await post('/api/admin/products',product,{...auth,'X-CSRF-Token':'forged'})).status,403);
  assert.equal(adminOrigin({headers:{host:'bad.test'}},'http://example.com'),null);
  assert.equal(adminOrigin({headers:{host:'internal'}},'https://malabar.example'),'https://malabar.example');
});
test('validates images, saves an item, and updates the public catalog and quote flow',async t=>{
  const {db,get,post,login,verify}=await setup(t);
  await setAdmin(db,'admin',passphrase);
  const auth=await login();
  assert.equal((await post('/api/admin/products',{...product,photo:undefined},auth)).status,400);
  assert.equal((await post('/api/admin/products',{...product,photo:Buffer.from('Not an image').toString('base64')},auth)).status,400);
  assert.equal((await post('/api/admin/products',{...product,photo:'A'.repeat(2820000)},auth)).status,413);
  const out=await post('/api/admin/products',product,auth);
  assert.equal(out.status,201);
  const item=(await out.json()).product;
  const listing=(await (await get('/api/products')).json()).products;
  assert.equal(listing.length,4);
  assert(listing.some(x=>x.id===item.id&&x.category==='Grow Bags'));
  const picture=await get(item.photoUrl);
  assert.equal(picture.headers.get('content-type'),'image/webp');
  assert.equal((await sharp(Buffer.from(await picture.arrayBuffer())).metadata()).width,16);
  const quote={company:'Example',contact:'Buyer',email:'buyer@example.com',phone:'+12025550123',productId:item.id,quantity:10,unit:'cartons',destination:'Newark, NJ',consent:true};
  const submitted=await post('/api/quotes',{...quote,challengeId:await verify(quote)});
  assert.equal(submitted.status,201);
  const {reference}=await submitted.json();
  assert.equal((await get('/api/admin/quotes')).status,401);
  assert.equal((await get('/api/admin/quotes/'+reference)).status,401);
  assert.equal((await get('/api/admin/quotes?page=0',auth)).status,400);
  assert.equal((await get('/api/admin/quotes',{...auth,Origin:'https://other.example'})).status,403);
  const {quotes}=await (await get('/api/admin/quotes',auth)).json();
  assert.equal(quotes[0].id,reference);
  assert.equal(quotes[0].email,undefined);
  assert.equal(quotes[0].phone,undefined);
  const detail=await (await get('/api/admin/quotes/'+reference,auth)).json();
  assert.equal(detail.quote.email,quote.email);
  assert.equal(detail.quote.phone,quote.phone);
  assert.equal(detail.quote.verification_mode,'local-demo');
  assert.equal((await get('/api/admin/quotes/not-a-reference',auth)).status,404);
  const hidden=await post('/api/admin/products/'+item.id,{...product,name:'Renamed bag',photo:undefined,active:false},auth);
  assert.equal(hidden.status,200);
  assert.equal((await (await get('/api/admin/quotes/'+reference,auth)).json()).quote.product_name,product.name);
  assert.equal((await get(item.photoUrl)).status,404);
  assert.equal((await post('/api/quotes',quote)).status,400);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM quotes WHERE product_id=?').get(item.id).n,1);
  assert.equal((await post('/api/admin/products/'+item.id,{...product,photo:undefined,active:true},auth)).status,200);
  assert.equal((await get(item.photoUrl)).status,200);
});
test('keeps the new catalog and admin settings after a database reopen',async t=>{
  const folder=mkdtempSync(join(tmpdir(),'malabar-admin-')), path=join(folder,'quotes.sqlite');
  let id;
  try{
    await t.test('insert a product',async sub=>{
      const {db,post,login}=await setup(sub,path);
      await setAdmin(db,'admin',passphrase);
      const auth=await login();
      const r=await post('/api/admin/products',product,auth);
      assert.equal(r.status,201);id=(await r.json()).product.id;
      await setAdmin(db,'admin','Another unique passphrase.');
      assert.equal((await post('/api/admin/products',product,auth)).status,401);
    });
    const db=database(path);
    try{
      assert.equal(db.prepare('SELECT COUNT(*) n FROM products').get().n,4);
      assert.equal(db.prepare('SELECT name FROM products WHERE id=?').get(id).name,product.name);
      assert.equal(db.prepare('SELECT revision FROM catalog_admin').get().revision,2);
    }finally{db.close();}
  }finally{rmSync(folder,{recursive:true,force:true});}
});
test('throttles repeated incorrect logins',async t=>{
  const {db,post}=await setup(t);
  await setAdmin(db,'admin',passphrase);
  for(let i=0;i<6;i++)assert.equal((await post('/api/admin/login',{username:'admin',password:'not my password'})).status,401);
  const r=await post('/api/admin/login',{username:'admin',password:passphrase});
  assert.equal(r.status,429);assert.equal(r.headers.get('retry-after'),'900');
});

test('approve a verified quote, preview notifications, and redeem a single-use buyer invitation',async t=>{
  const {db,get,post,login,verify}=await setup(t);
  const buyerPassword='A separate disposable buyer passphrase!';
  const quote={company:'Example buyer',contact:'Demo',email:'buyer@example.com',phone:'+12025550123',
    productId:'door-mats',quantity:30,unit:'cartons',destination:'Newark, NJ',consent:true};
  const {reference}=await (await post('/api/quotes',{...quote,challengeId:await verify(quote)})).json();
  const route='/api/admin/quotes/'+reference+'/approve';
  const price={total:'1250.99',currency:'USD',terms:'Goods only; freight quoted separately.'};
  assert.equal((await post(route,price)).status,401);
  await setAdmin(db,'admin',passphrase);
  const auth=await login();
  assert.equal((await post(route,price,{Cookie:auth.Cookie})).status,403);
  assert.equal((await post(route,{...price,total:'1e3'},auth)).status,400);
  assert.equal((await post(route,{...price,terms:''},auth)).status,400);
  const approved=await post(route,price,auth);
  assert.equal(approved.status,201);
  assert.equal(approved.headers.get('cache-control'),'no-store');
  const first=await approved.json();
  assert.equal(first.emailTo,quote.email);
  assert.equal(first.phoneTo,quote.phone);
  assert.match(first.emailBody,/USD 1250\.99/);
  assert(!first.smsBody.includes('/buyer'));
  assert.equal((await post(route,{...price,total:'1.00'},auth)).status,409);
  const tokenOf=preview=>new URLSearchParams(preview.buyerPath.split('#')[1]).get('invite');
  db.prepare('UPDATE demo_invites SET expires_at=0 WHERE quote_id=?').run(reference);
  assert.equal((await post('/api/buyer/register',{token:tokenOf(first),password:buyerPassword})).status,400);
  const other={...quote,email:'other@example.com',phone:'+12025550124'};
  const otherRef=(await (await post('/api/quotes',{...other,challengeId:await verify(other)})).json()).reference;
  assert.equal((await post('/api/admin/quotes/'+otherRef+'/approve',price,auth)).status,201);
  const fresh=await (await post(route,{action:'new-preview'},auth)).json();
  const oldToken=tokenOf(first), token=tokenOf(fresh);
  assert.match(token,/^[a-f0-9]{64}$/);
  assert.notEqual(oldToken,token);
  assert.notEqual(db.prepare('SELECT digest FROM demo_invites').get().digest,token);
  assert.equal((await post('/api/buyer/register',{token:oldToken,password:buyerPassword})).status,400);
  assert.equal((await post('/api/buyer/register',{token,password:buyerPassword},{Origin:'https://remote.example'})).status,403);
  assert.equal((await get('/api/buyer/quotes',auth)).status,401);
  const registered=await post('/api/buyer/register',{token,password:buyerPassword});
  assert.equal(registered.status,201);
  const cookie=registered.headers.get('set-cookie');
  assert.match(cookie,/HttpOnly; SameSite=Strict/);
  assert.notEqual(db.prepare('SELECT digest FROM demo_buyers').get().digest,buyerPassword);
  const headers={Cookie:cookie.split(';')[0]};
  const {quotes}=await (await get('/api/buyer/quotes',headers)).json();
  assert.equal(quotes.length,1);
  assert.equal(quotes[0].id,reference);
  assert.equal(quotes[0].total_cents,125099);
  assert.equal(quotes[0].terms,price.terms);
  assert.equal((await post('/api/buyer/register',{token,password:buyerPassword})).status,400);
  assert.equal((await post('/api/buyer/logout',{},headers)).status,200);
  assert.equal((await get('/api/buyer/quotes',headers)).status,401);
  assert.equal((await post('/api/buyer/login',{email:quote.email,password:buyerPassword})).status,200);
  const existing=await (await post(route,{action:'new-preview'},auth)).json();
  assert.equal(existing.buyerPath,'/buyer');
  const detail=await (await get('/api/admin/quotes/'+reference,auth)).json();
  assert.equal(detail.quote.status,'approved');
  assert.equal(detail.approval.price.total_cents,125099);
});
