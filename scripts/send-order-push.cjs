const admin = require('firebase-admin');

async function main() {
  const secret = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!secret) throw new Error('GitHub secret FIREBASE_SERVICE_ACCOUNT_JSON is not configured');
  let credentials;
  try { credentials = JSON.parse(secret); }
  catch { throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON must contain the complete Firebase service account JSON'); }
  admin.initializeApp({ credential: admin.credential.cert(credentials) });
  const db = admin.firestore();
  // Assistance requests use a separate delivery marker so they do not affect orders.
  const help = await db.collection('club_kiss_help_requests').where('active','==',true).get();
  if (!help.empty) {
    const devices = (await db.collection('club_kiss_admin_push_tokens').get()).docs.filter(d=>typeof d.data().token==='string'&&d.data().token);
    for (const request of help.docs) {
      const x=request.data();
      const stamp=x.createdAt?.toMillis?.();
      if (!stamp || x.pushDeliveredMs===stamp || !devices.length) continue;
      const result=await admin.messaging().sendEachForMulticast({
        tokens:devices.map(d=>d.data().token),
        data:{title:'CLUB KISS｜🔥 盛り上げ応援要請',body:String(x.table||'不明')+'｜担当：'+String(x.staff||'不明')+'　応援をお願いします。',url:'https://kurousagiseira-beep.github.io/club-kiss-last-order/'},
        webpush:{headers:{Urgency:'high'}}
      });
      console.log('Assistance push:',result.successCount,'success,',result.failureCount,'failed');
      if(result.successCount) await db.runTransaction(async tx=>{
        const latest=await tx.get(request.ref);
        if(latest.data()?.createdAt?.toMillis?.()===stamp) tx.update(request.ref,{pushDeliveredMs:stamp});
      });
    }
  }
  // Order delivery is handled exclusively by functions/free-notify.js.
  console.log('Assistance-only workflow; order push disabled here.');
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
