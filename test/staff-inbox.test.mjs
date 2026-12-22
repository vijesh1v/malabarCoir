import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { postgresPreview } from '../src/postgres-preview.mjs';
import { postgresRfq } from '../src/postgres-rfq.mjs';
import { staffQuotes } from '../src/staff-quotes.mjs';
import { staffDesk } from '../src/staff-desk.mjs';

const origin='https://malabar-coirs-demo.onrender.com';
const sql=path=>readFile(new URL('../'+path,import.meta.url),'utf8');
const secret=()=>randomBytes(32).toString('base64url');

test('private staff inbox accepts or declines exactly once without broadening buyer access',async t=>{
  const db=new PGlite();
  t.after(()=>db.close());
  for(const path of [
    'supabase/migrations/20261220092000_malabar_rfq.sql',
    'supabase/migrations/20261220094000_malabar_preview_role.sql',
    'supabase/migrations/20261221134000_malabar_demo_web_role.sql',
    'supabase/migrations/20261222134500_malabar_staff_inbox.sql',
    'database/staging/sample-catalog.sql'
  ]) await db.exec(await sql(path));
  const verifiedId='MC-'+randomUUID();
  await db.query("insert into malabar.quotes(id,company,contact,email,phone,product_id,product_name,sku_snapshot,quantity,unit,destination,email_verified_at,phone_verified_at,consented_at) values($1,'Excluded','Verified','real@example.com','+12025550123','sample-coir-mat','Sample Coir Doormat','DEMO-MAT-001',1,'pieces','Not shown',now(),now(),now())",[verifiedId]);
  // A serialized PGlite adapter emulates independent PostgreSQL service logins.
  let tail=Promise.resolve();
  function roleDb(role) {
    return {query(statement,values){
      const job=tail.then(async()=>{
        await db.exec('set role '+role);
        try {const {rows,affectedRows}=await db.query(statement,values);return {rows,rowCount:affectedRows};}
        finally {await db.exec('reset role');}
      });
      tail=job.catch(()=>{});
      return job;
    }};
  }
  const buyerDb=roleDb('malabar_demo_web'), staffDb=roleDb('malabar_demo_staff');
  const rfq=postgresRfq(buyerDb,{role:'malabar_demo_web',fixtureOnly:true});
  const quotes=staffQuotes(staffDb);
  await rfq.verifyRole(); await quotes.verifyRole();
  await assert.rejects(buyerDb.query('select id from malabar.quotes'),{code:'42501'});
  await assert.rejects(buyerDb.query('select * from malabar.staff_quote_decisions'),{code:'42501'});
  await assert.rejects(staffDb.query("update malabar.quotes set status='closed'"),{code:'42501'});
  await assert.rejects(staffDb.query('delete from malabar.staff_quote_decisions'),{code:'42501'});
  await assert.rejects(staffDb.query("update malabar.staff_quote_decisions set decision='declined'"),{code:'42501'});
  await assert.rejects(staffDb.query("insert into malabar.staff_quote_decisions (quote_id,decision) values ($1,'accepted')",[verifiedId]),{code:'42501'});
  const password=secret(), staffPassword=secret();
  let now=Date.now();
  const server=postgresPreview(rfq,{hosted:{origin,password},staff:staffDesk(quotes,{origin,password:staffPassword,buyerPassword:password,now:()=>now})});
  server.listen(0,'127.0.0.1'); await once(server,'listening');
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const basic='Basic '+Buffer.from('demo:'+password).toString('base64');
  const invoke=(path,{method='GET',body,form=false,headers={}}={})=>new Promise((resolve,reject)=>{
    const req=http.request({hostname:'127.0.0.1',port:server.address().port,path,method,headers:{
      host:new URL(origin).host,'x-forwarded-proto':'https',
      ...(body?{origin,'content-type':form?'application/x-www-form-urlencoded':'application/json'}:{}),...headers
    }},res=>{const chunks=[];res.on('data',b=>chunks.push(b));res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,text:Buffer.concat(chunks).toString()}));});
    req.on('error',reject);
    req.end(body?(form?new URLSearchParams(body).toString():JSON.stringify(body)):undefined);
  });
  const post=(path,body,headers={})=>invoke(path,{method:'POST',body,headers,form:true});
  const buyerPost=(path,body)=>invoke(path,{method:'POST',body,headers:{authorization:basic}});
  const sample={email:'buyer@example.test',phone:'+12025550123',company:'<script>Sample</script>',contact:'Sample Buyer',productId:'sample-coir-mat',quantity:8,unit:'cartons',destination:'Test destination',consent:true};
  async function requestQuote(details) {
    const start=await buyerPost('/api/verification/start',details);
    assert.equal(start.status,201);
    const {challengeId}=JSON.parse(start.text);
    assert.equal((await buyerPost('/api/verification/confirm',{challengeId,emailCode:'123456',phoneCode:'654321'})).status,200);
    const saved=await buyerPost('/api/quotes',{...details,challengeId});
    assert.equal(saved.status,201);return JSON.parse(saved.text).reference;
  }
  const first=await requestQuote(sample);
  const second=await requestQuote({...sample,email:'second@example.test',phone:'+12025550124'});
  assert.equal((await invoke('/')).status,401);
  assert.match((await invoke('/',{headers:{authorization:basic}})).text,/Staff sign-in/);
  const staffLoginPage=await invoke('/staff',{headers:{authorization:basic}});
  assert.match(staffLoginPage.text,/Staff sign-in/);
  assert.equal(staffLoginPage.headers['referrer-policy'],'same-origin');
  assert.equal((await invoke('/',{headers:{authorization:basic}})).headers['referrer-policy'],'no-referrer');
  assert.doesNotMatch((await invoke('/staff')).text,new RegExp(first));
  assert.equal((await invoke('/staff',{headers:{'x-forwarded-proto':'http'}})).status,403);
  assert.equal((await post('/staff/login',{username:'staff',password:staffPassword},{origin:'https://elsewhere.test'})).status,403);
  assert.equal((await post('/staff/login',{username:'staff',password:staffPassword},{origin:'null'})).status,403);
  assert.equal((await post('/staff/login',{username:'staff',password})).status,401);
  const login=await post('/staff/login',{username:'staff',password:staffPassword});
  assert.equal(login.status,303);
  const setCookie=login.headers['set-cookie'][0];
  assert.match(setCookie,/HttpOnly; Secure; SameSite=Strict/);
  const cookie=setCookie.split(';')[0];
  const inbox=await invoke('/staff',{headers:{cookie}});
  assert.equal(inbox.status,200);
  assert.equal(inbox.headers['referrer-policy'],'same-origin');
  assert.match(inbox.text,new RegExp(first));
  assert.match(inbox.text,new RegExp(second));
  assert.doesNotMatch(inbox.text,new RegExp(verifiedId));
  assert.doesNotMatch(inbox.text,/<script>Sample<\/script>/);
  assert.match(inbox.text,/&lt;script&gt;Sample&lt;\/script&gt;/);
  assert.equal((await invoke('/api/products',{headers:{cookie}})).status,401);
  const csrf=/name="csrf" value="([^"]+)"/.exec(inbox.text)[1];
  const decision={reference:first,decision:'accepted',csrf};
  assert.equal((await post('/staff/decision',decision,{authorization:basic})).status,401);
  assert.equal((await post('/staff/decision',{...decision,csrf:'bad'},{cookie})).status,403);
  assert.equal((await post('/staff/decision',decision,{cookie,origin:'https://elsewhere.test'})).status,403);
  const accepted=await post('/staff/decision',decision,{cookie});
  assert.equal(accepted.status,303);
  assert.match((await invoke(accepted.headers.location,{headers:{cookie}})).text,/Accepted for processing/);
  assert.equal((await post('/staff/decision',{...decision,decision:'declined'},{cookie})).status,409);
  const declined=await post('/staff/decision',{...decision,reference:second,decision:'declined'},{cookie});
  assert.equal(declined.status,303);
  assert.match((await invoke(declined.headers.location,{headers:{cookie}})).text,/>Declined</);
  assert.deepEqual((await staffQuotes(staffDb).list(first)).map(row=>row.decision),['accepted']);
  assert.deepEqual((await staffQuotes(staffDb).list(second)).map(row=>row.decision),['declined']);
  assert.equal((await db.query('select count(*)::int as n from malabar.staff_quote_decisions')).rows[0].n,2);
  assert.equal((await post('/staff/logout',{csrf},{cookie})).status,303);
  assert.doesNotMatch((await invoke('/staff',{headers:{cookie}})).text,new RegExp(first));
  const next=await post('/staff/login',{username:'staff',password:staffPassword});
  const nextCookie=next.headers['set-cookie'][0].split(';')[0];
  now+=3600000;
  assert.doesNotMatch((await invoke('/staff',{headers:{cookie:nextCookie}})).text,new RegExp(first));
  for(let i=0;i<10;i++) assert.equal((await post('/staff/login',{username:'staff',password:'wrong'})).status,401);
  assert.equal((await post('/staff/login',{username:'staff',password:staffPassword})).status,429);
});
test('staff credential must be different from buyer credential',()=>{
  const password=secret();
  assert.throws(()=>staffDesk({}, {origin,password,buyerPassword:password}),/separate/);
  assert.throws(()=>staffDesk({}, {origin,password:'weak'}),/separate/);
});
