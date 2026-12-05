import assert from 'node:assert/strict';
import { test } from 'node:test';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { app } from '../src/server.mjs';
import { database } from '../src/db.mjs';
const sample={company:'Sample Wholesale',contact:'Demo Buyer',email:'buyer@example.com',productId:'door-mats',quantity:250,unit:'pieces',destination:'Newark, NJ, United States',consent:true,message:'Sample only'};
async function setup(t,options,file=':memory:'){
  const db=database(file),server=app(db,options);
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));db.close();});
  const url='http://127.0.0.1:'+server.address().port;
  const post=(body=sample,headers={})=>fetch(url+'/api/quotes',{method:'POST',headers:{'Content-Type':'application/json',...headers},body:typeof body==='string'?body:JSON.stringify(body)});
  return {db,url,post};
}
test('storefront, assets, catalog and health are served',async t=>{
  const {url}=await setup(t);
  const page=await fetch(url);
  assert.equal(page.status,200);const html=await page.text();
  for(const part of [/Malabar Coirs/,/id="about"/,/id="contact"/,/<header/,/<footer/])assert.match(html,part);
  assert.match(page.headers.get('content-security-policy'),/frame-ancestors 'none'/);
  for(const asset of ['styles.css','app.js','contact.js','coir.svg'])assert.equal((await fetch(url+'/'+asset)).status,200);
  const list=await (await fetch(url+'/api/products')).json();
  assert.equal(list.products.length,3);
  assert.deepEqual(await (await fetch(url+'/health')).json(),{status:'ok'});
});
test('valid quote returns reference and is persisted',async t=>{
  const folder=mkdtempSync(join(tmpdir(),'malabar-test-'));
  const path=join(folder,'db.sqlite');let ref;
  try{
    await t.test('submit from the storefront origin',async sub=>{
      const {url,post,db}=await setup(sub,{},path);
      const r=await post(sample,{Origin:url});
      assert.equal(r.status,201);
      ({reference:ref}=await r.json());
      assert.match(ref,/^MC-[0-9a-f-]{36}$/);
      assert.equal(db.prepare('SELECT quantity FROM quotes WHERE id=?').get(ref).quantity,250);
    });
    const reopened=database(path);
    try{
      const row=reopened.prepare('SELECT company,product_id,status FROM quotes WHERE id=?').get(ref);
      assert.equal(row.company,'Sample Wholesale');assert.equal(row.product_id,'door-mats');assert.equal(row.status,'new');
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
  const {post,db}=await setup(t,{rateMax:2});
  assert.equal((await post()).status,201);
  assert.equal((await post()).status,201);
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
