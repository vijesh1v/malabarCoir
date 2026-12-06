// Local fulfillment records. These never book or contact a carrier.
export const shipmentJoin=' LEFT JOIN demo_shipments ship ON ship.quote_id=q.id AND ship.payment_id=pay.id AND pay.status=\'paid\'';
export const shipmentState="CASE WHEN ship.quote_id IS NOT NULL THEN 'shipped' WHEN pay.status='paid' THEN 'ready' END AS shipping_status";
export const shipmentDetail='ship.carrier,ship.tracking_reference,ship.shipping_address,ship.dispatch_date';

const text=(value,max,multiline=false)=>{
  if(typeof value!=='string')return null;
  const trimmed=value.trim().replace(/\r\n/g,'\n');
  const controls=multiline?/[\x00-\x08\x0b-\x1f\x7f]/:/[\x00-\x1f\x7f]/;
  return trimmed && trimmed.length<=max && !controls.test(trimmed)?trimmed:null;
};
function validDate(value){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  const date=new Date(value+'T00:00:00.000Z');
  return !Number.isNaN(date.getTime())&&date.toISOString().slice(0,10)===value;
}
const day=value=>new Date(value).toISOString().slice(0,10);
const result=(status,payload)=>({status,payload});
const fail=(status,error)=>result(status,{error});

export function prepareShipping(db,{demoOrigin}){
  const paid=db.prepare(`SELECT p.id,p.finished_at FROM quotes q JOIN demo_checkouts p ON p.quote_id=q.id
    WHERE q.id=? AND q.verification_mode='local-demo' AND q.status='approved' AND p.status='paid'`);
  const existing=db.prepare('SELECT quote_id FROM demo_shipments WHERE quote_id=?');
  const store=db.prepare(`INSERT INTO demo_shipments(quote_id,payment_id,carrier,tracking_reference,shipping_address,dispatch_date,updated_at)
    VALUES (?,?,?,?,?,?,?) ON CONFLICT(quote_id) DO UPDATE SET carrier=excluded.carrier,
    tracking_reference=excluded.tracking_reference,shipping_address=excluded.shipping_address,
    dispatch_date=excluded.dispatch_date,updated_at=excluded.updated_at`);
  function save(req,id,body){
    if(!demoOrigin(req))return fail(503,'Shipping is available only in the local demo.');
    const carrier=text(body.carrier,90), tracking=text(body.tracking_reference,120),
      address=text(body.shipping_address,600,true), dispatch=body.dispatch_date;
    if(!carrier||!tracking||!address||!validDate(dispatch)||body.address_confirmed!==true)
      return fail(400,'Enter the carrier, tracking or freight reference, dispatch date, and confirm the complete delivery address.');
    db.exec('BEGIN IMMEDIATE');
    try{
      const payment=paid.get(id);
      if(!payment){db.exec('ROLLBACK');return fail(409,'Record a successful payment before marking this order shipped.');}
      // Allow the dispatch date in the seller's time zone, including around UTC midnight.
      if(dispatch<day(Date.parse(payment.finished_at)-12*60*60_000)||dispatch>day(Date.now()+14*60*60_000)){
        db.exec('ROLLBACK');return fail(400,'Dispatch date must be between the payment date and today.');
      }
      const status=existing.get(id)?200:201;
      store.run(id,payment.id,carrier,tracking,address,dispatch,new Date().toISOString());
      db.exec('COMMIT');
      return result(status,{shipping_status:'shipped'});
    }catch(error){db.exec('ROLLBACK');throw error;}
  }
  return {save,available:req=>Boolean(demoOrigin(req))};
}
