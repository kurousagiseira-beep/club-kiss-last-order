/* FIRST/SECOND absolute checkout badge, v2026.12.29.3. No notifications or order writes. */
(function (g) {
 'use strict';
 const version='2026.12.29.3';
 function count(v){
  if(typeof v==='string'&&/^\d+$/.test(v))v=Number(v);
  return Number.isSafeInteger(v)&&v>=0?v:null;
 }
 async function apply(n){
  try{
   if(n===0){if(typeof navigator.clearAppBadge==='function')await navigator.clearAppBadge();}
   else if(typeof navigator.setAppBadge==='function')await navigator.setAppBadge(n);
  }catch(e){console.warn('Checkout badge unavailable',e?.name||'error');}
 }
 // The worker serializes updates and remembers the latest count snapshot across restarts.
 // A delayed push must not revive a count already superseded by an in-app sync.
 function worker(app){
  let queue=Promise.resolve(),latest=0;
  const key=new URL('__checkout_badge_state__',self.registration.scope).href;
  async function update(data){
   const n=count(data?.pendingCount);if(n===null)return;
   const at=count(data.pendingCountAt)||0;
   let cache;
   try{
    cache=await caches.open('kiss-checkout-badge-'+app);
    const old=await cache.match(key);
    if(old)latest=Math.max(latest,Number(await old.text())||0);
   }catch(_){}
   if(at&&at<latest)return;
   if(!at&&latest)return; // Old payloads cannot overwrite an authoritative timestamp.
   await apply(n);
   if(at){latest=Math.max(latest,at);try{await cache?.put(key,new Response(String(latest)));}catch(_){}}
  }
  function enqueue(data){const task=queue.then(()=>update(data));queue=task.catch(()=>{});return task.catch(()=>{});}
  self.addEventListener('message',event=>{
   if(event.data?.type==='KISS_CHECKOUT_BADGE'&&event.data.app===app){
    event.waitUntil(enqueue(event.data).then(()=>event.ports?.[0]?.postMessage({ok:true})));
   }
  });
  return enqueue;
 }
 // The foreground count comes from authenticated, server-confirmed reads only.
 // Direct Badging API also covers the first load before the new worker controls the page.
 async function sync(app,n,at=Date.now()){
  n=count(n);if(n===null)return;
  if(typeof window!=='undefined'&&!navigator.standalone&&!window.matchMedia('(display-mode: standalone)').matches)return;
  try{
   const reg=await navigator.serviceWorker?.getRegistration();
   const scope=new URL('./',location.href).href;
   if(reg?.scope===scope&&reg.active&&typeof MessageChannel==='function'){
    const applied=await new Promise(resolve=>{
     const channel=new MessageChannel();
     const timer=setTimeout(()=>{channel.port1.close();resolve(false)},1500);
     channel.port1.onmessage=()=>{clearTimeout(timer);channel.port1.close();resolve(true)};
     try{reg.active.postMessage({type:'KISS_CHECKOUT_BADGE',app,pendingCount:n,pendingCountAt:at},[channel.port2]);}
     catch(_){clearTimeout(timer);channel.port1.close();resolve(false);}
    });
    if(applied)return;
   }
  }catch(_){}
  await apply(n);
 }
 g.KissCheckoutBadge={version,count,sync,worker};
})(globalThis);
