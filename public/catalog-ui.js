export function node(tag,text,cls){
  const el=document.createElement(tag);
  if(text)el.textContent=text;
  if(cls)el.className=cls;
  return el;
}
export async function fetchCatalog(){
  const response=await fetch('/api/products');
  if(!response.ok)throw new Error('Could not load the catalog.');
  return await response.json();
}
export const productImage=p=>p.photoUrl||p.sampleUrl;
function image(src,alt){
  const img=node('img');img.src=src;img.alt=alt;img.loading='lazy';img.decoding='async';return img;
}
function count(n){return n+' '+(n===1?'product':'products');}
export function categoryArt(category,products){
  const graphic=node('div',null,'category-art');
  if(category.coverUrl){
    graphic.append(image(category.coverUrl,''));
    return graphic;
  }
  const withImages=products.filter(p=>p.category===category.name&&productImage(p));
  const first=[...new Map(withImages.map(p=>[p.image||p.id,p])).values()];
  const shown=[...first,...withImages.filter(p=>!first.includes(p))].slice(0,3);
  if(shown.length){
    graphic.setAttribute('data-count',String(shown.length));
    for(const p of shown)graphic.append(image(productImage(p),''));
  }
  if(shown.some(p=>!p.photoUrl))graphic.append(node('span','Includes sample illustrations','image-label'));
  return graphic;
}
export function productArt(p,alt=''){
  const graphic=node('div',null,'catalog-product-art');
  const src=productImage(p);
  if(src)graphic.append(image(src,alt));
  if(p.sampleUrl&&!p.photoUrl)graphic.append(node('span','Sample illustration','image-label'));
  return graphic;
}
function productLabel(p){return p.name+(p.sku?' · '+p.sku:'');}
function option(value,label){const o=node('option',label);o.value=value;return o;}

export function mountQuotePicker(form,{products,categories}){
  const category=form.querySelector('[data-quote-category]');
  const picker=form.elements.namedItem('productId');
  const gallery=form.querySelector('[data-quote-products]');
  const preview=form.querySelector('[data-quote-preview]');
  const chooser=form.querySelector('[data-quote-chooser]');
  let selectedId='';
  const byId=new Map(products.map(p=>[p.id,p]));
  const buttons=new Map();
  category.replaceChildren(option('','Choose a category'),...categories.map(c=>option(c.name,c.name)));
  category.disabled=!categories.length;
  function selectProduct(id,focus=false){
    const p=byId.get(id);
    if(p&&category.value!==p.category){category.value=p.category;build();}
    else if(p&&picker.options.length===1)build();
    selectedId=p&&p.category===category.value?p.id:'';
    picker.value=selectedId;
    gallery.hidden=Boolean(selectedId)||!category.value;
    preview.replaceChildren();
    preview.hidden=!selectedId;
    for(const [key,button] of buttons)button.setAttribute('aria-pressed',String(key===selectedId));
    if(!selectedId)return;
    const text=node('div',null,'selection-copy');
    text.append(node('small','Selected for this quote'),node('strong',productLabel(p)),node('span',p.description));
    const change=node('button','Browse products again','button small catalog-back');
    change.type='button';
    change.addEventListener('click',()=>{
      gallery.hidden=false;buttons.get(selectedId)?.focus();
    });
    text.append(change);preview.append(productArt(p),text);
    if(focus)picker.focus({preventScroll:true});
  }
  function build(){
    selectedId='';
    const choices=products.filter(p=>p.category===category.value);
    picker.replaceChildren(option('',choices.length?'Choose a product':'Choose a category first'),
      ...choices.map(p=>option(p.id,productLabel(p))));
    picker.disabled=!choices.length;
    chooser.hidden=!choices.length;
    buttons.clear();gallery.replaceChildren();
    for(const p of choices){
      const button=node('button',null,'quote-product-card');
      button.type='button';button.setAttribute('aria-pressed','false');
      const caption=node('span',p.name,'quote-product-name');
      button.append(productArt(p),caption);
      if(p.sku)button.append(node('small',p.sku,'sku'));
      button.addEventListener('click',()=>selectProduct(p.id,true));
      gallery.append(button);buttons.set(p.id,button);
    }
    gallery.hidden=!choices.length;
    preview.replaceChildren();preview.hidden=true;
  }
  category.addEventListener('change',build);
  picker.addEventListener('change',()=>selectProduct(picker.value));
  form.addEventListener('reset',()=>queueMicrotask(build));
  build();
  return {select:id=>selectProduct(id),focus:()=>category.focus()};
}
