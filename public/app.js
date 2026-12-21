import { node,fetchCatalog,categoryArt,productArt,mountQuotePicker } from './catalog-ui.js';
const catalogEl=document.querySelector('#products');
const catalogState=document.querySelector('#catalog-state');
const form=document.querySelector('#quote-form');
const submit=form.querySelector('button[type=submit]');
const submitLabel=submit.textContent;
const state=document.querySelector('#form-state');
const nav=document.querySelector('#catalog-nav');
const heading=document.querySelector('#category-heading');
const back=document.querySelector('#all-categories');
let data=null,quotePicker=null,previousCategory=null;
const contactFields=['email','phone'].map(name=>form.elements.namedItem(name));
const codeFields=['emailCode','phoneCode'].map(name=>form.elements.namedItem(name));
const requestCodes=document.querySelector('#request-codes');
const confirmCodes=document.querySelector('#confirm-codes');
const codePanel=document.querySelector('#code-panel');
const verificationState=document.querySelector('#verification-state');
let demo=false,hostedDemoCodes=null,challengeId=null,verified=false,revision=0,busy=false,saving=false;
function sync(){
  requestCodes.disabled=!demo || busy || verified || saving;
  confirmCodes.disabled=busy || !challengeId || verified || saving;
  submit.disabled=!verified || saving || !data?.products.length;
  if (saving) submit.setAttribute('aria-busy','true');
  else submit.removeAttribute('aria-busy');
  const label=saving?'Saving…':submitLabel;
  if(submit.textContent!==label)submit.textContent=label;
}
function resetVerification(message) {
  revision++;
  challengeId=null;verified=false;
  codePanel.hidden=true;
  requestCodes.textContent='Generate demo codes';
  for(const input of codeFields) input.value='';
  verificationState.textContent=message;
  sync();
}
for(const input of contactFields)input.addEventListener('input',()=>{
  if (demo) resetVerification('Generate new codes for these contact details.');
});
async function jsonApi(path,body) {
  const response=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const result=await response.json();
  if(!response.ok) throw Object.assign(new Error(result.error||'The request could not be completed.'),{code:result.code});
  return result;
}
requestCodes.addEventListener('click',async ()=>{
  if(requestCodes.disabled || !contactFields.every(input=>input.reportValidity()))return;
  busy=true;sync();
  const version=revision;
  const [email,phone]=contactFields.map(input=>input.value);
  verificationState.textContent='Generating test codes…';
  try{
    const result=await jsonApi('/api/verification/start',{email,phone});
    if (version!==revision) return;
    challengeId=result.challengeId;codePanel.hidden=false;
    requestCodes.textContent='Generate new demo codes';
    for(const input of codeFields) input.value='';
    verificationState.textContent=hostedDemoCodes
      ? 'Use test email code '+hostedDemoCodes.emailCode+' and test phone code '+hostedDemoCodes.phoneCode+'. No message was sent. This challenge expires in five minutes.'
      : 'Read the two codes in the server terminal. They expire in five minutes.';
    codeFields[0].focus();
  }catch(error){if(version===revision)verificationState.textContent=error.message;}
  finally{busy=false;sync();}
});
confirmCodes.addEventListener('click',async ()=>{
  if(confirmCodes.disabled)return;
  const [emailCode,phoneCode]=codeFields.map(input=>input.value.trim());
  if(!/^\d{6}$/.test(emailCode)||!/^\d{6}$/.test(phoneCode)){
    verificationState.textContent='Enter both six-digit codes.';return;
  }
  busy=true;sync();
  const version=revision;
  try{
    await jsonApi('/api/verification/confirm',{challengeId,emailCode,phoneCode});
    if (version!==revision) return;
    verified=true;codePanel.hidden=true;
    for(const input of codeFields)input.value='';
    verificationState.textContent='Both demo codes verified. You can now submit a test quote.';
    (form.querySelector('[name=productId]').value?form.elements.namedItem('quantity').focus():quotePicker?.focus());
  }catch(error){if(version===revision)verificationState.textContent=error.message;}
  finally{busy=false;sync();}
});
fetch('/api/verification/status').then(async response=>{
  if(!response.ok)throw new Error();
  const settings=await response.json();
  hostedDemoCodes=settings.mode==='hosted-demo' ? settings.demoCodes : null;
  demo=settings.mode==='local-demo' || Boolean(hostedDemoCodes);
  resetVerification(hostedDemoCodes?'Private demo: use fictional contacts. Fixed test codes appear here.':
    demo?'Local demo: the codes appear in the server terminal.':'Buyer verification is not configured. Quote submission is disabled.');
}).catch(()=>resetVerification('Could not load buyer verification. Reload this page to try again.'));

function showCategories(focus=false){
  nav.hidden=true;
  catalogEl.replaceChildren();
  catalogState.textContent=data.categories.length?data.categories.length+' categories · Select a category to browse products.':'No products are available right now.';
  for(const category of data.categories){
    const card=node('article',null,'card category-card');
    const button=node('button',null,'category-button');
    const body=node('span',null,'category-copy');
    body.append(node('span',category.name,'category-title'),node('span',category.count+' items · View products','category-count'));
    button.append(categoryArt(category,data.products),body);
    button.addEventListener('click',()=>showCategory(category));
    card.append(button);catalogEl.append(card);
    if(focus&&previousCategory===category.name)button.focus();
  }
}
function showCategory(category){
  previousCategory=category.name;
  nav.hidden=false;heading.textContent=category.name;
  const products=data.products.filter(p=>p.category===category.name);
  catalogState.textContent=products.length+' products · Ask for current availability and supplier specifications.';
  catalogEl.replaceChildren();
  for(const p of products){
    const card=node('article',null,'card');
    const body=node('div',null,'card-body');
    if(p.sku)body.append(node('span',p.sku,'tag sku'));
    else body.append(node('span',p.badge,'tag'));
    const link=node('a','Request quote','secondary');
    link.href='#quote';link.setAttribute('aria-label','Request a quote for '+p.name);
    link.addEventListener('click',()=>quotePicker.select(p.id));
    body.append(node('h3',p.name),node('p',p.description),link);
    card.append(productArt(p),body);catalogEl.append(card);
  }
  heading.focus();
}
back.addEventListener('click',()=>showCategories(true));
try{
  data=await fetchCatalog();
  quotePicker=mountQuotePicker(form,data);
  showCategories();
  sync();
}catch{catalogState.textContent='Could not load the catalog. Reload the page to try again.';}
form.addEventListener('submit',async event=>{
  event.preventDefault(); if(submit.disabled)return;
  const q=Object.fromEntries(new FormData(form));
  if(!q.productId){state.textContent='Choose a product before submitting.';quotePicker?.focus();return;}
  delete q.emailCode; delete q.phoneCode;
  q.quantity=Number(q.quantity);q.consent=q.consent==='on';q.challengeId=challengeId;
  saving=true;
  for(const input of contactFields)input.readOnly=true;
  sync();state.textContent='Saving your request…';
  try{
    const payload=await jsonApi('/api/quotes',q);
    state.textContent='Test request saved. Reference: '+payload.reference;
    form.reset();
    resetVerification('Generate new demo codes for your next quote.');
  }catch(error){
    if(error.code==='verification_required')resetVerification('Verification expired or no longer matches. Generate new codes.');
    state.textContent=error instanceof TypeError?'We could not confirm that your request was saved. Check your connection before trying again.':error.message;
  }finally{
    saving=false;
    for(const input of contactFields)input.readOnly=false;
    sync();state.focus();
  }
});
