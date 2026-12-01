'use strict';
const {initializeApp,cert}=require('firebase-admin/app');
const {getFirestore,Timestamp}=require('firebase-admin/firestore');
const secret=process.env.ORDER_NOTIFY_SECRET;
if(!secret||!process.env.FIREBASE_SERVICE_ACCOUNT_JSON) throw new Error('Missing required secrets');
initializeApp({credential:cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON))});
const db=getFirestore();
async function main(){
 const state=db.collection('club_kiss_notification_state').doc('common_bridge');
 const start=await db.runTransaction(async tx=>{
  const snap=await tx.get(state);
  if(snap.exists)return snap.data().start;
  const now=Timestamp.now();tx.set(state,{start:now});return now;
 });
 const query=db.collection('club_kiss_orders').where('createdAt','>=',start).orderBy('createdAt');
 let failed=0;
 for await(const order of query.stream()){
  const d=order.data();
  if(d.commonNotifySentAt||d.deleted||d.checked||!Array.isArray(d.items)||!d.table)continue;
  try{
   const res=await fetch('https://clubkiss-line-notify.kurousagiseira.workers.dev/order/notify',{
    method:'POST',headers:{Authorization:'Bearer '+secret,'Content-Type':'application/json'},
    body:JSON.stringify({id:order.id,table:d.table,staff:d.staff,items:d.items}),signal:AbortSignal.timeout(15000)
   });
   if(!res.ok||!(await res.json()).ok)throw new Error('HTTP '+res.status);
   await order.ref.update({commonNotifySentAt:Timestamp.now()});
  }catch(e){failed++;console.error('Bridge delivery failed:',order.id,e.message)}
 }
 if(failed)process.exitCode=1;
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
