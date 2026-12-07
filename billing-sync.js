// Staged module: not loaded by production index.html yet.
// Staged calculator; rows must be explicitly reconciled before final checkout.
function calculateInvoice({table,plan,guests,nominations,companions=0,existing,extra}){
 if(!['2','3','4','5','6','7','8','9','VIP1','VIP2','VIP3'].includes(table)||!['normal','quick'].includes(plan)||!Number.isSafeInteger(guests)||guests<1||!Number.isSafeInteger(nominations)||nominations<0||nominations>guests||!Number.isSafeInteger(companions)||companions<0||companions>guests)throw Error('会計条件が不正です');
 const sum=rows=>{if(!Array.isArray(rows))throw Error('商品情報が不正です');return rows.reduce((a,r)=>{if(!Number.isSafeInteger(r.n)||r.n<0||!Number.isSafeInteger(r.price)||r.price<0)throw Error('数量・単価を確認してください');const next=a+r.n*r.price;if(!Number.isSafeInteger(next))throw Error('金額が大きすぎます');return next},0)};
 const quick=plan==='quick',base=quick?guests*10000:guests*3000+nominations*2000,vip=table.startsWith('VIP')?20000:0,existingSubtotal=sum(existing),extraSubtotal=sum(extra);
 const companionFee=companions*5000;
 const taxable=(quick?0:base)+vip+companionFee+existingSubtotal+extraSubtotal;
 if(!Number.isSafeInteger(taxable*132))throw Error('金額が大きすぎます');
 const total=(quick?base:0)+Math.ceil(taxable*132/100000)*1000;
 if(!Number.isSafeInteger(total))throw Error('金額が大きすぎます');
 return {base,vip,companions,companionFee,existingSubtotal,extraSubtotal,taxPercent:32,roundingUnit:1000,total};
}

 // Build an immutable snapshot from explicitly reviewed rows, not today's price list.
