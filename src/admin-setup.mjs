import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { database } from './db.mjs';
import { setAdmin } from './admin.mjs';

if(!process.stdin.isTTY || !process.stdout.isTTY){
  console.error('Run npm run admin:setup from an interactive terminal.');
  process.exit(1);
}
let quiet=false;
const muted=new Writable({write(chunk,encoding,done){if(!quiet)process.stdout.write(chunk);done();}});
const terminal=createInterface({input:process.stdin,output:muted,terminal:true});
terminal.on('SIGINT',()=>{quiet=false;process.stdout.write('\nCancelled.\n');terminal.close();process.exit(130);});
async function secret(label) {
  process.stdout.write(label);quiet=true;
  try{return await terminal.question('');}
  finally{quiet=false;process.stdout.write('\n');}
}
try{
  const username=await terminal.question('Admin username [admin]: ');
  const password=await secret('New passphrase (14+ characters): ');
  const confirm=await secret('Repeat passphrase: ');
  if(password!==confirm)throw new Error('The passphrases do not match. Nothing was changed.');
  process.umask(0o077);
  const db=database(process.env.DB_PATH||'data/quotes.sqlite');
  try{console.log('Admin account saved for '+await setAdmin(db,username.trim()||'admin',password)+'. Old sessions have been invalidated.');}
  finally{db.close();}
}catch(e){console.error(e.message);process.exitCode=1;}
finally{terminal.close();}
