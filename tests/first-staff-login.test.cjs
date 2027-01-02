const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {test}=require('node:test');
const path=require('node:path');
const html=fs.readFileSync(process.argv[2]||path.join(__dirname,'../private-staff-v3/staff.html'),'utf8');
const source=html.match(/<script type="module">([\s\S]*?)<\/script>/)[1].replace(/^import .*;$/gm,'');
const flush=async()=>{await new Promise(resolve=>setImmediate(resolve))};
const snap=(data,fromCache=false,hasPendingWrites=false)=>({exists:()=>data!==null,data:()=>data,metadata:{fromCache,hasPendingWrites}});
function environment(){
 const elements=new Map(),events=new Map(),watches=new Map(),timers=new Map();
 let timerId=0,authCallback,signOutCount=0,signInCount=0,persistence,apiCount=0;
 let getProfile=async()=>snap({active:true,name:'テストスタッフ'}),getConfig=async()=>snap({enabled:true,endpoint:'https://test.workers.dev'}),getIdentity=async()=>({name:'テストスタッフ',admin:false});
 let logout=async()=>emit(null);
 const element=(id='')=>{
  if(elements.has(id))return elements.get(id);
  const node={id,hidden:new RegExp('<[^>]+id="'+id+'"[^>]*\\bhidden\\b[^>]*>').test(html),value:'',textContent:'',checked:false,disabled:false,open:false,focus(){},append(){},prepend(){},replaceChildren(){},addEventListener(){},showModal(){this.open=true},close(){this.open=false}};
  if(id)elements.set(id,node);return node;
 };
 const auth={currentUser:null};
 const emit=u=>{auth.currentUser=u;authCallback(u)};
 const user=(email='stafffixture@example.test',displayName='KISS_PASSWORD_SET_V1')=>({uid:email,email,displayName,reload:async()=>{},getIdToken:async()=>email});
 const add=(name,f)=>{if(!events.has(name))events.set(name,[]);events.get(name).push(f)};
 const context=vm.createContext({console,initializeApp:()=>({}),initializeAuth:(_,options)=>{persistence=options.persistence;return auth},browserLocalPersistence:'local',indexedDBLocalPersistence:'indexeddb',getFirestore:()=>({}),doc:(_,...parts)=>parts.join('/'),collection:(_,p)=>p,getDocFromServer:p=>p.startsWith('club_kiss_staff_accounts')?getProfile():getConfig(),onSnapshot:(p,opts,cb,error)=>{watches.set(p,{cb,error,opts});return ()=>watches.delete(p)},onAuthStateChanged:(_,cb)=>{authCallback=cb},signOut:async()=>{signOutCount++;await logout()},signInWithEmailAndPassword:async(_,email)=>{signInCount++;emit(user(email))},document:{hidden:false,visibilityState:'visible',getElementById:element,createElement:()=>element(),addEventListener:add},window:{addEventListener:add},navigator:{onLine:true},setTimeout:f=>{const id=++timerId;timers.set(id,f);return id},clearTimeout:id=>timers.delete(id),setInterval:()=>1,clearInterval(){},fetch:async()=>{apiCount++;const value=await getIdentity();return {ok:true,json:async()=>value}},TypeError,Error});
 vm.runInContext(source,context);
 return {auth,emit,user,element,events,watches,timers,context,counts:()=>({signOutCount,signInCount,apiCount}),persistence,profile:f=>{getProfile=f},config:f=>{getConfig=f},identity:f=>{getIdentity=f},logout:f=>{logout=f},fire:name=>{for(const fn of events.get(name)||[])fn()}};
}
test('startup waits for Firebase persistence and restores existing individual staff without password',async()=>{
 const e=environment();assert.equal(e.element('login').hidden,true);assert.deepEqual(Array.from(e.persistence),['local','indexeddb']);
 e.emit(e.user());await flush();assert.equal(e.element('app').hidden,false);assert.equal(e.element('login').hidden,true);assert.equal(e.element('identity').textContent,'注文者：テストスタッフ');assert.equal(e.counts().signInCount,0);assert.equal(e.counts().signOutCount,0);
});
test('no saved user shows ordinary login; legacy shared user remains for portal',async()=>{
 const e=environment();e.emit(null);assert.equal(e.element('login').hidden,false);assert.equal(e.element('app').hidden,true);e.emit(e.user('kurousagiseira+staff@gmail.com'));assert.equal(e.element('login').hidden,false);assert.equal(e.element('app').hidden,true);assert.equal(e.counts().signOutCount,0);
});
test('cached or pending profile/config snapshots never log out valid user',async()=>{
 const e=environment();e.emit(e.user());await flush();const prof=e.watches.get('club_kiss_staff_accounts/stafffixture@example.test'),cfg=e.watches.get('club_kiss_config/receipt_private_v3');
 assert.equal(prof.opts.includeMetadataChanges,true);assert.equal(cfg.opts.includeMetadataChanges,true);
 prof.cb(snap(null,true));cfg.cb(snap({enabled:false},true));prof.cb(snap(null,false,true));cfg.cb(snap({enabled:false},false,true));await flush();assert.equal(e.counts().signOutCount,0);assert.equal(e.element('app').hidden,false);
});
test('confirmed disabled profile and config each revoke session',async()=>{
 for(const type of ['profile','config']){
  const e=environment();e.emit(e.user());await flush();e.watches.get(type==='profile'?'club_kiss_staff_accounts/stafffixture@example.test':'club_kiss_config/receipt_private_v3').cb(type==='profile'?snap({active:false}):snap({enabled:false}));await flush();assert.equal(e.counts().signOutCount,1);assert.equal(e.element('app').hidden,true);assert.equal(e.element('login').hidden,false);
 }
});
test('temporary network failure retains session and reconnects after online event',async()=>{
 const e=environment();e.profile(async()=>{throw Object.assign(new Error('offline'),{code:'unavailable'})});e.emit(e.user());await flush();assert.equal(e.element('login').hidden,true);assert.equal(e.element('app').hidden,true);assert.equal(e.element('retrySession').hidden,false);assert.equal(e.counts().signOutCount,0);assert.equal(e.timers.size,1);
 e.profile(async()=>snap({active:true,name:'テストスタッフ'}));e.fire('online');await flush();assert.equal(e.element('app').hidden,false);assert.equal(e.element('retrySession').hidden,true);assert.equal(e.counts().signInCount,0);assert.equal(e.timers.size,0);
});
test('worker connection failure keeps saved auth and supports retry',async()=>{
 const e=environment();e.identity(async()=>{throw new TypeError('Network error')});e.emit(e.user());await flush();assert.equal(e.element('login').hidden,true);assert.equal(e.counts().signOutCount,0);assert.equal(e.element('retrySession').hidden,false);e.identity(async()=>({name:'テストスタッフ',admin:false}));e.element('retrySession').onclick();await flush();assert.equal(e.element('app').hidden,false);
});
test('initial password setup never enters receipt screen automatically',async()=>{
 const e=environment();e.emit(e.user(undefined,'KISS_INITIAL_CODE_V1'));await flush();assert.equal(e.element('app').hidden,true);assert.equal(e.element('passwordDialog').open,true);assert.equal(e.counts().apiCount,0);
});
test('server-confirmed invalid initial account never reaches receipts',async()=>{
 const e=environment();e.profile(async()=>snap(null));e.emit(e.user());await flush();assert.equal(e.element('app').hidden,true);assert.equal(e.counts().signOutCount,1);assert.equal(e.counts().apiCount,0);
});
test('late session response cannot re-open receipts after logout',async()=>{
 const e=environment();let release;let finishLogout;e.identity(()=>new Promise(r=>release=r));e.logout(()=>new Promise(r=>finishLogout=r));e.emit(e.user());await flush();assert.equal(e.counts().apiCount,1);const signingOut=e.element('logout').onclick();release({name:'テストスタッフ',admin:false});await flush();assert.equal(e.element('app').hidden,true);e.emit(null);finishLogout();await signingOut;await flush();assert.equal(e.element('login').hidden,false);
});
test('different account while restoring ignores old worker response',async()=>{
 const e=environment();let release;e.identity(()=>new Promise(r=>release=r));e.emit(e.user());await flush();e.emit(null);release({name:'テストスタッフ',admin:false});await flush();assert.equal(e.element('app').hidden,true);assert.equal(e.element('login').hidden,false);
});
test('manual logout clears restored auth and does not automatically return',async()=>{
 const e=environment();e.emit(e.user());await flush();await e.element('logout').onclick();e.fire('online');e.fire('pageshow');await flush();assert.equal(e.counts().signOutCount,1);assert.equal(e.auth.currentUser,null);assert.equal(e.element('login').hidden,false);assert.equal(e.element('app').hidden,true);
});

