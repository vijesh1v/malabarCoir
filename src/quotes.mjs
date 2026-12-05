import { database } from './db.mjs';
process.umask(0o077);
const db=database(process.env.DB_PATH || 'data/quotes.sqlite');
try{
  const ref=process.argv[2];
  const rows=ref?db.prepare('SELECT * FROM quotes WHERE id=?').all(ref):
    db.prepare('SELECT id,created_at,status,company,product_id,quantity,unit,destination FROM quotes ORDER BY created_at DESC LIMIT 100').all();
  console.log(JSON.stringify(rows,null,2));
}finally{db.close()}
