import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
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
  assert.equal(listing.length,60);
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
      assert.equal(db.prepare('SELECT COUNT(*) n FROM products').get().n,60);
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
  assert.equal(existing.buyerPath,'/buyer/login');
  const detail=await (await get('/api/admin/quotes/'+reference,auth)).json();
  assert.equal(detail.quote.status,'approved');
  assert.equal(detail.approval.price.total_cents,125099);
});

test('demo checkout is buyer-scoped, uses the approved amount, and records at most one payment',async t=>{
  const {db,get,post,login,verify}=await setup(t);
  await setAdmin(db,'admin',passphrase);
  const admin=await login();
  async function seed(email,phone,approve=true){
    const quote={company:'Sample Buyer',contact:'Example',email,phone,productId:'door-mats',
      quantity:250,unit:'pieces',destination:'Newark, NJ, United States',consent:true};
    const made=await post('/api/quotes',{...quote,challengeId:await verify(quote)});
    assert.equal(made.status,201);
    const {reference}=await made.json();
    if(!approve)return {reference};
    const result=await post('/api/admin/quotes/'+reference+'/approve',
      {total:'1499.95',currency:'USD',terms:'Goods only.'},admin);
    assert.equal(result.status,201);
    const {buyerPath}=await result.json();
    const token=new URLSearchParams(buyerPath.split('#')[1]).get('invite');
    const created=await post('/api/buyer/register',{token,password:'Distinct example buyer passphrase!'});
    assert.equal(created.status,201);
    return {reference,buyer:{Cookie:created.headers.get('set-cookie').split(';')[0]}};
  }
  const alice=await seed('alice@example.com','+12025550121');
  const bob=await seed('bob@example.com','+12025550122');
  // Seed an additional waiting quote to verify that My Orders shows pre-approval requests too.
  const awaitingId='MC-11111111-1111-4111-8111-111111111111';
  db.prepare(`INSERT INTO quotes(id,created_at,company,contact,email,product_id,quantity,unit,destination,message,verification_mode)
      VALUES (?,?,'Sample Buyer','Example','alice@example.com','door-mats',15,'pieces','Newark','Local test','local-demo')`).run(awaitingId,new Date().toISOString());
  const path='/api/buyer/checkout';
  const newAttempt=(who,quoteId=who.reference)=>post(path,{quoteId,total_cents:1,currency:'INR'},who.buyer);
  const readOrders=async who=>(await (await get('/api/buyer/quotes',who.buyer)).json()).quotes;
  assert.equal((await post(path,{quoteId:alice.reference})).status,401);
  assert.equal((await newAttempt(bob,alice.reference)).status,404);
  assert.equal((await newAttempt(alice,awaitingId)).status,404);
  assert((await readOrders(alice)).some(q=>q.id===awaitingId&&q.status==='new'));
  assert(!(await readOrders(bob)).some(q=>q.id===alice.reference));
  assert.equal((await get('/api/buyer/quotes?page=-1',alice.buyer)).status,400);

  const quoteRoute='/api/admin/quotes/'+alice.reference;
  const ship=quoteRoute+'/ship';
  const shipment={carrier:'Sample Freight',tracking_reference:'DEMO-123',shipping_address:'Sample Importer\n1 Example Lane\nNewark, NJ 07102, US',
    dispatch_date:new Date().toISOString().slice(0,10),address_confirmed:true};
  const filter=async value=>(await (await get('/api/admin/quotes?shipping='+value,admin)).json()).quotes;
  assert.equal((await post(ship,shipment)).status,401);
  assert.equal((await post(ship,shipment,alice.buyer)).status,401);
  assert.equal((await post(ship,shipment,admin)).status,409);
  assert(!(await filter('ready')).some(q=>q.id===alice.reference));
  assert.equal((await get('/api/admin/quotes?shipping=unknown',admin)).status,400);

  const repeat={requestKey:randomUUID(),company:'Sample Retail',contact:'Purchase Desk',productId:'door-mats',
    quantity:700,unit:'pieces',destination:'Boston, MA',message:'Repeat sample',consent:true,
    email:'other@example.com',phone:'+12025550123'};
  const startRepeat=(who,body=repeat)=>post('/api/buyer/quotes',body,who.buyer);
  assert.equal((await post('/api/buyer/quotes',repeat)).status,401);
  assert.equal((await startRepeat(alice)).status,403);
  assert.equal((await (await get('/api/buyer/session',alice.buyer)).json()).repeatQuote,null);

  const concurrent=await Promise.all([newAttempt(alice),newAttempt(alice)]);
  assert.deepEqual(concurrent.map(r=>r.status).sort(),[200,201]);
  const [initial,duplicate]=await Promise.all(concurrent.map(r=>r.json()));
  assert.equal(initial.checkoutPath,duplicate.checkoutPath);
  const attempt=payload=>path+'/'+new URL(payload.checkoutPath,'http://127.0.0.1').searchParams.get('session');
  const session=attempt(initial);
  assert.equal((await get(session,bob.buyer)).status,404);
  assert.equal((await get(session)).status,401);
  const summary=(await (await get(session,alice.buyer)).json()).checkout;
  assert.equal(summary.total_cents,149995);assert.equal(summary.currency,'USD');
  assert.equal((await post(session+'/simulate',{outcome:'paid'},bob.buyer)).status,404);
  assert.equal((await post(session+'/simulate',{outcome:'paid'},{...alice.buyer,Origin:'https://outside.example'})).status,403);
  const simulate=(url,outcome)=>post(url+'/simulate',{outcome,total_cents:1,currency:'INR'},alice.buyer);
  assert.equal((await simulate(session,'failed')).status,200);
  assert.equal((await simulate(session,'paid')).status,409);
  assert.equal((await post(ship,shipment,admin)).status,409);
  assert.equal((await readOrders(alice)).find(q=>q.id===alice.reference).payment_status,'failed');
  const retry=await newAttempt(alice);assert.equal(retry.status,201);
  const second=attempt(await retry.json());assert.notEqual(second,session);
  assert.equal((await simulate(second,'cancelled')).status,200);
  const last=attempt(await (await newAttempt(alice)).json());
  const success=await simulate(last,'paid');
  const paid=(await success.json()).checkout;
  assert.equal(paid.status,'paid');assert.equal(paid.total_cents,149995);assert.ok(paid.finished_at);
  assert.equal((await simulate(last,'paid')).status,200);
  assert.equal((await simulate(last,'cancelled')).status,409);
  assert.equal((await newAttempt(alice)).status,409);
  assert.equal(db.prepare("SELECT count(*) n FROM demo_checkouts WHERE quote_id=? AND status='paid'").get(alice.reference).n,1);
  const seller=(await (await get('/api/admin/quotes/'+alice.reference,admin)).json()).quote;
  const buyer=(await readOrders(alice)).find(q=>q.id===alice.reference);
  assert.equal(seller.payment_status,'paid');assert.equal(buyer.payment_status,'paid');
  assert.equal(seller.payment_reference,buyer.payment_reference);assert.ok(buyer.paid_at);
  assert.equal(seller.shipping_status,'ready');
  assert((await filter('ready')).some(q=>q.id===alice.reference));
  assert.equal((await post(ship,shipment,{Cookie:admin.Cookie})).status,403);
  assert.equal((await post(ship,shipment,{...admin,Origin:'https://outside.example'})).status,403);
  assert.equal((await post(ship,{...shipment,address_confirmed:false},admin)).status,400);
  assert.equal((await post(ship,{...shipment,dispatch_date:'2026-02-30'},admin)).status,400);
  assert.equal((await post(ship,{...shipment,dispatch_date:'9999-01-01'},admin)).status,400);
  assert.equal((await post(ship,shipment,admin)).status,201);
  assert(!(await filter('ready')).some(q=>q.id===alice.reference));
  const shipped=(await filter('shipped')).find(q=>q.id===alice.reference);
  assert.equal(shipped.shipping_status,'shipped');
  assert.equal(shipped.shipping_address,undefined);
  const own=(await readOrders(alice)).find(q=>q.id===alice.reference);
  for(const k of ['carrier','tracking_reference','shipping_address','dispatch_date'])assert.equal(own[k],shipment[k]);
  assert(!(await readOrders(bob)).some(q=>q.tracking_reference===shipment.tracking_reference));
  const updated={...shipment,tracking_reference:'DEMO-456'};
  assert.equal((await post(ship,updated,admin)).status,200);
  assert.equal((await readOrders(alice)).find(q=>q.id===alice.reference).tracking_reference,updated.tracking_reference);
  assert.equal(db.prepare('SELECT count(*) n FROM demo_shipments WHERE quote_id=?').get(alice.reference).n,1);
  const eligible=await (await get('/api/buyer/session',alice.buyer)).json();
  assert.deepEqual(eligible.repeatQuote,{company:'Sample Buyer',contact:'Example'});
  assert.equal((await startRepeat(bob)).status,403);
  assert.equal((await startRepeat(alice,{...repeat,consent:false})).status,400);
  assert.equal((await post('/api/buyer/quotes',repeat,{...alice.buyer,Origin:'https://other.example'})).status,403);
  const parallel=await Promise.all([startRepeat(alice),startRepeat(alice)]);
  assert.deepEqual(parallel.map(r=>r.status).sort(),[200,201]);
  const results=await Promise.all(parallel.map(r=>r.json()));
  const newRef=results[0].reference;
  assert.equal(newRef,results[1].reference);
  assert.equal((await startRepeat(alice,{...repeat,quantity:701})).status,409);
  const row=(await (await get('/api/admin/quotes/'+newRef,admin)).json()).quote;
  assert.equal(row.repeat_verified_from,alice.reference);
  assert.equal(row.email,'alice@example.com');assert.equal(row.phone,'+12025550121');
  assert.equal(row.status,'new');assert.equal(row.payment_status,null);
  assert((await readOrders(alice)).some(q=>q.id===newRef));
  assert(!(await readOrders(bob)).some(q=>q.id===newRef));

});