test('manual login saves via the initialized persistent Auth instance',async()=>{
 const e=environment();e.emit(null);e.element('email').value='stafffixture@example.test';e.element('password').value='mock-not-a-real-password';await e.element('signIn').onclick();await flush();assert.equal(e.counts().signInCount,1);assert.equal(e.element('app').hidden,false);assert.equal(e.element('password').value,'');
});
test('admin access still requires validated config and worker identity',async()=>{
 const e=environment();e.identity(async()=>({name:'内勤',admin:true}));e.emit(e.user('kurousagiseira@gmail.com'));await flush();assert.equal(e.element('app').hidden,false);assert.equal(e.element('passwordOpen').hidden,true);assert.equal(e.counts().apiCount,1);
});

function customReady(e,priv=true,version=1){
 vm.runInContext(`state={private:${priv},customMenuVersion:${version},receipt:{id:'fixture'},menu:[]};draft=Object.create(null);clearCustom();renderMenu()`,e.context);
}
test('old Worker does not expose unsupported arbitrary menu',()=>{
 const e=environment();customReady(e,true,0);assert.equal(e.element('customBox').hidden,true);
});
test('helper cannot access arbitrary amount with legacy owner-only Worker',()=>{
 const e=environment();customReady(e,false,1);assert.equal(e.element('customBox').hidden,true);e.element('toggleCustom').onclick();assert.equal(e.element('customFields').hidden,true);
});
test('owner can use amount and quantity; invalid input prevents submission',()=>{
 const e=environment();customReady(e,true,1);assert.equal(e.element('customBox').hidden,false);e.element('toggleCustom').onclick();assert.equal(e.element('customFields').hidden,false);assert.equal(e.element('submit').disabled,true);
 e.element('customPrice').value='1500';e.element('customQty').value='2';e.element('customLabel').value='特別ドリンク';e.element('customPrice').oninput();assert.equal(e.element('submit').disabled,false);assert.equal(e.element('customTotal').textContent,'税抜小計 3,000円');assert.equal(vm.runInContext('customInput().customPrice',e.context),1500);
 e.element('customPrice').value='-1';e.element('customPrice').oninput();assert.equal(e.element('submit').disabled,true);
 e.element('customPrice').value='2000';e.element('customLabel').value='a × b';e.element('customLabel').oninput();assert.equal(e.element('submit').disabled,true);
 e.element('removeCustom').onclick();assert.equal(e.element('customFields').hidden,true);assert.equal(e.element('submit').disabled,true);
});
test('custom menu reset preserves ordinary selection',()=>{const e=environment();customReady(e,true,1);vm.runInContext("draft['緑茶']=1;renderMenu()",e.context);e.element('toggleCustom').onclick();assert.equal(e.element('submit').disabled,true);e.element('removeCustom').onclick();assert.equal(e.element('submit').disabled,false);assert.equal(e.element('draft').textContent,'緑茶 × 1')});

test('helper can use the all-staff custom menu without ordinary price visibility',()=>{
 const e=environment();customReady(e,false,2);
 assert.equal(e.element('customBox').hidden,false);
 e.element('toggleCustom').onclick();assert.equal(e.element('customFields').hidden,false);
 e.element('customPrice').value='1500';e.element('customQty').value='2';e.element('customLabel').value='特別ドリンク';e.element('customPrice').oninput();
 assert.equal(e.element('submit').disabled,false);assert.equal(e.element('customTotal').textContent,'税抜小計 3,000円');
 assert.equal(vm.runInContext('customInput().customPrice',e.context),1500);
 assert.equal(vm.runInContext('state.private',e.context),false);
 e.element('customPrice').value='0';e.element('customPrice').oninput();assert.equal(e.element('submit').disabled,true);
});
