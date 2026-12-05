const $=id=>document.getElementById(id);
const state=$('checkout-status'), summary=$('checkout-summary'), actions=$('checkout-actions');
const id=new URLSearchParams(location.search).get('session')||'';
const valid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id);
const endpoint='/api/buyer/checkout/'+id;
const labels={pending:'Choose a simulator result. Nothing will be charged.',
  paid:'Demo payment recorded. No money was collected.',
  failed:'Demo payment failed. You can retry from My Orders.',
  cancelled:'Demo checkout cancelled. You can try again from My Orders.'};
const controls=[...actions.querySelectorAll('button')];
let busy=false;
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
async function api(outcome){
  const opts=outcome?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({outcome})}:{};
  const response=await fetch(endpoint+(outcome?'/simulate':''),opts);
  const payload=await response.json();
  if(!response.ok)throw Object.assign(new Error(payload.error||'Checkout could not load.'),{status:response.status});
  return payload.checkout;
}
function render(checkout){
  $('checkout-amount').textContent=checkout.currency+' '+(checkout.total_cents/100).toFixed(2);
  $('checkout-order').textContent=checkout.product_name+' · '+checkout.quote_id;
  $('checkout-terms').textContent=checkout.terms;
  state.textContent=labels[checkout.status];
  actions.hidden=checkout.status!=='pending';
  summary.hidden=false;
}
for(const button of controls)button.addEventListener('click',async()=>{
  if(busy||actions.hidden)return;
  busy=true;for(const control of controls)control.disabled=true;
  try{render(await api(button.dataset.outcome));state.focus();}
  catch(error){
    if(error.status===401){summary.hidden=true;actions.hidden=true;}
    state.textContent=error.message;
  }
  finally{busy=false;for(const control of controls)control.disabled=false;}
});
try{
  if(!valid)throw new Error('Open an approved order in My Orders to start checkout.');
  render(await api());
}catch(error){state.textContent=error.message;}