test('category and SKU catalog uses replaceable images and keeps hidden items out',async t=>{
  const {db,get,post,login}=await setup(t);
  await setAdmin(db,'admin',passphrase);
  const admin=await login();
  const path='/api/admin/category-cover';
  const initial=await (await get('/api/products')).json();
  assert.equal(initial.categories.length,10);
  assert.equal(initial.categories.reduce((sum,c)=>sum+c.count,0),59);
  const skus=initial.products.filter(p=>p.sku).map(p=>p.sku);
  assert.equal(skus.length,56);
  assert.equal(new Set(skus).size,56);
  const peat=initial.products.find(p=>p.sku==='IND-CP-BLK-501');
  const liner=initial.products.find(p=>p.sku==='IND-GD-BSK-12');
  assert.equal(peat.photoUrl,null);
  assert.notEqual(peat.sampleUrl,liner.sampleUrl);
  for(const p of initial.products){
    const illustration=await get(p.sampleUrl);
    assert.equal(illustration.headers.get('content-type'),'image/svg+xml');
    const svg=await illustration.text();
    assert.ok(svg.startsWith('<svg'));
    assert.ok(!svg.includes('undefined'));
  }
  const input={category:peat.category,photo};
  assert.equal((await post(path,input)).status,401);
  assert.equal((await post(path,input,{Cookie:admin.Cookie})).status,403);
  assert.equal((await post(path,{...input,photo:'AAAA'},admin)).status,400);
  assert.equal((await post(path,{...input,category:'Unknown Category'},admin)).status,400);
  const result=await post(path,input,admin);
  assert.equal(result.status,200);
  const {category:cover}=await result.json();
  assert.equal((await get(cover.coverUrl)).headers.get('content-type'),'image/webp');
  assert.equal((await (await get('/api/products')).json()).categories.find(c=>c.name===peat.category).coverUrl,cover.coverUrl);
  assert.equal((await post('/api/admin/products',{...product,sku:peat.sku.toLowerCase()},admin)).status,409);
  const changes={name:peat.name,description:peat.description,badge:peat.badge,category:peat.category,sku:peat.sku,photo};
  const edited=await post('/api/admin/products/'+peat.id,changes,admin);
  assert.equal(edited.status,200);
  const {product:updated}=await edited.json();
  assert.equal(updated.id,peat.id);
  assert.equal((await get(updated.photoUrl)).headers.get('content-type'),'image/webp');
  db.prepare('UPDATE products SET active=0 WHERE category=?').run(peat.category);
  const filtered=await (await get('/api/products')).json();
  assert.ok(!filtered.categories.some(c=>c.name===peat.category));
  assert.ok(!filtered.products.some(p=>p.id===peat.id));
  assert.equal((await get(cover.coverUrl)).status,404);
  assert.equal((await get(updated.photoUrl)).status,404);
  assert.equal((await post(path,{category:peat.category,photo:null},admin)).status,200);
  assert.equal((await (await get('/api/admin/products',admin)).json()).categories.find(c=>c.name===peat.category).coverUrl,null);
});

