// Staged viewer. Caller supplies an authenticated archive query.
export function mountBillingHistory({root,auth,loadArchives}){
 const section=document.createElement('section'),heading=document.createElement('h3'),date=document.createElement('input'),button=document.createElement('button'),output=document.createElement('div');
 heading.textContent='会計終了履歴';date.type='date';date.value=new Date(Date.now()-9*3600000).toISOString().slice(0,10);button.textContent='履歴を表示';output.setAttribute('role','status');
 section.append(heading,date,button,output);root.append(section);
 let generation=0;
 const admin=()=>auth.currentUser?.email==='kurousagiseira@gmail.com';
 function line(parent,value,tag='p'){const el=document.createElement(tag);el.textContent=String(value);parent.append(el);return el}
 button.onclick=async()=>{
 const g=++generation,uid=auth.currentUser?.uid;output.replaceChildren();
 if(!admin()){output.textContent='管理者専用です';return}
 const day=date.value;if(!/^\d{4}-\d{2}-\d{2}$/.test(day)){output.textContent='営業日を選択してください';return}
 button.disabled=true;output.textContent='読み込み中…';
 try{
 const rows=await loadArchives(day);
 if(g!==generation||!admin()||auth.currentUser?.uid!==uid)return;
 output.replaceChildren();
 const records=rows.filter(x=>x.day===day);
 if(!records.length)line(output,'終了履歴はありません');
 for(const r of records){const card=document.createElement('article');output.append(card);line(card,r.table+'卓 / '+r.staff,'h4');line(card,'人数 '+r.guests+'名 / 指名 '+r.nominations+'名 / 同伴 '+(r.companions??0)+'名');line(card,'来店ID '+r.visitId);for(const [name,count] of Object.entries(r.items||{}))line(card,name+' × '+count);const invoice=r.invoice;
 if(invoice?.version===1&&invoice.visitId===r.visitId&&Number.isSafeInteger(invoice.total)&&invoice.total>=0){
 const yen=n=>Number.isSafeInteger(n)?n.toLocaleString('ja-JP')+'円':'未確認';
 line(card,'最終請求額：'+yen(invoice.total),'h3');
 line(card,'同伴 '+(invoice.companions??0)+'名 ／ '+yen(invoice.companionFee));
 for(const [label,rows] of [['注文済み',invoice.existing],['ラストオーダー',invoice.extra]]){line(card,label,'h4');for(const item of Array.isArray(rows)?rows:[])line(card,item.p+' × '+item.n+' ／ 単価 '+yen(item.price));}
 }else{line(card,'同伴 '+(r.companions??0)+'名');line(card,'最終請求額：未保存（旧形式）');}}
 }catch(e){if(g===generation&&admin()&&auth.currentUser?.uid===uid)output.textContent='取得失敗：'+e.message}
 finally{if(g===generation)button.disabled=false}
 };
 return ()=>{generation++;output.replaceChildren();section.remove()};
}
