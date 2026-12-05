import { database } from './db.mjs';
import { app } from './server.mjs';
process.umask(0o077);
const db=database(process.env.DB_PATH || 'data/quotes.sqlite');
const port=Number(process.env.PORT || 3000);
const host=process.env.HOST || '127.0.0.1';
const server=app(db,{allowedOrigin:process.env.PUBLIC_ORIGIN,contactEnv:process.env});
server.listen(port,host,()=>console.log('Malabar Coirs listening on http://'+host+':'+server.address().port));
for(const signal of ['SIGTERM','SIGINT']) process.on(signal,()=>server.close(()=>db.close()));
