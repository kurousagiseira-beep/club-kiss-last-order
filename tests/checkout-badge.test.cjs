const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const helper=fs.readFileSync(path.join(root,'checkout-badge.js'),'utf8');
const cacheStore=new Map(),badges=[],notifications=[];
function worker(app,hasApi=true){
 const events={};
 const scope='https://example.test/club/'+(app==='second'?'second-demo/':'');
 const navigator=hasApi?{setAppBadge:async n=>badges.push([app,n]),clearAppBadge:async()=>badges.push([app,0])}:{};
 const sandbox={console,Response,URL,navigator,caches:{open:async name=>({match:async key=>cacheStore.has(name+key)?new Response(cacheStore.get(name+key)):undefined,put:async(key,res)=>cacheStore.set(name+key,await res.text())})}};
 sandbox.self=sandbox;
 sandbox.registration={scope,showNotification:async(title,options)=>notifications.push({app,title,options})};
 sandbox.addEventListener=(type,fn)=>events[type]=fn;
 sandbox.skipWaiting=async()=>{};
 sandbox.importScripts=()=>vm.runInContext(helper,context);
 const context=vm.createContext(sandbox);
 vm.runInContext(fs.readFileSync(path.join(root,app==='first'?'sw.js':'second-demo/service-worker.js'),'utf8'),context);
 async function event(type,props){let promise;events[type]({...props,waitUntil:p=>promise=p});await promise;}
 return {
  push:(data)=>event('push',{data:{json:()=>app==='first'?{data}:data}}),
  sync:(n,at,target=app)=>event('message',{data:{type:'KISS_CHECKOUT_BADGE',app:target,pendingCount:n,pendingCountAt:at},ports:[]}),
 };
}
(async()=>{
 for(const app of ['first','second']){
  let w=worker(app);
  const before=badges.length;
  await w.push({title:'checkout',pendingCount:'2',pendingCountAt:'100'});
  await w.sync(1,200);
  await w.sync(0,300);
  await w.push({title:'late old notification',pendingCount:2,pendingCountAt:100});
  await w.push({title:'legacy notification without count'});
  await w.push({title:'malformed count',pendingCount:'-1',pendingCountAt:400});
  await w.sync(999,450,app==='first'?'second':'first');
  w=worker(app); // persists last timestamp across worker restart
  await w.push({title:'late after restart',pendingCount:3,pendingCountAt:250});
  await w.push({title:'new request',pendingCount:1,pendingCountAt:500});
  await w.sync(0,600);
  assert.deepEqual(badges.slice(before),[[app,2],[app,1],[app,0],[app,1],[app,0]]);
  assert.equal(notifications.filter(n=>n.app===app).length,6);
  await worker(app,false).push({title:'no badge API',pendingCount:1,pendingCountAt:700});
  assert.equal(notifications.filter(n=>n.app===app).length,7);
  console.log('PASS '+app+': 2 → 1 → 0 → 1 → 0, delayed push and restart, missing/invalid count, scope, unsupported API');
 }
 // Page fallback: only installed apps update, invalid inputs do not clear.
 const pageCalls=[];
 const window={matchMedia:()=>({matches:true})};
 const page={window,console,URL,navigator:{setAppBadge:async n=>pageCalls.push(n),clearAppBadge:async()=>pageCalls.push(0)},location:{href:'https://example.test/club/'}};
 vm.runInNewContext(helper,page);
 await page.KissCheckoutBadge.sync('first',2,1);
 await page.KissCheckoutBadge.sync('first',0,2);
 await page.KissCheckoutBadge.sync('first',undefined,3);
 window.matchMedia=()=>({matches:false});
 await page.KissCheckoutBadge.sync('first',3,4);
 assert.deepEqual(pageCalls,[2,0]);
 console.log('PASS foreground: installed PWA fallback, no badge update on invalid count or web tab');
})().catch(e=>{console.error(e);process.exitCode=1});
