const $=id=>document.getElementById(id);
const login=$('login'), panel=$('login-panel'), workspace=$('workspace'), editor=$('product-form');
const logout=$('logout'), state=$('admin-status'), entries=$('admin-products');
const save=$('save-product'), file=editor.elements.namedItem('photo');
const cancel=$('cancel-edit'), submit=login.querySelector('button');
const searchProducts=$('search-products'), categoryEntries=$('admin-categories'), inventoryBack=$('inventory-back');
const inventoryTitle=$('inventory-title'), inventoryHint=$('inventory-hint'), inventoryCount=$('product-count');
const productCategory=editor.elements.namedItem('category');
const productMode=$('product-mode'), categoryMode=$('category-mode'), inventoryEdit=$('inventory-edit-category');
const coverForm=$('category-cover-form'),coverSelect=coverForm.elements.namedItem('category');
const coverInput=coverForm.elements.namedItem('photo'),coverSave=coverForm.querySelector('[type=submit]');
const coverReset=$('reset-cover'),coverState=$('cover-state'),coverName=coverForm.elements.namedItem('name'), useCategory=$('use-category');
let csrf='', selected=null, products=[],categories=[],savingCover=false;
let activeCategory=null,categoryButtons=new Map();
let quotePage=1, quoteListVersion=0, detailVersion=0;
const quotes=$('admin-quotes'), quoteList=$('quote-list'), quoteDetail=$('quote-detail');
const quoteStatus=$('quote-list-state'), previous=$('previous-quotes'), next=$('next-quotes');
const catalogView=$('catalog-view'), quotesView=$('quotes-view'), shippingFilter=$('quote-shipping-filter');
function clearQuoteDetail(){
  detailVersion++;
  quoteDetail.hidden=true;
  $('quote-detail-title').textContent='Quote details';
  $('quote-fields').replaceChildren();
  $('quote-approval').replaceChildren();
  $('quote-shipping').replaceChildren();
}
function clearQuoteList(){
  quoteListVersion++;
  quoteStatus.textContent='';
  quoteList.replaceChildren();
  previous.hidden=true;next.hidden=true;
  clearQuoteDetail();
}
function showSection(showQuotes){
  $('admin-catalog').hidden=showQuotes;
  quotes.hidden=!showQuotes;
  catalogView.classList.toggle('secondary-button',showQuotes);
  quotesView.classList.toggle('secondary-button',!showQuotes);
  catalogView.setAttribute('aria-pressed',String(!showQuotes));
  quotesView.setAttribute('aria-pressed',String(showQuotes));
  if(!showQuotes)clearQuoteList();
}
function displayTime(raw){
  const date=new Date(raw);
  return raw && !Number.isNaN(date.getTime()) ? date.toLocaleString() : 'Not available';
}
const paymentLabel=q=>({
  paid:'Paid (demo)',pending:'Checkout started (demo)',failed:'Payment failed (demo)',cancelled:'Checkout cancelled (demo)'
}[q.payment_status]??(q.status==='approved'?'Awaiting demo payment':'Not payable yet'));
const verificationLabel=q=>q.repeat_verified_from?'Returning buyer · verified demo account':q.verification_mode==='local-demo'?'Local demo only (no email or SMS sent)':'Not verified';
async function readQuote(id,shippingMessage){
  clearQuoteDetail();
  const version=detailVersion;
  quoteStatus.textContent='Loading quote details…';
  try{
    const {quote:q,approval,canShip}=await call('quotes/'+encodeURIComponent(id));
    if(version!==detailVersion || quotes.hidden || workspace.hidden)return;
    quoteStatus.textContent='';
    $('quote-detail-title').textContent='Quote '+q.id;
    const fields=$('quote-fields');
    for(const [label,value] of [
      ['Received',displayTime(q.created_at)],['Status',q.status],['Payment status',paymentLabel(q)],['Shipping status',shippingLabel(q)],
      ...(q.paid_at?[['Demo paid at',displayTime(q.paid_at)],['Demo payment reference',q.payment_reference]]:[]),
      ['Company',q.company],['Contact',q.contact],
      ['Email',q.email],['Phone',q.phone ?? 'Not collected'],['Verification',verificationLabel(q)],
      ...(q.verified_at ? [[q.repeat_verified_from?'Original demo verification':'Demo check completed',displayTime(q.verified_at)]] : []),
      ['Product',q.product_name],['Quantity',q.quantity+' '+q.unit],['Destination',q.destination],['Notes',q.message || 'None']
    ])fields.append(element('dt',label),element('dd',value));
    if(approval)renderApproval(q,approval.price);
    if(canShip)renderShipping(q,shippingMessage);
    quoteDetail.hidden=false;
    $('quote-detail-title').focus();
  }catch(e){if(version===detailVersion && !workspace.hidden)quoteStatus.textContent=e.message;}
}
function approvalPreview(result){
  const preview=element('section');
  preview.className='approval-preview';
  preview.append(element('h4','Notification previews · nothing was sent'),element('p','Email to: '+result.emailTo),
    element('p','Subject: '+result.emailSubject),element('p',result.emailBody));
  const link=element('a',result.buyerPath.includes('#invite=')?'Open buyer invitation':'Open buyer sign-in');
  link.href=new URL(result.buyerPath,location.origin);
  link.target='_blank';link.rel='noopener noreferrer';link.className='secondary';
  preview.append(link,element('p','SMS to '+result.phoneTo+': '+result.smsBody));
  return preview;
}
function renderApproval(q,price,preview){
  const panel=$('quote-approval');
  panel.replaceChildren();
  panel.append(element('h4','Approve quote · local demo'));
  const status=element('p');
  status.setAttribute('role','status');
  async function run(data,button){
    button.disabled=true;
    const version=detailVersion;
    status.textContent='Preparing notification previews…';
    try{
      const result=await call('quotes/'+encodeURIComponent(q.id)+'/approve','POST',data);
      if(version!==detailVersion||workspace.hidden)return;
      // Refresh the list badge and detail from persisted values without leaving the quote.
      const {quote,approval}=await call('quotes/'+encodeURIComponent(q.id));
      if(version!==detailVersion||workspace.hidden)return;
      const fields=$('quote-fields');
      fields.querySelectorAll('dt').forEach(term=>{
        if(term.textContent==='Status')term.nextElementSibling.textContent=quote.status;
        if(term.textContent==='Payment status')term.nextElementSibling.textContent=paymentLabel(quote);
      });
      const row=[...quoteList.querySelectorAll('button')].find(node=>node.getAttribute('aria-label')==='View quote '+q.id)?.parentElement;
      if(row){
        const [state,payment]=row.querySelectorAll('small');
        state.textContent=displayTime(q.created_at)+' · '+q.quantity+' '+q.unit+' · '+quote.status;
        payment.textContent=paymentLabel(quote);
      }
      renderApproval(quote,approval.price,result);
      panel.querySelector('.approval-preview a').focus();
    }catch(error){if(version===detailVersion&&!workspace.hidden)status.textContent=error.message;}
    finally{button.disabled=false;}
  }
  if(price){
    panel.append(element('p','Approved total: '+price.currency+' '+(price.total_cents/100).toFixed(2)));
    const terms=element('p',price.terms);terms.className='approval-terms';panel.append(terms);
    const button=element('button','Prepare fresh previews');button.type='button';button.className='button small secondary-button';
    button.addEventListener('click',()=>run({action:'new-preview'},button));
    panel.append(button,element('p','Preparing a fresh invitation invalidates the previous unused link.'));
  }else if(q.status==='new'){
    const form=element('form');
    const total=element('input');
    total.name='total';total.inputMode='decimal';total.required=true;total.maxLength=10;total.placeholder='1250.00';total.pattern='[0-9]{1,7}([.][0-9]{1,2})?';
    const currency=element('select');currency.name='currency';currency.setAttribute('aria-label','Currency');
    for(const unit of ['USD','INR']){const option=element('option',unit);option.value=unit;currency.append(option);}
    const terms=element('textarea');terms.name='terms';terms.required=true;terms.maxLength=800;terms.rows=3;terms.placeholder='State what the total includes and whether freight, taxes or duties are excluded.';
    const label=(text,input)=>{const node=element('label',text);node.append(input);return node;};
    const row=element('div');row.className='grid';row.append(label('Approved total',total),label('Currency',currency));
    const button=element('button','Approve & prepare previews');button.type='submit';button.className='button';
    form.append(row,label('Price and delivery terms',terms),button);
    form.addEventListener('submit',event=>{
      event.preventDefault();if(button.disabled)return;
      run(Object.fromEntries(new FormData(form)),button);
    });
    panel.append(element('p','Approve only when the total and terms are final. No payment or real notification will be sent.'),form);
  }
  panel.append(status);
  if(preview)panel.append(approvalPreview(preview));
}
const shippingLabel=q=>({ready:'Ready to ship (demo)',shipped:'Shipped (demo)'}[q.shipping_status]||'Awaiting payment');
function renderShipping(q,message=''){
  const panel=$('quote-shipping'), dispatched=q.shipping_status==='shipped';
  panel.append(element('h4',dispatched?'Shipment and tracking':'Record shipment'));
  panel.append(element('p','Confirm the buyer’s full delivery address before saving. This records a shipment only; it does not book a carrier or send a message.'));
  const form=element('form'), status=element('p',message);
  status.id='shipping-result';status.setAttribute('role','status');
  const field=(label,name,fieldType,max,placeholder)=>{
    const input=element(fieldType==='textarea'?'textarea':'input');
    input.name=name;input.required=true;
    if(fieldType==='textarea')input.rows=3;
    else input.type=fieldType;
    if(max)input.maxLength=max;
    if(placeholder)input.placeholder=placeholder;
    input.value=q[name]??'';
    const wrapper=element('label',label);wrapper.append(input);form.append(wrapper);
    return input;
  };
  field('Full delivery address','shipping_address','textarea',600,'Recipient, street, city, state, ZIP and country');
  field('Carrier','carrier','text',90,'e.g. Sample Freight');
  field('Tracking or freight reference','tracking_reference','text',120,'e.g. DEMO-12345');
  const dispatch=field('Dispatch date','dispatch_date','date');
  const current=new Date();
  const localDay=value=>[value.getFullYear(),String(value.getMonth()+1).padStart(2,'0'),String(value.getDate()).padStart(2,'0')].join('-');
  dispatch.max=localDay(current);
  if(q.paid_at)dispatch.min=localDay(new Date(q.paid_at));
  if(!dispatch.value)dispatch.value=dispatch.max;
  const confirmed=element('label');confirmed.className='check';
  const check=element('input');check.type='checkbox';check.required=true;
  confirmed.append(check,element('span','I confirmed this delivery address with the buyer.'));
  const button=element('button',dispatched?'Update tracking details':'Mark as shipped');
  button.className='button';button.type='submit';
  form.append(confirmed,button);
  panel.append(form,status);
  form.addEventListener('submit',async event=>{
    event.preventDefault();if(button.disabled)return;
    button.disabled=true;
    const version=detailVersion;
    const input=Object.fromEntries(new FormData(form));input.address_confirmed=check.checked;
    status.textContent='Saving shipment…';
    try{
      await call('quotes/'+encodeURIComponent(q.id)+'/ship','POST',input);
      if(version!==detailVersion||workspace.hidden)return;
      if(await browseQuotes(1))await readQuote(q.id,'Shipment saved. Tracking is visible in My Orders.');
    }catch(error){if(version===detailVersion&&!workspace.hidden)status.textContent=error.message;}
    finally{button.disabled=false;}
  });
}
async function browseQuotes(page){
  clearQuoteList();
  const version=quoteListVersion;
  quoteStatus.textContent='Loading quotes…';
  try{
    const result=await call('quotes?page='+page+'&shipping='+shippingFilter.value);
    if(version!==quoteListVersion || quotes.hidden || workspace.hidden)return;
    quotePage=result.page;
    previous.hidden=quotePage<2;
    next.hidden=!result.hasNext;
    quoteStatus.textContent=result.quotes.length?'Page '+quotePage+' · '+result.quotes.length+' shown':quotePage===1?'No quotes match this view.':'No quotes on this page.';
    for(const q of result.quotes){
      const li=element('li'), info=element('div');
      info.append(element('strong',q.company+' · '+q.product_name),
        element('small',displayTime(q.created_at)+' · '+q.quantity+' '+q.unit+' · '+q.status),
        element('small',paymentLabel(q)),element('small',shippingLabel(q)),element('small',q.id+' · '+verificationLabel(q)));
      const open=element('button','View quote');
      open.type='button';open.className='button small secondary-button';
      open.setAttribute('aria-label','View quote '+q.id);
      open.addEventListener('click',()=>readQuote(q.id));
      li.append(info,open);quoteList.append(li);
    }
    return true;
  }catch(e){if(version===quoteListVersion && !workspace.hidden)quoteStatus.textContent=e.message;}
}
catalogView.addEventListener('click',()=>showSection(false));
quotesView.addEventListener('click',()=>{
  showSection(true);$('quotes-title').focus();browseQuotes(1);
});
shippingFilter.addEventListener('change',()=>browseQuotes(1));
previous.addEventListener('click',()=>browseQuotes(Math.max(1,quotePage-1)));
next.addEventListener('click',()=>browseQuotes(quotePage+1));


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
  csrf='';products=[];categories=[];activeCategory=null;searchProducts.value='';renderProducts();fillCategorySelects();coverForm.reset();updateCoverState();setEditor();shippingFilter.value='all';showSection(false);
  showEditor('product');
  panel.hidden=false;workspace.hidden=true;logout.hidden=true;login.reset();
  say(message,failed);
}
async function signedIn(user){
  panel.hidden=true;login.reset();workspace.hidden=false;logout.hidden=false;
  say('Signed in as '+user+'.');
  try{await refresh();}
  catch(e){error(e,'Could not load products.');}
}
function showEditor(mode,focus=false){
  const isProduct=mode==='product';
  $('product-panel').hidden=!isProduct;
  $('category-panel').hidden=isProduct;
  productMode.setAttribute('aria-pressed',String(isProduct));
  categoryMode.setAttribute('aria-pressed',String(!isProduct));
  productMode.classList.toggle('secondary-button',!isProduct);
  categoryMode.classList.toggle('secondary-button',isProduct);
  if(focus)$(isProduct?'editor-title':'category-editor-title').focus();
}
function showImage(id,src,caption){
  const figure=$(id),img=figure.querySelector('img');
  if(src)img.src=src;
  else img.removeAttribute('src');
  figure.querySelector('figcaption').textContent=caption;
  figure.hidden=!src;
}
function setEditor(p=null,focus=false,category=activeCategory){
  selected=p;
  editor.reset();
  for(const key of ['name','sku','badge','description'])editor.elements.namedItem(key).value=p?.[key]||'';
  productCategory.value=p?.category??category??'';
  editor.elements.namedItem('active').checked=p?.active??true;
  $('visibility').hidden=!p;cancel.hidden=!p;
  file.required=!p;
  showImage('product-image-preview',p?.previewUrl,p?.photoUrl?'Current product photo':'Starter illustration');
  $('photo-note').textContent=p?'Leave this blank to keep the current image. JPG, PNG or WebP, up to 2 MB.':'Choose one JPG, PNG or WebP photo, up to 2 MB.';
  save.textContent=p?'Save changes':'Add product';
  $('editor-title').textContent=p?'Edit product':'Add a product';
  if(focus)showEditor('product',true);
}
function fillCategorySelects(product=productCategory.value,cover=coverSelect.value){
  for(const [select,placeholder,value] of [[productCategory,'Choose a category',product],[coverSelect,'Create a new category',cover]]){
    const empty=element('option',placeholder);empty.value='';
    select.replaceChildren(empty,...categories.map(category=>{
      const option=element('option',category.name);option.value=category.name;return option;
    }));
    select.value=categories.some(c=>c.name===value)?value:'';
  }
}
async function refresh(product=productCategory.value,cover=coverSelect.value){
  ({products,categories}=await call('products'));
  fillCategorySelects(product,cover);
  updateCoverState();
  if(activeCategory&&!categories.some(c=>c.name===activeCategory))activeCategory=null;
  renderProducts();
}
function showInventoryCategory(name){
  const previous=activeCategory;
  activeCategory=name;
  searchProducts.value='';
  renderProducts();
  if(name!==null){
    if(!selected&&!productCategory.value)productCategory.value=name;
    inventoryTitle.focus();
  }
  else (categoryButtons.get(previous)||inventoryTitle).focus();
}
function renderProducts(){
  entries.replaceChildren();categoryEntries.replaceChildren();categoryButtons.clear();
  const filter=searchProducts.value.trim().toLowerCase(), browsing=activeCategory===null&&!filter;
  searchProducts.disabled=!products.length;
  searchProducts.placeholder=activeCategory===null?'Search all products by SKU or name':'Search within this category';
  inventoryTitle.textContent=activeCategory??(filter?'Search results':'Product categories');
  inventoryHint.textContent=browsing?'Choose a category to browse and edit its products.':'Select Edit to update a product or change its visibility.';
  inventoryBack.hidden=browsing;
  inventoryEdit.hidden=activeCategory===null;
  entries.hidden=browsing;
  categoryEntries.hidden=!browsing;
  if(browsing){
    inventoryCount.textContent=categories.length?categories.length+' '+(categories.length===1?'category':'categories'):'No categories yet. Create one to start adding products.';
    for(const category of categories){
      const item=element('li'), button=element('button');
      button.type='button';button.className='inventory-category';
      const info=element('span');
      info.append(element('strong',category.name),element('small',category.count+' '+(category.count===1?'product':'products')));
      const arrow=element('span','›');
      arrow.setAttribute('aria-hidden','true');
      button.append(info,arrow);
      button.addEventListener('click',()=>showInventoryCategory(category.name));
      categoryButtons.set(category.name,button);
      item.append(button);categoryEntries.append(item);
    }
    return;
  }
  const scoped=products.filter(p=>activeCategory===null||p.category===activeCategory);
  const shown=scoped.filter(p=>!filter||[p.name,p.sku,p.category].some(value=>value?.toLowerCase().includes(filter)));
  inventoryCount.textContent=shown.length?(filter?shown.length+' of '+scoped.length+' products':shown.length+' '+(shown.length===1?'product':'products')):(filter?'No matching products.':'No products in this category yet.');
  for(const p of shown){
    const thumb=p.previewUrl;
    const item=element('li'), thumbnail=element(thumb?'img':'span');
    thumbnail.className='thumb';
    if(thumbnail.tagName==='IMG'){thumbnail.src=thumb;thumbnail.alt='';thumbnail.loading='lazy';}
    else thumbnail.setAttribute('aria-hidden','true');
    const details=element('div');
    details.className='product-details';
    details.append(element('strong',p.name),element('small',[p.category,p.sku,p.active?'Visible':'Hidden',p.sampleUrl&&!p.photoUrl?'Sample illustration':null].filter(Boolean).join(' · ')));
    const edit=element('button','Edit');
    edit.type='button';edit.className='button secondary-button';edit.setAttribute('aria-label','Edit '+p.name);
    edit.addEventListener('click',()=>setEditor(p,true));
    item.append(thumbnail,details,edit);entries.append(item);
  }
}
searchProducts.addEventListener('input',renderProducts);
inventoryBack.addEventListener('click',()=>showInventoryCategory(null));
function imageData(blob){
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(String(reader.result).split(',')[1]);
    reader.onerror=()=>reject(new Error('Could not read the selected photo.'));
    reader.readAsDataURL(blob);
  });
}
function updateCoverState(){
  const current=categories.find(c=>c.name===coverSelect.value);
  showImage('category-image-preview',current?.previewUrl,'Current category cover');
  coverReset.hidden=!current?.previewUrl;
  useCategory.hidden=!current;
  for(const input of [coverSelect,coverName,coverInput,coverSave,coverReset,useCategory])input.disabled=savingCover;
  coverSave.textContent=current?'Save category':'Create category';
  coverState.textContent=current?(current.previewUrl?'Replace the current cover or switch back to the automatic collage.':'The storefront will use an automatic product collage.'):'A new category stays off the storefront until it has a visible product.';
}
function editCategory(name,focus=false){
  coverSelect.value=name??'';
  coverName.value=coverSelect.value;
  coverInput.value='';
  updateCoverState();
  showEditor('category');
  if(focus)coverName.focus();
}
async function saveCategory(remove=false){
  if(savingCover||save.disabled)return;
  const original=coverSelect.value||null;
  if(remove&&!original)return;
  if(!remove&&!coverName.reportValidity())return;
  const name=remove?original:coverName.value.trim();
  const chosen=coverInput.files[0];
  const prevProduct=productCategory.value;
  savingCover=true;updateCoverState();
  try{
    const body={original,name};
    if(remove)body.photo=null;
    else if(chosen){
      if(chosen.size>2*1024*1024)throw new Error('Choose a cover image up to 2 MB.');
      body.photo=await imageData(chosen);
    }
    const {category}=await call('categories','POST',body);
    if(original&&activeCategory===original)activeCategory=category.name;
    // Keep the current editor usable if the save succeeds but the refresh fails.
    categories=[...categories.filter(c=>c.name!==original),category];
    if(original&&original!==category.name)products=products.map(p=>p.category===original?{...p,category:category.name}:p);
    fillCategorySelects(original&&prevProduct===original?category.name:prevProduct,category.name);
    coverName.value=category.name;coverInput.value='';
    renderProducts();
    say(remove?'Automatic collage restored.':original?'Category saved: '+category.name+'.':'Category created: '+category.name+'.');
    try{await refresh();}
    catch(e){error(e,'The category was saved, but the catalog could not refresh.');}
    state.focus();
  }catch(e){error(e,'Could not save the category.');}
  finally{savingCover=false;updateCoverState();}
}
productMode.addEventListener('click',()=>showEditor('product',true));
categoryMode.addEventListener('click',()=>showEditor('category',true));
$('new-category').addEventListener('click',()=>editCategory(null,true));
inventoryEdit.addEventListener('click',()=>editCategory(activeCategory,true));
coverSelect.addEventListener('change',()=>editCategory(coverSelect.value));
coverForm.addEventListener('submit',e=>{e.preventDefault();saveCategory();});
coverReset.addEventListener('click',()=>saveCategory(true));
useCategory.addEventListener('click',()=>{
  productCategory.value=coverSelect.value;
  showEditor('product');
  productCategory.focus();
});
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
  e.preventDefault();if(save.disabled||savingCover)return;
  save.disabled=true;
  const input=new FormData(editor), product={};
  for(const key of ['name','sku','category','badge','description'])product[key]=input.get(key);
  if(selected)product.active=editor.elements.namedItem('active').checked;
  const photo=file.files[0];
  try{
    if(photo){
      if(photo.size>2*1024*1024)throw new Error('Choose a photo up to 2 MB.');
      product.photo=await imageData(photo);
    }
    const result=await call('products'+(selected?'/'+encodeURIComponent(selected.id):''),'POST',product);
    setEditor(null,false,result.product.category);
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
