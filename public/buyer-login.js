const form=document.getElementById('buyer-login');
const state=document.getElementById('login-state');
const button=form.querySelector('button[type=submit]');
const password=form.elements.namedItem('password');
window.addEventListener('pageshow',event=>{if(event.persisted)location.reload();});
form.addEventListener('submit',async event=>{
  event.preventDefault();if(button.disabled)return;
  button.disabled=true;state.textContent='Signing in…';
  try{
    const response=await fetch('/api/buyer/login',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify(Object.fromEntries(new FormData(form)))});
    const payload=await response.json();
    if(!response.ok)throw new Error(payload.error||'Could not sign in.');
    form.reset();
    location.replace('/buyer');
  }catch(error){password.value='';state.textContent=error.message;button.disabled=false;}
});
try{
  const response=await fetch('/api/buyer/session');
  const session=await response.json();
  if(!response.ok)throw new Error(session.error||'Buyer sign-in is unavailable.');
  if(session.authenticated)location.replace('/buyer');
  else {document.getElementById('buyer-login-panel').hidden=false;state.textContent='';}
}catch(error){state.textContent=error.message;}
