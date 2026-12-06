// Not loaded by production. Requires billing-sync.js and validated Firestore rules.
export function mountBillingAdmin({root,sync,auth,getContext,onComplete,onError}){
 if(auth.currentUser?.email!=='kurousagiseira@gmail.com')throw Error('管理者専用です');
 const section=document.createElement('section');
 const title=document.createElement('h3');title.textContent='管理者専用・会計操作';section.append(title);
 const select=document.createElement('select');select.setAttribute('aria-label','移動先の卓');
 for(const t of ['','2','3','4','5','6','7','8','9','VIP1','VIP2','VIP3']){const o=document.createElement('option');o.value=t;o.textContent=t||'移動先を選択';select.append(o)}
 const move=document.createElement('button'),close=document.createElement('button'),status=document.createElement('p');
 move.textContent='共有会計の席移動';close.textContent='共有会計を終了';status.setAttribute('role','status');
 let busy=false;
 async function execute(moving){
 if(busy)return;
 try{
 if(auth.currentUser?.email!=='kurousagiseira@gmail.com')throw Error('管理者認証が必要です');
 const to=moving?select.value:null;if(moving&&!to)throw Error('移動先を選択してください');
 busy=true;move.disabled=close.disabled=select.disabled=true;
 const c=await getContext(to);if(!c?.ready||!c.revision||!c.expectedItems|| (moving&&!c.targetReady))throw Error('最新の共有データを取得してください');
 if(!moving&&!c.invoice)throw Error('確定請求額の照合が必要です');
 if(to===c.from)throw Error('同じ卓には移動できません');
 if(!confirm(c.from+'卓：'+(moving?to+'卓へ共有会計を移動':'共有会計を終了')+'しますか？'+(moving?'写真指名・端末内の未送信入力は変更されません。':'確定請求額：'+c.invoice.total.toLocaleString('ja-JP')+'円')))return;
 busy=true;move.disabled=close.disabled=select.disabled=true;status.textContent='処理中';
 await sync.manage({...c,to});status.textContent='共有データの更新完了';onComplete?.();
 }catch(e){status.textContent=e.message;onError?.(e)}finally{busy=false;move.disabled=close.disabled=select.disabled=false}
 }
 move.onclick=()=>execute(true);close.onclick=()=>execute(false);section.append(select,move,close,status);root.append(section);
 return ()=>section.remove();
}
