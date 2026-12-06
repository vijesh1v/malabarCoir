const $=id=>document.getElementById(id);
const register=$('buyer-register'), list=$('buyer-quote-list');
const state=$('buyer-status'), signout=$('buyer-signout');
const prev=$('orders-prev'),next=$('orders-next'),ordersPage=$('orders-page');
const repeatButton=$('start-repeat'), repeatForm=$('repeat-form'), repeatState=$('repeat-state');
const repeatSubmit=repeatForm.querySelector('button[type=submit]');
const picker=$('repeat-product');
let pageNumber=1,listVersion=0,profile=null,requestKey=null,sending=false,loadingProducts=false;
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
let token=new URLSearchParams(location.hash.slice(1)).get('invite');
if(location.hash)history.replaceState(null,'',location.pathname);
const say=value=>state.textContent=value;
function el(tag,text){
  const node=document.createElement(tag);node.textContent=text??'';return node;
}
function show(panel){
  for(const id of ['register-panel','buyer-quotes'])$(id).hidden=id!==panel;
  $('repeat-panel').hidden=panel!=='buyer-quotes';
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
const paymentLabels={pending:'In progress (demo)',paid:'Paid (demo)',failed:'Failed (demo)',cancelled:'Cancelled (demo)'};
function date(value){return new Date(value).toLocaleString();}
function listing(fields){
  const details=el('dl');
  for(const [key,value] of fields)details.append(el('dt',key),el('dd',value));
  return details;
}
function card(number,label,status,style){
  const section=el('section');section.className='order-stage';
  const heading=el('h4',label), marker=el('span',number);marker.className='stage-number';marker.setAttribute('aria-hidden','true');
  heading.prepend(marker);section.append(heading);
  const badge=el('p',status);badge.className='order-badge'+(style?' '+style:'');section.append(badge);
  return section;
}
function order(q){
  const item=el('article');item.className='buyer-order';
  const title=el('header');title.className='buyer-order-heading';
  title.append(el('p','Quote '+q.id),el('h3',q.product_name),el('p',q.quantity+' '+q.unit+' · '+q.destination));
  const stages=el('div');stages.className='order-stage-grid';
  const request=card('1','Request','Submitted','is-paid');
  request.append(listing([['Received',date(q.created_at)],['Company',q.company],['Contact',q.contact],['Notes',q.message||'None']]));
  const approval=card('2','Seller approval',q.approved_at?'Approved':'Awaiting review',q.approved_at?'is-paid':'');
  if(q.approved_at){
    const total=el('p',q.currency+' '+(q.total_cents/100).toFixed(2));total.className='stage-amount';
    approval.append(total,listing([['Approved',date(q.approved_at)],['Price and delivery terms',q.terms]]));
  }else approval.append(el('p','The seller will review your request and prepare a price.'));
  const payment=card('3','Payment',q.approved_at?(paymentLabels[q.payment_status]||'Awaiting payment'):'Not available yet',q.payment_status==='paid'?'is-paid':'');
  if(q.paid_at)payment.append(listing([['Recorded',date(q.paid_at)],['Demo payment reference',q.payment_reference]]));
  else if(q.status==='approved'&&q.approved_at&&q.payment_status!=='paid'){
    const button=el('button',q.payment_status==='pending'?'Resume demo checkout':q.payment_status?'Retry demo payment':'Pay now (demo)');
    button.className='button small';button.type='button';
    button.addEventListener('click',async()=>{
      button.disabled=true;say('Opening demo checkout…');
      try{const dest=await api('checkout',{quoteId:q.id});location.assign(dest.checkoutPath);}
      catch(error){say(error.message);button.disabled=false;}
    });
    payment.append(button);
  }else payment.append(el('p','Payment opens once the seller approves the quote.'));
  const shipped=q.shipping_status==='shipped';
  const shipping=card('4','Shipping',shipped?'Shipped (demo)':q.shipping_status==='ready'?'Preparing shipment (demo)':'Awaiting payment',shipped?'is-shipped':'');
  if(shipped)shipping.append(listing([['Carrier',q.carrier],['Tracking or freight reference',q.tracking_reference],['Dispatch date',q.dispatch_date],['Delivery address',q.shipping_address]]));
  else shipping.append(el('p',q.shipping_status==='ready'?'The seller will add tracking after dispatch.':'Tracking will appear here after payment and dispatch.'));
  stages.append(request,approval,payment,shipping);item.append(title,stages);return item;
}
async function loadQuotes(page=1){
  const version=++listVersion;
  const {quotes,hasNext}=await api('quotes?page='+page);
  if(version!==listVersion)return;
  list.replaceChildren(...quotes.map(order));
  if(!quotes.length)list.append(el('p',page===1?'No orders yet.':'No orders on this page.'));
  pageNumber=page;prev.hidden=page===1;next.hidden=!hasNext;
  ordersPage.textContent=hasNext||page>1?'Page '+page:'';
  show('buyer-quotes');say('');
}
function turnPage(page){loadQuotes(page).catch(error=>say(error.message));}
prev.addEventListener('click',()=>turnPage(Math.max(1,pageNumber-1)));
next.addEventListener('click',()=>turnPage(pageNumber+1));
function fillProfile(){
  repeatForm.elements.namedItem('company').value=profile?.company||'';
  repeatForm.elements.namedItem('contact').value=profile?.contact||'';
}
repeatButton.addEventListener('click',async()=>{
  const open=repeatForm.hidden;
  repeatForm.hidden=!open;repeatButton.setAttribute('aria-expanded',String(open));
  repeatButton.textContent=open?'Hide quote form':'New quote';
  if(!open||!profile)return;
  if(!requestKey){requestKey=crypto.randomUUID();fillProfile();}
  if(picker.options.length>1){picker.focus();return;}
  if(loadingProducts)return;
  loadingProducts=true;repeatSubmit.disabled=true;
  try{
    const response=await fetch('/api/products');
    if(!response.ok)throw new Error('Could not load products. Close and reopen this form to retry.');
    const {products}=await response.json();
    if(!products.length)throw new Error('There are no products available to quote.');
    for(const product of products){const option=el('option',product.name);option.value=product.id;picker.append(option);}
    repeatSubmit.disabled=false;repeatState.textContent='';
    if(!repeatForm.hidden)picker.focus();
  }catch(error){repeatState.textContent=error.message;}
  finally{loadingProducts=false;}
});
repeatForm.addEventListener('submit',async event=>{
  event.preventDefault();if(sending||repeatSubmit.disabled||!requestKey)return;
  const body=Object.fromEntries(new FormData(repeatForm));
  body.quantity=Number(body.quantity);body.consent=body.consent==='on';body.requestKey=requestKey;
  sending=true;repeatSubmit.disabled=true;
  repeatState.textContent='Submitting your quote…';
  try{
    const {reference}=await api('quotes',body);
    requestKey=crypto.randomUUID();repeatForm.reset();fillProfile();
    repeatState.textContent='Request submitted. Reference: '+reference;
    repeatState.focus();
    try{await loadQuotes();}catch{say('The quote was saved. Refresh My Orders to see it.');}
  }catch(error){repeatState.textContent=error.message;repeatState.focus();}
  finally{sending=false;repeatSubmit.disabled=false;}
});
register.addEventListener('submit',async event=>{
  event.preventDefault();
  const button=register.querySelector('button[type=submit]');
  if(button.disabled)return;
  const values=new FormData(register);
  if(values.get('password')!==values.get('confirmation')){say('The passwords do not match.');return;}
  button.disabled=true;
  try{
    await api('register',{token,password:values.get('password')});
    token=null;register.reset();location.replace('/buyer');
  }catch(error){say(error.message);button.disabled=false;}
});
signout.addEventListener('click',async()=>{
  signout.disabled=true;
  try{await api('logout',{});list.replaceChildren();repeatForm.reset();location.replace('/buyer/login');}
  catch(error){say(error.message);signout.disabled=false;}
});
try{
  const session=await api('session');
  if(token){show('register-panel');say('This invitation can be used once.');}
  else if(!session.authenticated)location.replace('/buyer/login');
  else{
    profile=session.repeatQuote;
    repeatButton.hidden=!profile;
    if(profile)$('repeat-hint').textContent='Start a new quote here using the verified contact details on your account.';
    await loadQuotes();
  }
}catch(error){say(error.message);}