test('empty categories can be managed before products and renaming preserves images and product IDs',async t=>{
  const {db,get,post,login}=await setup(t);
  await setAdmin(db,'admin',passphrase);
  const admin=await login(), route='/api/admin/categories';
  const input={original:null,name:'Trade Samples',photo};
  assert.equal((await post(route,input)).status,401);
  assert.equal((await post(route,input,{Cookie:admin.Cookie})).status,403);
  const created=await post(route,input,admin);
  assert.equal(created.status,201);
  const {category}=await created.json();
  assert.equal(category.count,0);
  assert.equal((await get(category.previewUrl)).status,401);
  assert.equal((await get(category.previewUrl,admin)).headers.get('content-type'),'image/webp');
  assert.equal((await get(category.coverUrl)).status,404);
  assert.equal((await post(route,{...input,name:'trade samples'},admin)).status,409);
  const empty=(await (await get('/api/admin/products',admin)).json()).categories.find(c=>c.name===category.name);
  assert.equal(empty.count,0);
  const added=(await (await post('/api/admin/products',{...product,category:category.name},admin)).json()).product;
  assert.equal(added.category,category.name);
  assert.equal((await get(category.coverUrl)).status,200);
  const renamed=await post(route,{original:category.name,name:'trade Samples'},admin);
  assert.equal(renamed.status,200);
  const next=(await renamed.json()).category;
  assert.equal(next.name,'trade Samples');
  assert.equal(next.coverUrl,category.coverUrl);
  assert.equal(next.count,1);
  assert.equal(db.prepare('SELECT category FROM products WHERE id=?').get(added.id).category,next.name);
  const publicCatalog=await (await get('/api/products')).json();
  assert.ok(!publicCatalog.categories.some(c=>c.name===category.name));
  assert.ok(!('previewUrl' in publicCatalog.categories.find(c=>c.name===next.name)));
  assert.ok(!('previewUrl' in publicCatalog.products.find(p=>p.id===added.id)));
  const hidden=await post('/api/admin/products/'+added.id,{...product,category:next.name,active:false,photo:undefined},admin);
  assert.equal(hidden.status,200);
  assert.equal((await get(added.photoUrl)).status,404);
  assert.equal((await get(added.previewUrl,admin)).status,200);
  assert.equal((await get(added.previewUrl)).status,401);
  assert.equal((await get(next.coverUrl)).status,404);
  assert.equal((await post(route,{original:next.name,name:next.name,photo:null},admin)).status,200);
  assert.equal((await get(next.previewUrl,admin)).status,404);
});
