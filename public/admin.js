const $=id=>document.getElementById(id);
const login=$('login'), panel=$('login-panel'), workspace=$('workspace'), editor=$('product-form');
const logout=$('logout'), state=$('admin-status'), entries=$('admin-products');
const save=$('save-product'), file=editor.elements.namedItem('photo');
const cancel=$('cancel-edit'), submit=login.querySelector('button');
let csrf='', selected=null, products=[];

function say(message,error=false){
  state.textContent=message;
  state.dataset.kind=error?'error':'info';
}
function error(e,fallback){
  say(e?.message || fallback,true);
  state.focus();
}
function element(tag,text=''){
  const el=document.createElement(tag);
  el.textContent=text;
  return el;
}
async function call(path,method='GET',body) {
  const opts={method,credentials:'same-origin'};
  if(method==='POST'){
    opts.headers={'Content-Type':'application/json',...(csrf?{'X-CSRF-Token':csrf}:{})};
    opts.body=JSON.stringify(body||{});
  }
  const response=await fetch('/api/admin/'+path,opts);
  const data=await response.json();
  if(!response.ok){
    if(response.status===401 && path!=='login')signedOut('Your session ended. Sign in again.',true);
    throw new Error(data.error||'Could not complete the request.');
  }
  return data;
}
function signedOut(message,failed=false){
  csrf='';products=[];entries.replaceChildren();setEditor();
  panel.hidden=false;workspace.hidden=true;logout.hidden=true;login.reset();
  say(message,failed);
}
async function signedIn(user){
  panel.hidden=true;login.reset();workspace.hidden=false;logout.hidden=false;
  say('Signed in as '+user+'.');
  try{await refresh();}
  catch(e){error(e,'Could not load products.');}
}
function setEditor(p=null,focus=false) {
  selected=p;
  editor.reset();
  for(const key of ['name','category','badge','description'])editor.elements.namedItem(key).value=p?.[key]||'';
  editor.elements.namedItem('active').checked=p?.active??true;
  $('visibility').hidden=!p;cancel.hidden=!p;
  file.required=!p;
  $('photo-note').textContent=p?'Leave the photo field empty to keep the current image. JPG, PNG or WebP, up to 2 MB.':'Choose one JPG, PNG or WebP image, up to 2 MB.';
  save.textContent=p?'Save changes':'Add product';
  $('editor-title').textContent=p?'Edit product':'Add a product';
  if(focus)$('editor-title').focus();
}
async function refresh(){
  ({products}=await call('products'));
  entries.replaceChildren();
  $('category-options').replaceChildren();
  for(const category of [...new Set(products.map(p=>p.category))]){
    const o=element('option');o.value=category;$('category-options').append(o);
  }
  for(const p of products){
    const item=element('li'), thumbnail=element(p.photoUrl&&p.active?'img':'span');
    thumbnail.className='thumb';
    if(thumbnail.tagName==='IMG'){thumbnail.src=p.photoUrl;thumbnail.alt='';thumbnail.loading='lazy';}
    else thumbnail.setAttribute('aria-hidden','true');
    const details=element('div');
    details.className='product-details';
    details.append(element('strong',p.name),element('small',p.category+' · '+(p.active?'Visible':'Hidden')));
    const edit=element('button','Edit');
    edit.type='button';edit.className='button secondary-button';edit.setAttribute('aria-label','Edit '+p.name);
    edit.addEventListener('click',()=>setEditor(p,true));
    item.append(thumbnail,details,edit);entries.append(item);
  }
}
function imageData(blob){
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(String(reader.result).split(',')[1]);
    reader.onerror=()=>reject(new Error('Could not read the selected photo.'));
    reader.readAsDataURL(blob);
  });
}
login.addEventListener('submit',async e=>{
  e.preventDefault();if(submit.disabled)return;
  submit.disabled=true;
  const form=new FormData(login);
  try{
    const data=await call('login','POST',{username:form.get('username'),password:form.get('password')});
    csrf=data.csrf;await signedIn(data.username);
  }catch(e){login.elements.namedItem('password').value='';error(e,'Sign-in failed.');}
  finally{submit.disabled=false;}
});
editor.addEventListener('submit',async e=>{
  e.preventDefault();if(save.disabled)return;
  save.disabled=true;
  const input=new FormData(editor), product={};
  for(const key of ['name','category','badge','description'])product[key]=input.get(key);
  if(selected)product.active=editor.elements.namedItem('active').checked;
  const photo=file.files[0];
  try{
    if(photo){
      if(photo.size>2*1024*1024)throw new Error('Choose a photo up to 2 MB.');
      product.photo=await imageData(photo);
    }
    const result=await call('products'+(selected?'/'+encodeURIComponent(selected.id):''),'POST',product);
    setEditor();
    say(result.product.name+' saved. '+(result.product.active?'It is visible on the storefront.':'It is hidden from the storefront.'));
    try{await refresh();}
    catch(e){error(e,'The product was saved, but the list could not refresh.');}
    state.focus();
  }catch(e){error(e,'Could not save the product.');}
  finally{save.disabled=false;}
});
cancel.addEventListener('click',()=>setEditor(null,true));
logout.addEventListener('click',async ()=>{
  try{await call('logout','POST');signedOut('Signed out.');login.elements.namedItem('username').focus();}
  catch(e){error(e,'Could not sign out.');}
});
try{
  const session=await call('session');
  if(!session.configured)signedOut('Set up the admin account first: run npm run admin:setup in the server terminal.');
  else if(session.authenticated){csrf=session.csrf;await signedIn(session.username);}
  else signedOut('');
}catch(e){error(e,'Admin is unavailable.');}
