import { randomUUID } from 'node:crypto';

const uuid='[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const reference=new RegExp('^MC-'+uuid+'$');
const route=new RegExp('^/api/buyer/checkout/('+uuid+')(/simulate)?$');
export const latestPaymentJoin=' LEFT JOIN demo_checkouts pay ON pay.rowid=(SELECT max(rowid) FROM demo_checkouts WHERE quote_id=q.id)';
export const paymentFields="pay.status AS payment_status,CASE WHEN pay.status='paid' THEN pay.id END AS payment_reference,CASE WHEN pay.status='paid' THEN pay.finished_at END AS paid_at";
const fail=(status,error)=>({status,payload:{error}});
const result=(payload,status=200)=>({status,payload});

export function prepareCheckout(db){
  const quote=db.prepare(`SELECT q.id,a.total_cents,a.currency,pay.id AS attempt,pay.status AS payment_status
     FROM quotes q JOIN demo_approvals a ON a.quote_id=q.id `+latestPaymentJoin+`
     WHERE q.id=? AND q.email=? AND q.status='approved' AND q.verification_mode='local-demo'`);
  const get=db.prepare(`SELECT c.id,c.quote_id,c.total_cents,c.currency,c.status,c.finished_at,
     COALESCE(q.product_name,q.product_id) AS product_name,a.terms
     FROM demo_checkouts c JOIN quotes q ON q.id=c.quote_id JOIN demo_approvals a ON a.quote_id=q.id
     WHERE c.id=? AND q.email=? AND q.status='approved' AND q.verification_mode='local-demo'
     AND c.total_cents=a.total_cents AND c.currency=a.currency`);
  const insert=db.prepare("INSERT INTO demo_checkouts(id,quote_id,total_cents,currency,status,created_at) VALUES (?,?,?,?,'pending',?)");
  const finish=db.prepare("UPDATE demo_checkouts SET status=?,finished_at=? WHERE id=? AND status='pending'");
  function write(fn){
    db.exec('BEGIN IMMEDIATE');
    try{const value=fn();db.exec('COMMIT');return value;}
    catch(error){db.exec('ROLLBACK');throw error;}
  }
  function action(method,path,body,email){
    if(path==='/api/buyer/checkout' && method==='POST'){
      if(typeof body.quoteId!=='string'||!reference.test(body.quoteId))return fail(400,'Enter a valid quote reference.');
      return write(()=>{
        const row=quote.get(body.quoteId,email);
        if(!row)return fail(404,'Approved quote not found.');
        if(row.payment_status==='paid')return fail(409,'This quote is already paid in the demo.');
        if(row.payment_status==='pending')return result({checkoutPath:'/checkout?session='+row.attempt});
        const id=randomUUID();
        insert.run(id,row.id,row.total_cents,row.currency,new Date().toISOString());
        return result({checkoutPath:'/checkout?session='+id},201);
      });
    }
    const match=route.exec(path);
    if(!match)return fail(404,'Checkout not found.');
    const [,id,simulate]=match;
    if(method==='GET'&&!simulate){
      const row=get.get(id,email);
      return row?result({checkout:row}):fail(404,'Checkout not found.');
    }
    if(method!=='POST'||!simulate)return fail(404,'Checkout not found.');
    const outcome=body.outcome;
    if(!['paid','failed','cancelled'].includes(outcome))return fail(400,'Choose a valid demo result.');

    // A simulator control, not a provider webhook or live payment endpoint.
    // The server loads the approved amount and owns the only state transition.
    return write(()=>{
      const row=get.get(id,email);
      if(!row)return fail(404,'Checkout not found.');
      if(row.status===outcome)return result({checkout:row});
      if(row.status!=='pending')return fail(409,'This demo checkout is already closed.');
      finish.run(outcome,new Date().toISOString(),id);
      return result({checkout:get.get(id,email)});
    });
  }
  return {action};
}
