// Staged module: not loaded by production index.html yet.
export function createBillingSync({db,auth,doc,onSnapshot,runTransaction,serverTimestamp}){
 const tables=['2','3','4','5','6','7','8','9','VIP1','VIP2','VIP3'];
 const day=()=>new Date(Date.now()-9*3600000).toISOString().slice(0,10);
 const role=()=>({ 'kurousagiseira@gmail.com':'admin','kurousagiseira+staff@gmail.com':'staff' })[auth.currentUser?.email];
 function ref(d,t){if(!tables.includes(t)||!/^\d{4}-\d{2}-\d{2}$/.test(d))throw Error('卓・営業日が不正です');return doc(db,'club_kiss_billing',d+'_'+t)}
 function watch(t,receive,fail){if(!role())throw Error('認証が必要です');const d=day(),uid=auth.currentUser.uid;return onSnapshot(ref(d,t),{includeMetadataChanges:true},snap=>{if(auth.currentUser?.uid!==uid||day()!==d)return;if(snap.metadata.fromCache||snap.metadata.hasPendingWrites){receive({ready:false});return}receive({ready:true,day:d,record:snap.exists()?snap.data():null})},fail)}
 async function save(t,d,revision,fields){
 if(!role()||!navigator.onLine||d!==day())throw Error('認証・通信・営業日を確認してください');
 const uid=auth.currentUser.uid,visitId=crypto.randomUUID();
 const {plan,guests,nominations,companions=0,unitPrices,staff}=fields;
 if(!['normal','quick'].includes(plan)||!Number.isInteger(guests)||guests<1||guests>100||!Number.isInteger(nominations)||nominations<0||nominations>guests||!Number.isInteger(companions)||companions<0||companions>guests||!unitPrices||typeof unitPrices!=='object'||Array.isArray(unitPrices)||Object.keys(unitPrices).length>200||Object.values(unitPrices).some(v=>!Number.isSafeInteger(v)||v<0))throw Error('会計入力が不正です');
 return runTransaction(db,async tx=>{const target=ref(d,t),snap=await tx.get(target),old=snap.exists()?snap.data():null;if(auth.currentUser?.uid!==uid||day()!==d)throw Error('認証または営業日が変更されました');if(!Number.isSafeInteger(revision)||revision<0||(old?.revision||0)!==revision)throw Error('別端末で更新されました。最新情報を確認してください');if(old&&old.state!=='open')throw Error('会計が終了しています');const next={plan,guests,nominations,companions,unitPrices,revision:revision+1,updatedAt:serverTimestamp()};if(old)tx.update(target,next);else tx.set(target,{...next,day:d,table:t,staff:String(staff||'').slice(0,100),visitId,state:'open'});return revision+1})
 }
 // Staged admin operations: require cross-collection security rules before integration.
 async function manage({from,to,d,revision,targetRevision=0,expectedItems,expectedTargetItems={},invoice=null}){
 if(role()!=='admin'||!navigator.onLine||d!==day())throw Error('管理者認証・通信・営業日を確認してください');
 if(to===from)throw Error('同じ卓には移動できません');
 const uid=auth.currentUser.uid,src=ref(d,from),dst=to?ref(d,to):null;
 const existing=t=>doc(db,'club_kiss_existing',d+'_'+t);
 const same=(a,b)=>JSON.stringify(Object.entries(a||{}).sort())===JSON.stringify(Object.entries(b||{}).sort());
 return runTransaction(db,async tx=>{
 const [a,b,x,y]=await Promise.all([tx.get(src),dst?tx.get(dst):Promise.resolve(null),tx.get(existing(from)),to?tx.get(existing(to)):Promise.resolve(null)]);
 if(role()!=='admin'||auth.currentUser?.uid!==uid||day()!==d)throw Error('認証または営業日が変更されました');
 const old=a.data(),target=b?.data(),items=x.data()?.items||{},targetItems=y?.data()?.items||{};
 if(!old||old.state!=='open'||old.revision!==revision||!same(items,expectedItems))throw Error('移動元・会計情報が更新されています');
 if(to&&((target?.revision||0)!==targetRevision||target?.state==='open'||!same(targetItems,expectedTargetItems)||Object.values(targetItems).some(n=>Number(n)!==0)))throw Error('移動先に会計または注文があります');
 if(!to){const archive=doc(db,'club_kiss_billing_archive',d+'_'+old.visitId);const previous=await tx.get(archive);if(previous.exists())throw Error('終了履歴が既に存在します');if(role()!=='admin'||auth.currentUser?.uid!==uid||day()!==d)throw Error('認証または営業日が変更されました');if(invoice!==null&&(invoice.version!==1||invoice.visitId!==old.visitId||invoice.businessDay!==d||invoice.revision!==old.revision||invoice.table!==from||invoice.plan!==old.plan||invoice.guests!==old.guests||invoice.nominations!==old.nominations||invoice.companions!==(old.companions??0)||!Number.isSafeInteger(invoice.total)||invoice.total<0))throw Error('確定会計情報が変更されています');tx.set(archive,{...old,items,...(invoice===null?{}:{invoice}),closedAt:serverTimestamp()});}
 if(to){tx.set(dst,{...old,table:to,revision:targetRevision+1,state:'open',updatedAt:serverTimestamp()});tx.set(existing(to),{table:to,day:d,staff:old.staff,items,updatedAt:serverTimestamp()})}
 tx.update(src,{state:to?'moved':'closed',revision:revision+1,updatedAt:serverTimestamp()});
 tx.set(existing(from),{table:from,day:d,staff:old.staff,items:{},updatedAt:serverTimestamp()});
 });
 }
 async function reopen(t,d,revision,staff){
 if(role()!=='admin'||!navigator.onLine||d!==day())throw Error('管理者認証・通信・営業日を確認してください');
 const uid=auth.currentUser.uid,visitId=crypto.randomUUID();
 return runTransaction(db,async tx=>{
 const target=ref(d,t),existing=doc(db,'club_kiss_existing',d+'_'+t);
 const [a,b]=await Promise.all([tx.get(target),tx.get(existing)]);
 const old=a.data();
 if(role()!=='admin'||auth.currentUser?.uid!==uid||day()!==d)throw Error('認証または営業日が変更されました');
 if(!old||!['closed','moved'].includes(old.state)||old.revision!==revision)throw Error('最新の終了済み会計を確認してください');
 if(Object.values(b.data()?.items||{}).some(n=>Number(n)!==0))throw Error('注文済み商品が残っています');
 tx.set(target,{day:d,table:t,staff:String(staff||'').slice(0,100),plan:'normal',guests:1,nominations:1,companions:0,unitPrices:{},visitId,revision:revision+1,state:'open',updatedAt:serverTimestamp()});
 return revision+1;
 });
 }
 // Attach only a server-confirmed visit to a new order; caller must enforce this in rules.
 function attachOrder(order,context){
 if(role()!=='staff'||!context?.ready||context.day!==day()||context.record?.state!=='open'||context.record.table!==String(order.table)||!context.record.visitId)throw Error('最新の営業中会計を確認してください');
 return {...order,businessDay:context.day,visitId:context.record.visitId};
 }
 // Reject a queued order if the visit changed since the draft was captured.
 function validateDraftVisit(draft,context){
 if(!context?.ready||context.day!==day()||context.record?.state!=='open'||draft?.visitId!==context.record.visitId||draft?.businessDay!==context.day||String(draft?.table)!==context.record.table)throw Error('会計が変更されました。未送信注文を管理者に確認してください');
 return true;
 }
 function ordersForVisit(orders,record){
 if(!record?.visitId)return [];
 return orders.filter(o=>!o.deleted&&!o.requestKind&&o.businessDay===record.day&&o.visitId===record.visitId);
 }
 return {watch,save,day,manage,reopen,attachOrder,ordersForVisit,validateDraftVisit};
}