function buildInvoiceSnapshot(record,existing,extra){
 if(!record?.visitId||record.state!=='open')throw Error('営業中の会計を確認してください');
 const copy=rows=>{if(!Array.isArray(rows)||rows.length>200)throw Error('商品明細を確認してください');return rows.map(r=>{if(typeof r.p!=='string'||!r.p.trim()||r.p.length>200)throw Error('商品名が不正です');return {p:r.p,n:r.n,price:r.price}})};
 const a=copy(existing),b=copy(extra);
 const conditions={table:record.table,plan:record.plan,guests:record.guests,nominations:record.nominations,companions:record.companions??0};
 return {version:1,visitId:record.visitId,businessDay:record.day,revision:record.revision,...conditions,existing:a,extra:b,...calculateInvoice({...conditions,existing:a,extra:b})};
}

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
 return runTransaction(db,async tx=>{const target=ref(d,t),snap=await tx.get(target),old=snap.exists()?snap.data():null;if(auth.currentUser?.uid!==uid||day()!==d)throw Error('認証または営業日が変更されました');if(!Number.isSafeInteger(revision)||revision<0||(old?.revision||0)!==revision)throw Error('別端末で更新されました。最新情報を確認してください');if(old&&old.state!=='open')throw Error('会計が終了しています');const next={plan,guests,nominations,companions,unitPrices,revision:revision+1,updatedAt:serverTimestamp()};if(old)tx.update(target,next);else tx.set(target,{...next,day:d,table:t,staff:String(staff||'').slice(0,100),visitId,orderIds:[],state:'open'});return revision+1})
 }
 // Staged admin operations: require cross-collection security rules before integration.
 async function manage({from,to,d,revision,targetRevision=0,expectedItems,expectedTargetItems={},invoice=null,expectedOrders=[]}){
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
 if(!to&&invoice===null&&(!Array.isArray(old.orderIds)||old.orderIds.length!==0))throw Error('注文がある会計は確定明細が必要です');
 if(!to&&invoice!==null){if(!Array.isArray(old.orderIds)||JSON.stringify([...old.orderIds].sort())!==JSON.stringify(expectedOrders.map(o=>o.id).sort()))throw Error('登録済み注文IDと会計明細が一致しません');if(!Array.isArray(expectedOrders)||expectedOrders.length>200)throw Error('注文一覧を確認してください');const ids=new Set();const rows=[];for(const o of expectedOrders){if(typeof o.id!=='string'||!o.id||ids.has(o.id))throw Error('注文IDが不正です');ids.add(o.id);const snap=await tx.get(doc(db,'club_kiss_orders',o.id));const actual=snap.data();if(!actual||actual.deleted||actual.requestKind||actual.visitId!==old.visitId||actual.businessDay!==d||JSON.stringify(actual.items)!==JSON.stringify(o.items)||!same(actual.unitPrices,o.unitPrices)||actual.subtotal!==o.subtotal)throw Error('ラストオーダーが変更されています');for(const item of actual.items){const m=item.match(/^(.*?)\s*[×x]\s*(\d+)$/);if(!m)throw Error('注文形式が不正です');const p=m[1].trim();rows.push({p,n:Number(m[2]),price:actual.unitPrices[p]})}}const canonical=rs=>JSON.stringify(rs.map(r=>JSON.stringify([r.p,r.n,r.price])).sort());if(canonical(rows)!==canonical(invoice.extra))throw Error('ラストオーダー明細が一致しません');}
 if(!to){const archive=doc(db,'club_kiss_billing_archive',d+'_'+old.visitId);const previous=await tx.get(archive);if(previous.exists())throw Error('終了履歴が既に存在します');if(role()!=='admin'||auth.currentUser?.uid!==uid||day()!==d)throw Error('認証または営業日が変更されました');if(invoice!==null&&(invoice.version!==1||invoice.visitId!==old.visitId||invoice.businessDay!==d||invoice.revision!==old.revision||invoice.table!==from||invoice.plan!==old.plan||invoice.guests!==old.guests||invoice.nominations!==old.nominations||invoice.companions!==(old.companions??0)||!Number.isSafeInteger(invoice.total)||invoice.total<0))throw Error('確定会計情報が変更されています');if(invoice!==null){const verified=buildInvoiceSnapshot(old,invoice.existing,invoice.extra);const quantities=Object.create(null);for(const row of verified.existing){quantities[row.p]=(quantities[row.p]||0)+row.n;if(old.unitPrices?.[row.p]!==row.price)throw Error('注文済み商品の単価が一致しません')}const nonzero=o=>Object.fromEntries(Object.entries(o).filter(([,n])=>n!==0));if(!same(nonzero(quantities),nonzero(items)))throw Error('注文済み商品の数量が一致しません');for(const k of ['base','vip','companionFee','existingSubtotal','extraSubtotal','taxPercent','roundingUnit','total'])if(invoice[k]!==verified[k])throw Error('請求額の再計算結果が一致しません');invoice=verified;}tx.set(archive,{...old,items,...(invoice===null?{}:{invoice}),closedAt:serverTimestamp()});}
 if(to){tx.set(dst,{...old,table:to,movedFrom:from,revision:targetRevision+1,state:'open',updatedAt:serverTimestamp()});tx.set(existing(to),{table:to,day:d,staff:old.staff,items,updatedAt:serverTimestamp()})}
 tx.update(src,{state:to?'moved':'closed',...(to?{movedTo:to}:{}),revision:revision+1,updatedAt:serverTimestamp()});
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
 tx.set(target,{day:d,table:t,staff:String(staff||'').slice(0,100),plan:'normal',guests:1,nominations:1,companions:0,unitPrices:{},visitId,orderIds:[],revision:revision+1,state:'open',updatedAt:serverTimestamp()});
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
 // Atomic order creation: checkout and order creation contend on the same billing record.
 async function submitVisitOrder(id,order,context){
 if(role()!=='staff'||!navigator.onLine||typeof id!=='string'||!id||id.includes('/'))throw Error('注文送信条件を確認してください');
 validateDraftVisit(order,context);
 const uid=auth.currentUser.uid,d=context.day,t=String(order.table),target=ref(d,t),orderRef=doc(db,'club_kiss_orders',id);
 return runTransaction(db,async tx=>{
 const [snap,prior]=await Promise.all([tx.get(target),tx.get(orderRef)]),old=snap.data();
 if(prior.exists()){
 const saved=prior.data();
 const samePrices=JSON.stringify(Object.entries(saved.unitPrices||{}).sort())===JSON.stringify(Object.entries(order.unitPrices||{}).sort());
 if(auth.currentUser?.uid===uid&&saved.creatorUid===uid&&saved.visitId===order.visitId&&saved.businessDay===order.businessDay&&saved.table===order.table&&saved.staff===order.staff&&JSON.stringify(saved.items)===JSON.stringify(order.items)&&saved.subtotal===order.subtotal&&samePrices&&!saved.deleted)return {alreadyRegistered:true};
 throw Error('この注文IDは登録済みです。管理者に確認してください');
 }
 // Production rules must also enforce staff create only and scoped get.
 if(role()!=='staff'||auth.currentUser?.uid!==uid||day()!==d||old?.state!=='open'||old.visitId!==order.visitId||old.revision!==context.record.revision)throw Error('会計が更新されています。再確認してください');
 if(!Array.isArray(old.orderIds)||old.orderIds.length>=200||old.orderIds.includes(id))throw Error('注文ID一覧を確認してください');
 tx.set(orderRef,{...order,creatorUid:uid,createdAt:serverTimestamp(),checked:false});
 tx.update(target,{orderIds:[...old.orderIds,id],revision:old.revision+1,updatedAt:serverTimestamp()});
 });
 }
 async function reviseVisitOrder(id,context,expected,items,remove=false){
 if(role()!=='admin'||!navigator.onLine||!context?.ready||context.day!==day()||context.record?.state!=='open'||typeof id!=='string'||!id||id.includes('/'))throw Error('管理者認証と営業中会計を確認してください');
 const uid=auth.currentUser.uid,d=context.day,target=ref(d,context.record.table),orderRef=doc(db,'club_kiss_orders',id);
 return runTransaction(db,async tx=>{
 const [a,b]=await Promise.all([tx.get(target),tx.get(orderRef)]),old=a.data(),order=b.data();
 if(role()!=='admin'||auth.currentUser?.uid!==uid||day()!==d||old?.state!=='open'||old.visitId!==context.record.visitId||old.revision!==context.record.revision||!order||order.deleted||order.requestKind||order.visitId!==old.visitId||order.businessDay!==d||JSON.stringify(order.items)!==JSON.stringify(expected))throw Error('注文または会計が変更されています');
 let subtotal=0;
 if(!remove){if(!Array.isArray(items)||!items.length)throw Error('商品明細を確認してください');for(const item of items){const m=typeof item==='string'&&item.match(/^(.*?)\s*[×x]\s*(\d+)$/);const n=m&&Number(m[2]),price=m&&order.unitPrices?.[m[1].trim()];if(!m||!Number.isSafeInteger(n)||n<1||!Number.isSafeInteger(price)||price<0)throw Error('商品数量・単価を確認してください');subtotal+=n*price;if(!Number.isSafeInteger(subtotal))throw Error('金額が大きすぎます')}}
 if(!Array.isArray(old.orderIds)||!old.orderIds.includes(id))throw Error('注文ID一覧を確認してください');
 tx.update(orderRef,remove?{deleted:true,billingTable:context.record.table}:{items,subtotal,served:{},editedAt:serverTimestamp(),billingTable:context.record.table});
 tx.update(target,{orderIds:remove?old.orderIds.filter(x=>x!==id):old.orderIds,revision:old.revision+1,updatedAt:serverTimestamp()});
 });
 }
 async function linkLegacyOrder(id,context,expected){
 if(role()!=='admin'||!navigator.onLine||!context?.ready||context.day!==day()||context.record?.state!=='open'||typeof id!=='string'||!id||id.includes('/'))throw Error('管理者認証と営業中会計を確認してください');
 const uid=auth.currentUser.uid,d=context.day,target=ref(d,context.record.table),orderRef=doc(db,'club_kiss_orders',id);
 return runTransaction(db,async tx=>{
 const [a,b]=await Promise.all([tx.get(target),tx.get(orderRef)]),old=a.data(),order=b.data();
 const ms=order?.createdAt?.toMillis?.()||Date.parse(order?.date);
 if(role()!=='admin'||auth.currentUser?.uid!==uid||day()!==d||old?.state!=='open'||old.visitId!==context.record.visitId||old.revision!==context.record.revision||!order||order.visitId||order.deleted||order.requestKind||!Number.isFinite(ms)||new Date(ms-9*3600000).toISOString().slice(0,10)!==d||order.table!==old.table||JSON.stringify(order.items)!==JSON.stringify(expected))throw Error('旧注文または会計の照合に失敗しました');
 let subtotal=0;
 for(const item of order.items||[]){const m=typeof item==='string'&&item.match(/^(.*?)\s*[×x]\s*(\d+)$/);const n=m&&Number(m[2]),price=m&&order.unitPrices?.[m[1].trim()];if(!m||!Number.isSafeInteger(n)||n<1||!Number.isSafeInteger(price)||price<0)throw Error('旧注文の単価を確認してください');subtotal+=n*price;}
 if(!order.items?.length||!Number.isSafeInteger(subtotal)||subtotal!==order.subtotal)throw Error('旧注文の金額が一致しません');
 if(!Array.isArray(old.orderIds)||old.orderIds.length>=200||old.orderIds.includes(id))throw Error('注文ID一覧を確認してください');
 tx.update(orderRef,{visitId:old.visitId,businessDay:d,legacyLinkedAt:serverTimestamp()});
 tx.update(target,{orderIds:[...old.orderIds,id],revision:old.revision+1,updatedAt:serverTimestamp()});
 });
 }
 function ordersForVisit(orders,record){
 if(!record?.visitId)return [];
 return orders.filter(o=>!o.deleted&&!o.requestKind&&o.businessDay===record.day&&o.visitId===record.visitId);
 }
 return {watch,save,day,manage,reopen,attachOrder,ordersForVisit,validateDraftVisit,submitVisitOrder,reviseVisitOrder,linkLegacyOrder};
}
