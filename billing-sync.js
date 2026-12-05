// Staged module: not loaded by production index.html yet.
export function createBillingSync({db,auth,doc,onSnapshot,runTransaction,serverTimestamp}){
 const tables=['2','3','4','5','6','7','8','9','VIP1','VIP2','VIP3'];
 const day=()=>new Date(Date.now()-9*3600000).toISOString().slice(0,10);
 const role=()=>({ 'kurousagiseira@gmail.com':'admin','kurousagiseira+staff@gmail.com':'staff' })[auth.currentUser?.email];
 function ref(d,t){if(!tables.includes(t)||!/^\d{4}-\d{2}-\d{2}$/.test(d))throw Error('卓・営業日が不正です');return doc(db,'club_kiss_billing',d+'_'+t)}
 function watch(t,receive,fail){if(!role())throw Error('認証が必要です');const d=day(),uid=auth.currentUser.uid;return onSnapshot(ref(d,t),{includeMetadataChanges:true},snap=>{if(auth.currentUser?.uid!==uid||day()!==d)return;if(snap.metadata.fromCache||snap.metadata.hasPendingWrites){receive({ready:false});return}receive({ready:true,day:d,record:snap.exists()?snap.data():null})},fail)}
 async function save(t,d,revision,fields){
 if(!role()||!navigator.onLine||d!==day())throw Error('認証・通信・営業日を確認してください');
 const uid=auth.currentUser.uid;
 const {plan,guests,nominations,unitPrices,staff}=fields;
 if(!['normal','quick'].includes(plan)||!Number.isInteger(guests)||guests<1||guests>100||!Number.isInteger(nominations)||nominations<0||nominations>guests||!unitPrices||typeof unitPrices!=='object'||Array.isArray(unitPrices)||Object.keys(unitPrices).length>200||Object.values(unitPrices).some(v=>!Number.isSafeInteger(v)||v<0))throw Error('会計入力が不正です');
 return runTransaction(db,async tx=>{const target=ref(d,t),snap=await tx.get(target),old=snap.exists()?snap.data():null;if(auth.currentUser?.uid!==uid||day()!==d)throw Error('認証または営業日が変更されました');if((old?.revision||0)!==revision)throw Error('別端末で更新されました。最新情報を確認してください');if(old&&old.state!=='open')throw Error('会計が終了しています');const next={plan,guests,nominations,unitPrices,revision:revision+1,updatedAt:serverTimestamp()};if(old)tx.update(target,next);else tx.set(target,{...next,day:d,table:t,staff:String(staff||'').slice(0,100),state:'open'});return revision+1})
 }
 return {watch,save,day};
}
