'use strict';
// FCM fallback sender: same pending rule as FIRST's foreground and cron worker.
async function checkoutBadgeSnapshot(db){
 return db.runTransaction(async tx=>{
  const orders=await tx.get(db.collection('club_kiss_orders').where('requestKind','==','checkout')
   .select('requestKind','checked','deleted','legacyVoidId','receiptVersion','receiptId'));
  const pending=orders.docs.map(d=>d.data())
   .filter(o=>o.requestKind==='checkout'&&!o.checked&&!o.deleted&&!o.legacyVoidId);
  const ids=[...new Set(pending.filter(o=>o.receiptVersion===2&&typeof o.receiptId==='string'&&o.receiptId&&!o.receiptId.includes('/')).map(o=>o.receiptId))];
  const receipts=ids.length?await tx.getAll(...ids.map(id=>db.collection('club_kiss_receipts').doc(id)),{fieldMask:['state']}):[];
  if(receipts.length!==ids.length||new Set(receipts.map(s=>s.id)).size!==ids.length||receipts.some(s=>!ids.includes(s.id)))throw Error('Incomplete receipt snapshot');
  const closed=new Set(receipts.filter(s=>s.data()?.state==='closed').map(s=>s.id));
  const at=Math.floor(orders.readTime?.toMillis?.());
  if(!Number.isSafeInteger(at)||at<=0)throw Error('Missing query read time');
  return {pendingCount:String(pending.filter(o=>o.receiptVersion!==2||!closed.has(o.receiptId)).length),pendingCountAt:String(at)};
 },{readOnly:true});
}
module.exports={checkoutBadgeSnapshot};
