import { database } from './db.mjs';
import { app } from './server.mjs';
process.umask(0o077);
const port=Number(process.env.PORT || 3000);
const host=process.env.HOST || '127.0.0.1';
const demo=process.argv.includes('--local-otp-demo');
if (demo && (!['127.0.0.1','::1'].includes(host) || process.env.PUBLIC_ORIGIN || process.env.NODE_ENV==='production')) {
  console.error('Local OTP demo requires a loopback HOST, no PUBLIC_ORIGIN, and a non-production environment.');
  process.exit(1);
}
const db=database(process.env.DB_PATH || 'data/quotes.sqlite');
const deliverDemo=demo ? ({emailCode,phoneCode})=>{
  console.log('[LOCAL DEMO ONLY] Email code: '+emailCode+' | Phone code: '+phoneCode);
} : undefined;
const server=app(db,{allowedOrigin:process.env.PUBLIC_ORIGIN,contactEnv:process.env,deliverDemo});
server.listen(port,host,()=>console.log('Malabar Coirs listening on http://'+host+':'+server.address().port));
for(const signal of ['SIGTERM','SIGINT']) process.on(signal,()=>server.close(()=>db.close()));
