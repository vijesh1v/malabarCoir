const $=id=>document.getElementById(id);
const register=$('buyer-register'), login=$('buyer-login'), list=$('buyer-quote-list');
const state=$('buyer-status'), signout=$('buyer-signout');
let token=new URLSearchParams(location.hash.slice(1)).get('invite');
if(location.hash)history.replaceState(null,'',location.pathname);
const say=value=>state.textContent=value;
function el(tag,text){
  const node=document.createElement(tag);node.textContent=text??'';return node;
}
function show(panel){
  for(const id of ['register-panel','buyer-login-panel','buyer-quotes'])$(id).hidden=id!==panel;
  signout.hidden=panel!=='buyer-quotes';
  if(panel!=='buyer-quotes')list.replaceChildren();
}
async function api(route,body){
  const opts=body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{};
  const r=await fetch('/api/buyer/'+route,opts);
  const data=await r.json();
  if(!r.ok)throw Object.assign(new Error(data.error||'Could not complete your request.'),{status:r.status});
  return data;
}
async function loadQuotes(){
  const {quotes}=await api('quotes');
  list.replaceChildren();
  for(const q of quotes){
    const item=el('article');item.className='quote-detail';
    item.append(el('h3',q.id),el('p',q.product_name+' · '+q.quantity+' '+q.unit+' · '+q.destination));
    item.append(el('strong','Approved total: '+q.currency+' '+(q.total_cents/100).toFixed(2)));
    const terms=el('p',q.terms);terms.className='approval-terms';item.append(terms);list.append(item);
  }
  if(!quotes.length)list.append(el('p','No approved quotes yet.'));
  show('buyer-quotes');say('');
}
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
