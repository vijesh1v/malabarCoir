const catalogEl=document.querySelector('#products');
const catalogState=document.querySelector('#catalog-state');
const form=document.querySelector('#quote-form');
const submit=form.querySelector('button[type=submit]');
const submitLabel=submit.textContent;
const state=document.querySelector('#form-state');
const picker=form.elements.namedItem('productId');
const filters=document.querySelector('#filters');
let products=[];
const contactFields=['email','phone'].map(name=>form.elements.namedItem(name));
const codeFields=['emailCode','phoneCode'].map(name=>form.elements.namedItem(name));
const requestCodes=document.querySelector('#request-codes');
const confirmCodes=document.querySelector('#confirm-codes');
const codePanel=document.querySelector('#code-panel');
const verificationState=document.querySelector('#verification-state');
let demo=false,challengeId=null,verified=false,revision=0,busy=false,saving=false;
function sync(){
  requestCodes.disabled=!demo || busy || verified || saving;
  confirmCodes.disabled=busy || !challengeId || verified || saving;
  submit.disabled=!verified || saving || !products.length;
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
    verificationState.textContent='Read the two codes in the server terminal. They expire in five minutes.';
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
    picker.focus();
  }catch(error){if(version===revision)verificationState.textContent=error.message;}
  finally{busy=false;sync();}
});
fetch('/api/verification/status').then(async response=>{
  if(!response.ok)throw new Error();
  demo=(await response.json()).mode==='local-demo';
  resetVerification(demo?'Local demo: the codes appear in the server terminal.':'Buyer verification is not configured. Quote submission is disabled.');
}).catch(()=>resetVerification('Could not load buyer verification. Reload this page to try again.'));

function el(tag,value,className){
  const node=document.createElement(tag);
  if(value) node.textContent=value;
  if(className) node.className=className;
  return node;
}
function render(filter) {
  catalogEl.replaceChildren();
  const shown=products.filter(p=>filter===null||filter===p.category);
  catalogState.textContent=shown.length+' '+(shown.length===1?'product':'products');
  for(const p of shown){
    const card=el('article',null,'card');
    const graphic=el('div',null,'product-art '+(p.image||''));
    if(p.photoUrl){
      const img=el('img');img.src=p.photoUrl;img.alt='';img.loading='lazy';img.decoding='async';
      graphic.append(img);
    }else{
      graphic.setAttribute('aria-hidden','true');
      graphic.append(el('i'));
    }
    const body=el('div',null,'card-body');
    const link=el('a','Request quote','secondary');
    link.href='#quote';link.setAttribute('aria-label','Request a quote for '+p.name);
    link.addEventListener('click',()=>{picker.value=p.id;});
    body.append(el('span',p.badge,'tag'),el('h3',p.name),el('p',p.description),link);
    card.append(graphic,body);catalogEl.append(card);
  }
}
function renderFilters(){
  for(const [i,category] of [null,...new Set(products.map(p=>p.category))].entries()){
    const button=el('button',i===0?'All products':category);button.type='button';
    button.setAttribute('aria-pressed',String(i===0));
    button.addEventListener('click',()=>{
      for(const b of filters.children)b.setAttribute('aria-pressed',String(b===button));
      render(category);
    });
    filters.append(button);
  }
}
try{
  const r=await fetch('/api/products');
  if(!r.ok)throw new Error();
  ({products}=await r.json());
  for(const p of products){const o=el('option',p.name);o.value=p.id;picker.append(o);}
  renderFilters();render(null);
  sync();
}catch{catalogState.textContent='Could not load the catalog. Reload the page to try again.';}
form.addEventListener('submit',async event=>{
  event.preventDefault(); if(submit.disabled)return;
  const q=Object.fromEntries(new FormData(form));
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
