import { normalizeContacts } from './verification.mjs';

export const headers={
  'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY',
  'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  'Permissions-Policy':'camera=(), microphone=(), geolocation=()','Cache-Control':'no-store'
};
const units=new Set(['pieces','cartons','kilograms','pallets']);
export function validate(value, hasProduct) {
  if(!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const limits={company:120,contact:100,productId:55,unit:20,destination:120,message:1200};
  const result={};
  for(const [field,max] of Object.entries(limits)){
    const raw=value[field] ?? '';
    if(typeof raw!=='string') return null;
    const v=raw.trim();
    if(v.length>max || (!v && field!=='message') || (field!=='message' && /[\x00-\x1f\x7f]/.test(v))) return null;
    result[field]=v;
  }
  const contacts=normalizeContacts(value);
  if(!contacts || !hasProduct(result.productId) || !units.has(result.unit)) return null;
  const q=value.quantity;
  if(!Number.isSafeInteger(q) || q<1 || q>1000000) return null;
  if(value.consent!==true) return null;
  result.quantity=q;
  return {...result,...contacts};
}
export async function readJson(req) {
  const chunks=[];
  let size=0;
  for await(const chunk of req.iterator({destroyOnReturn:false})){
    size+=chunk.length;
    if(size>8192){req.resume();return {oversize:true};}
    chunks.push(chunk);
  }
  try{return {body:JSON.parse(Buffer.concat(chunks).toString('utf8'))};}
  catch{return {};}
}
