const $=id=>document.getElementById(id);
const register=$('buyer-register'), login=$('buyer-login'), list=$('buyer-quote-list');
const state=$('buyer-status'), signout=$('buyer-signout');
const prev=$('orders-prev'),next=$('orders-next'),ordersPage=$('orders-page');
let pageNumber=1,listVersion=0;
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
let token=new URLSearchParams(location.hash.slice(1)).get('invite');
if(location.hash)history.replaceState(null,'',location.pathname);
const say=value=>state.textContent=value;
function el(tag,text){
  const node=document.createElement(tag);node.textContent=text??'';return node;
}
function show(panel){
  for(const id of ['register-panel','buyer-login-panel','buyer-quotes'])$(id).hidden=id!==panel;
  signout.hidden=panel!=='buyer-quotes';
  if(panel!=='buyer-quotes'){listVersion++;list.replaceChildren();}
}
async function api(route,body){
  const opts=body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{};
  const r=await fetch('/api/buyer/'+route,opts);
  const data=await r.json();
  if(!r.ok)throw Object.assign(new Error(data.error||'Could not complete your request.'),{status:r.status});
  return data;
}
const paymentLabels={
  pending:'Checkout started (demo)',paid:'Paid (demo)',failed:'Payment failed (demo)',cancelled:'Checkout cancelled (demo)'
};
function date(value){return new Date(value).toLocaleString();}
async function loadQuotes(page=1){
  const version=++listVersion;
  const {quotes,hasNext}=await api('quotes?page='+page);
  if(version!==listVersion)return;
  list.replaceChildren();
  for(const q of quotes){
    const item=el('article');item.className='quote-detail';
    const title=el('div');title.className='order-title';
    const badge=el('span',q.status==='approved'?(paymentLabels[q.payment_status]||'Approved · awaiting payment'):'Awaiting seller approval');
    badge.className='order-badge'+(q.payment_status==='paid'?' is-paid':'');
    title.append(el('h3',q.id),badge);
    if(q.shipping_status==='shipped'){
      const shippingBadge=el('span','Shipped (demo)');shippingBadge.className='order-badge is-shipped';
      title.append(shippingBadge);
    }
    item.append(title,el('p',q.product_name+' · '+q.quantity+' '+q.unit));
    const details=el('dl');
    for(const [k,v] of [
      ['Submitted',date(q.created_at)],['Company',q.company],['Contact',q.contact],['Delivery destination',q.destination],
      ['Request notes',q.message||'None'],
      ...(q.approved_at?[['Approved',date(q.approved_at)],['Approved total',q.currency+' '+(q.total_cents/100).toFixed(2)],['Price and delivery terms',q.terms]]:[]),
      ...(q.paid_at?[['Demo payment recorded',date(q.paid_at)],['Demo payment reference',q.payment_reference]]:[]),
      ...(q.shipping_status==='ready'?[['Shipping','Preparing shipment (demo)']]:[]),
      ...(q.shipping_status==='shipped'?[['Carrier',q.carrier],['Tracking or freight reference',q.tracking_reference],
        ['Dispatch date',q.dispatch_date],['Delivery address',q.shipping_address]]:[])
    ])details.append(el('dt',k),el('dd',v));
    item.append(details);
    if(q.status==='approved'&&q.approved_at&&q.payment_status!=='paid'){
      const button=el('button',q.payment_status==='pending'?'Resume demo checkout':q.payment_status?'Retry demo payment':'Pay now (demo)');
      button.className='button small';button.type='button';
      button.addEventListener('click',async()=>{
        button.disabled=true;say('Opening demo checkout…');
        try{const dest=await api('checkout',{quoteId:q.id});location.assign(dest.checkoutPath);}
        catch(error){say(error.message);button.disabled=false;}
      });
      item.append(button);
    }
    list.append(item);
  }
  if(!quotes.length)list.append(el('p',page===1?'No orders yet.':'No orders on this page.'));
  pageNumber=page;prev.hidden=page===1;next.hidden=!hasNext;
  ordersPage.textContent=hasNext||page>1?'Page '+page:'';
  show('buyer-quotes');say('');
}
function turnPage(page){
  loadQuotes(page).catch(error=>say(error.message));
}
prev.addEventListener('click',()=>turnPage(Math.max(1,pageNumber-1)));
next.addEventListener('click',()=>turnPage(pageNumber+1));
function onSubmit(form,route,makeBody){
  form.addEventListener('submit',async e=>{
    e.preventDefault();
    const button=form.querySelector('button[type=submit]');
    if(button.disabled)return;
    button.disabled=true;
    try{
      const body=makeBody(new FormData(form));
      await api(route,body);token=null;form.reset();
      try{await loadQuotes();}catch{say('Signed in, but quotes could not load. Refresh the page to try again.');}
    }catch(error){say(error.message);}
    finally{button.disabled=false;}
  });
}
onSubmit(register,'register',values=>{
  if(values.get('password')!==values.get('confirmation'))throw new Error('The passwords do not match.');
  return {token,password:values.get('password')};
});
onSubmit(login,'login',values=>Object.fromEntries(values));
signout.addEventListener('click',async()=>{
  signout.disabled=true;
  try{await api('logout',{});login.reset();show('buyer-login-panel');say('Signed out.');}
  catch(error){say(error.message);}
  finally{signout.disabled=false;}
});
try{
  const session=await api('session');
  if(token) {show('register-panel');say('This invitation can be used once.');}
  else if(session.authenticated)await loadQuotes();
  else {show('buyer-login-panel');say('');}
}catch(error){say(error.message);}
