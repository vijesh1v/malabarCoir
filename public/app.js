const catalogEl=document.querySelector('#products');
const catalogState=document.querySelector('#catalog-state');
const form=document.querySelector('#quote-form');
const submit=form.querySelector('button[type=submit]');
const state=document.querySelector('#form-state');
const picker=form.elements.namedItem('productId');
const filters=document.querySelector('#filters');
let products=[];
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
  submit.disabled=products.length===0;
}catch{catalogState.textContent='Could not load the catalog. Reload the page to try again.';}
form.addEventListener('submit',async event=>{
  event.preventDefault(); if(submit.disabled)return;
  const q=Object.fromEntries(new FormData(form));
  q.quantity=Number(q.quantity);q.consent=q.consent==='on';
  submit.disabled=true;state.textContent='Saving your request…';
  try{
    const response=await fetch('/api/quotes',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(q)});
    const payload=await response.json();
    if(!response.ok){state.textContent=payload.error || 'Request could not be saved.';return;}
    state.textContent='Test request saved. Reference: '+payload.reference;
    form.reset();
  }catch{state.textContent='We could not confirm that your request was saved. Check your connection before trying again.';}
  finally{submit.disabled=false;state.focus();}
});
