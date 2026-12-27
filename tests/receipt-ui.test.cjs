const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
class Element {
 constructor(tag='div'){this.tagName=tag.toUpperCase();this.value='';this.style={};this.dataset={};this.children=[];this.listeners={};this.attrs={};this.hidden=false;this.disabled=false;this.open=false;this.classList={toggle(){},add(){},remove(){},contains(){return false}}}
 set textContent(val){this.txt=String(val??'');this.children=[]}
 get textContent(){return (this.txt||'')+this.children.map(x=>typeof x==='string'?x:x.textContent).join('')}
 get lastChild(){return this.children.at(-1)}
 append(...els){this.children.push(...els)}
 replaceChildren(...els){this.txt='';this.children=els}
 addEventListener(t,fn){this.listeners[t]=fn}
 setAttribute(k,v){this.attrs[k]=v}
 querySelectorAll(q){if(q==='button')return this.children.filter(x=>x.tagName==='BUTTON');if(q==='input:checked')return this.children.filter(x=>x.checked);if(q==='input')return this.children.filter(x=>x.tagName==='INPUT');if(q==='input[type=checkbox]')return this.children.flatMap(x=>x.children.filter(y=>y.type==='checkbox'));return []}
 showModal(){this.open=true}
 close(){this.open=false}
 scrollIntoView(){}
 scrollTo(){}
 after(){}
 remove(){}
 click(){return this.onclick?.()}
}
const els={};
const get=id=>els[id]??=(new Element());
get('billPlan').value='normal';get('billGuests').value='1';get('billNominations').value='1';get('abPlan').value='normal';get('abGuests').value='1';get('abNoms').value='1';get('abTable').value='2';
for(const page of ['tables','receipt','history']){const b=new Element('button');b.dataset.staffPage=page;get('staffNav').append(b)}
for(const c of ['all','frequent','soft','alcohol','bottle','other']){let b=new Element('button');b.dataset.cat=c;get('productTabs').append(b)}
let stored=new Map(),writes=[],alerts=[],accept=true;
const auth={currentUser:{uid:'staff-test',email:'kurousagiseira+staff@gmail.com'},onAuthStateChanged(){}};
let mockData={};
const modalRoot=new Element('html');const modalClasses=new Set();modalRoot.classList.add=k=>modalClasses.add(k);modalRoot.classList.remove=k=>modalClasses.delete(k);modalRoot.classList.contains=k=>modalClasses.has(k);let restoredScroll=null;modalRoot.style.setProperty=(key,val)=>modalRoot.style[key]=val;modalRoot.style.removeProperty=key=>delete modalRoot.style[key];

const globals={console,assert,Date,crypto:require('crypto').webcrypto,window:{addEventListener(){},scrollBy(){},scrollTo(x,y){restoredScroll=[x,y];this.lastScroll=restoredScroll},scrollX:0,scrollY:123,navigator:{}},navigator:{onLine:true},document:{getElementById:get,createElement:tag=>new Element(tag),querySelectorAll:()=>[],querySelector:q=>q==='dialog[open]'?Object.values(els).find(x=>x.open)||null:null,documentElement:modalRoot,addEventListener(){},body:new Element('body')},localStorage:{getItem:k=>stored.get(k)||null,setItem:(k,v)=>stored.set(k,v),removeItem:k=>stored.delete(k)},sessionStorage:{removeItem(){}},alert:x=>alerts.push(x),confirm:()=>accept,prompt:()=>null,initializeApp:()=>({}),getAuth:()=>auth,getFirestore:()=>({}),onAuthStateChanged(){},setInterval(){},setTimeout,clearTimeout,MutationObserver:class{observe(){}},serverTimestamp:()=>({mock:true}),doc:(_db,col,id)=>({col,id}),Timestamp:{fromMillis:ms=>({toMillis:()=>ms})},where:(...args)=>args,orderBy:()=>{},query:()=>{},collection:(_db,name)=>name,getDocsFromServer:async()=>({docs:[]}),onSnapshot:()=>()=>{},runTransaction:async(_db,fn)=>fn({get:async ref=>({data:()=>mockData[ref.id]}),set:(ref,fields)=>{writes.push({id:ref.id,col:ref.col,fields});if(ref.col==='club_kiss_table_assignments')mockData[ref.id]=fields;}}),setDoc:async(ref,fields)=>writes.push({id:ref.id,fields}),updateDoc:async()=>{},addDoc:async()=>({id:'request'}),setPersistence:async()=>{},browserLocalPersistence:{},Option:class extends Element{constructor(label,value){super('option');this.textContent=label;this.value=value}}};

let src=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8').split('<script type="module">')[1].split('</script>')[0].replace(/import .*? from '[^']+';/g,'');
globals.visitWrites=[];globals.closeCalls=[];globals.closeError=null;globals.closeGate=null;globals.createReceiptOps=()=>({submit:async(...args)=>writes.push({args}),open:async(...args)=>globals.visitWrites.push({action:'open',args}),owner:async(...args)=>globals.visitWrites.push({action:'owner',args}),close:async(...args)=>{globals.closeCalls.push(args);if(globals.closeError)throw Error(globals.closeError);if(globals.closeGate)await globals.closeGate;}});
src+=`
(async()=>{
 assert.equal(orderKind,'normal');
 $('normalOrder').click();assert.equal(modalPagePosition.y,123);assert.ok(document.documentElement.classList.contains('kiss-modal-open'));syncModalScrollLock();assert.ok(modalPagePosition);assert.equal(document.documentElement.style['--kiss-modal-top'],'-123px');counts={'緑茶':2};drawCart();assert.ok($('pickerQuickTotal').textContent.includes('2点'));assert.ok($('pickerQuickTotal').textContent.includes('2,000円'));$('pickerReview').click();await $('send').click();assert.equal(writes.length,1);assert.equal(writes[0].fields.subtotal,2000);assert.equal('note' in writes[0].fields,false);syncModalScrollLock();assert.equal(modalPagePosition,null);assert.equal(document.documentElement.style['--kiss-modal-top'],undefined);assert.ok(!document.documentElement.classList.contains('kiss-modal-open'));
 const d=businessDay(),rid='receipt-test',now=Date.now();
 const a={table:'2',day:d,owner:'白',receiptId:rid,receiptVersion:2,state:'open',revision:1,openedAt:Timestamp.fromMillis(now)};
 assignmentRows={'2':a};assignmentsReady=true;sharedDay=d;staffOrdersReady=true;receiptFlagKnown=receiptEnabled=receiptReady=eventReady=saleReady=sharedPricesReady=true;sharedPrices={'緑茶':1000};
 receiptRows={[rid]:{receiptId:rid,table:'2',day:d,owner:'白',state:'open',revision:1,guestCount:2,visitTypes:['本指名','同伴'],visitAt:Timestamp.fromMillis(now),budget:5000,productSubtotal:2000,specialPrices:{},orderIds:['x']}};
 staffLiveOrders=[{id:'x',table:'2',receiptId:rid,receiptVersion:2,revision:1,staff:'輝',items:['緑茶 × 2'],unitPrices:{'緑茶':1000},subtotal:2000,served:{'緑茶':1},checked:false,createdAt:Timestamp.fromMillis(now),date:'test'},{id:'y',table:'2',staff:'京磨',items:['緑茶 × 9'],unitPrices:{'緑茶':1000},subtotal:9000,createdAt:Timestamp.fromMillis(now)}];
 refreshSharedViews();assert.ok($('activeTable').textContent.includes('担当：白'));assert.ok(!$('activeTable').textContent.includes('小計'));assert.ok(!$('activeTable').textContent.includes('円'));assert.ok($('sharedReceiptBody').textContent.includes('2,000円'));assert.ok(!$('sharedReceiptBody').textContent.includes('提供'));assert.ok($('sharedReceiptOverview').textContent.includes('2名'));assert.ok($('sharedReceiptOverview').textContent.includes('本指名'));assert.ok($('sharedReceiptOverview').textContent.includes('商品予算'));assert.equal(receiptOrdersFor('2',staffLiveOrders).length,1);
 // Staff navigation: floor, full receipt plus inline order controls, and scoped history are distinct.
 showStaffPage('tables',false);assert.equal($('staffTablePanel').hidden,false);assert.equal($('staffOrderBar').hidden,true);assert.equal($('orderHistorySection').hidden,true);
 $('tables').children[1].click();assert.equal(table,'3');assert.equal(staffPage,'receipt');assert.equal($('staffTablePanel').hidden,true);assert.equal($('sharedReceiptPanel').hidden,false);assert.equal($('staffServicePanel').hidden,false);assert.equal($('staffOrderBar').hidden,false);assert.ok($('staffBarContext').textContent.includes('3卓'));
 assert.equal($('setTableOwner').textContent,'新規伝票を開始');assert.equal($('staffOrderModes').hidden,true);assert.ok($('sharedReceiptOverview').textContent.includes('空席・伝票未開始'));assert.ok(!$('sharedReceiptOverview').textContent.includes('混ざって'));assert.ok(!$('sharedReceiptOverview').textContent.includes('0円'));
 counts={'緑茶':1};drawCart();assert.equal($('staffDraftBox').hidden,false);assert.equal($('staffDraftReview').hidden,true);assert.equal($('staffDraftBlocked').hidden,false);assert.ok($('staffDraftHint').textContent.includes('緑茶 × 1'));assert.equal($('cartSection').hidden,true);counts={};drawCart();
 $('staffNav').children[2].click();assert.equal($('orderHistorySection').hidden,false);assert.equal($('staffOrderBar').hidden,true);assert.ok($('historyTitle').textContent.includes('3卓'));
 $('staffNav').children[0].click();$('tables').children[0].click();assert.equal(table,'2');assert.equal($('setTableOwner').textContent,'担当・卓設定');assert.ok($('staffBarContext').textContent.includes('担当：白'));
 sharedPrices={'緑茶':1000,'コーラ':2000,'ビール':2000};counts={'緑茶':1,'コーラ':1};drawProducts();drawCart();assert.ok($('pickerMiniCart').textContent.includes('緑茶 × 1'));assert.ok($('pickerMiniCart').textContent.includes('コーラ × 1'));assert.ok($('pickerQuickTotal').textContent.includes('3,000円'));assert.ok($('staffDraftHint').textContent.includes('未送信'));assert.ok($('staffDraftHint').textContent.includes('緑茶 × 1'));assert.equal($('staffDraftReview').hidden,false);assert.equal($('staffOrderModes').hidden,false);assert.equal($('cartSection').hidden,true);
 assert.ok($('staffDraftHint').textContent.includes('3,000円'));$('staffDraftReview').click();assert.ok($('dialog').open);assert.ok($('summary').textContent.includes('緑茶 × 1'));$('dialog').close();syncModalScrollLock();
 const beer=$('products').children.find(row=>row.children[0].textContent.startsWith('ビール'));assert.equal(beer.children[3].disabled,true);
 counts={};drawCart();drawProducts();sharedPrices={'緑茶':1000};assert.equal($('staffDraftHint').hidden,true);console.log('PASS: staff tab navigation, selected table context, new receipt CTA, persistent cart summary and third-product guard');
 // Staff role boundaries and back-office LO menu.
 const originalPerson=person;person='ルパン';refreshSharedViews();assert.equal(canPlaceLastOrder(),false);assert.equal($('quickOrder').disabled,true);assert.equal($('staffMarkLO').hidden,true);
 openAssignment('3');assert.equal($('assignmentNext').hidden,false);assert.equal($('assignmentEnd').hidden,true);assert.equal($('visitBudget').disabled,false);const visitCheck=new (document.createElement('input').constructor)('input');visitCheck.value='本指名';$('visitTypes').append(visitCheck);visitCheck.checked=true;$('visitBudget').value='15000';assert.equal(readVisitFields().budget,15000);$('visitBudget').value='-1';assert.throws(()=>readVisitFields(),/商品予算/);$('visitBudget').value='15000';await $('assignmentNext').click();assert.equal(visitWrites.at(-1).args[3].budget,15000);assert.equal($('assignmentDialog').open,false);
 openAssignment('2');assert.equal($('assignmentSave').hidden,false);assert.equal($('assignmentMove').hidden,false);assert.equal($('assignmentEnd').hidden,true);assert.equal($('visitBudget').disabled,false);visitCheck.checked=true;$('visitBudget').value='12000';await $('assignmentSave').click();assert.equal(visitWrites.at(-1).args[5].budget,12000);assert.equal($('assignmentDialog').open,false);
 person='白';refreshSharedViews();assert.equal(canPlaceLastOrder(),true);assert.equal($('quickOrder').disabled,false);assert.equal($('staffMarkLO').hidden,false);
 isAdmin=true;adminHistorySynced=true;history=staffLiveOrders;openAdminLO('2');assert.ok($('extraPicker').open);assert.equal(orderActorName(),'内勤');assert.equal(orderKind,'last');assert.ok($('pickerContext').textContent.includes('内勤'));$('extraPicker').close();isAdmin=false;history=[];person=originalPerson;orderKind='normal';refreshSharedViews();
 console.log('PASS: staff table setup and move controls, helper LO blocked, owner and back-office LO enabled');
 // Reference totals: exact integer rounding; verify scope and do not double-charge a recorded VIP.
 estimateReady=true;const estReceipt=receiptRows[rid];const originalTypes=estReceipt.visitTypes;
 estReceipt.visitTypes=['本指名'];const standard=calculateReceiptEstimate(estReceipt,receiptStats(receiptOrdersFor('2',staffLiveOrders)));assert.ok(standard.ok);assert.equal(standard.total,16000); // 2 people x 5000 + 2000 -> 15840 -> 16000
 refreshSharedViews();assert.ok($('sharedReceiptOverview').textContent.includes('現在の税込概算合計'));assert.ok($('sharedReceiptOverview').textContent.includes('16,000円'));assert.ok(!$('activeTable').textContent.includes('16,000円'));
 estReceipt.guestCount=1;const stats=receiptStats(receiptOrdersFor('2',staffLiveOrders));assert.equal(calculateReceiptEstimate(estReceipt,stats).total,10000);
 assert.equal(calculateReceiptEstimate(estReceipt,stats,[{name:'緑茶',qty:1,price:1000}]).total,11000);
 assert.equal(calculateReceiptEstimate({...estReceipt,table:'VIP1'},stats).total,36000);
 const vipStats={...stats,subtotal:22000,rows:[...stats.rows,{name:'VIPチャージ',qty:1,price:20000}]};assert.equal(calculateReceiptEstimate({...estReceipt,table:'VIP1',productSubtotal:22000},vipStats).total,36000);
 person='白';assert.equal(checkoutReviewCurrent(estReceipt),false);refreshSharedViews();assert.ok($('sharedReceiptBody').textContent.includes('会計内容を確認済みにする'));
 person='ルパン';refreshSharedViews();assert.ok(!$('sharedReceiptBody').textContent.includes('会計内容を確認済みにする'));
 person='白';estReceipt.checkoutReview={by:'白',at:Timestamp.fromMillis(now),revision:estReceipt.revision,estimateRevision:0,subtotal:2000};refreshSharedViews();assert.ok($('sharedReceiptBody').textContent.includes('会計内容確認済み'));
 estReceipt.revision++;refreshSharedViews();assert.ok($('sharedReceiptBody').textContent.includes('再確認が必要'));estReceipt.revision--;estimateEntries={[rid]:{mode:'auto',revision:1}};assert.equal(checkoutReviewCurrent(estReceipt),false);estimateEntries={};delete estReceipt.checkoutReview;person=originalPerson;
 assert.ok(!calculateReceiptEstimate({...estReceipt,productSubtotal:3000},stats).ok);estimateReady=false;assert.ok(!calculateReceiptEstimate(estReceipt,stats).ok);estimateReady=true;
 estReceipt.visitTypes=['新規'];assert.ok(!calculateReceiptEstimate(estReceipt,stats).ok);estimateEntries={[rid]:{mode:'manual',amount:1000,taxIncluded:true,basis:estimateBasis(estReceipt),revision:1}};assert.equal(calculateReceiptEstimate(estReceipt,stats).total,4000);assert.ok(!calculateReceiptEstimate({...estReceipt,guestCount:2},stats).ok);

 // Mixed fees: new guest rounds and companions, exact tax-inclusive base, no double charge.
 const mixed={...estReceipt,guestCount:3,visitTypes:['本指名','新規']};
 const feeRows=(a,b,c,prices=[1000,3000,5000])=>['first','second','companion'].map((kind,i)=>({kind,count:[a,b,c][i],unit:prices[i]}));
 assert.equal(newGuestFeeCalculation(mixed,feeRows(2,0,0),6600).amount,8600);
 assert.equal(newGuestFeeCalculation(mixed,feeRows(1,0,1),6600).amount,12600);
 assert.equal(newGuestFeeCalculation(mixed,feeRows(0,1,1),6600).amount,14600);
 assert.equal(newGuestFeeCalculation(mixed,feeRows(0,0,2,[1000,3000,4000]),5000).amount,13000);
 assert.equal(newGuestFeeCalculation({...mixed,visitTypes:['新規']},feeRows(1,1,1),0).amount,9000);
 assert.throws(()=>newGuestFeeCalculation(mixed,feeRows(2,2,0),0),/超え/);
 assert.throws(()=>newGuestFeeCalculation(mixed,feeRows(3,0,0),0),/本指名/);
 assert.throws(()=>newGuestFeeCalculation({...mixed,visitTypes:['新規']},feeRows(1,0,0),0),/全員/);
 assert.throws(()=>newGuestFeeCalculation(mixed,feeRows(0,0,0),19800),/1名以上/);
 assert.throws(()=>newGuestFeeCalculation(mixed,feeRows(1.5,0,0),6600),/整数/);
 assert.throws(()=>newGuestFeeCalculation(mixed,feeRows(1,0,0,[-1,3000,5000]),6600),/整数/);
 assert.throws(()=>newGuestFeeCalculation(mixed,feeRows(1,0,0),NaN),/その他/);
 assert.throws(()=>newGuestFeeCalculation(mixed,feeRows(2,0,0,[100000000,3000,5000]),6600),/上限/);
 const feeEntry={mode:'manual',amount:8600,taxIncluded:true,basis:estimateBasis(mixed),revision:2,newGuestFees:{rows:feeRows(2,0,0),otherAmount:6600}};
 estimateEntries={[rid]:feeEntry};
 assert.equal(calculateReceiptEstimate(mixed,stats).total,12000);
 assert.equal(calculateReceiptEstimate({...mixed,table:'VIP1'},stats).total,38000);
 assert.equal(savedNewGuestFees(mixed,feeEntry).amount,8600);
 assert.equal(savedNewGuestFees({...mixed,guestCount:4},feeEntry),null);
 assert.equal(savedNewGuestFees(mixed,{...feeEntry,amount:12345}),null);
 assert.ok(!calculateReceiptEstimate({...mixed,guestCount:4},stats).ok);
 // Real modal interaction with mocked Firestore: no save before explicit confirmation; old shared format retained.
 const previousWriteCount=writes.length,previousAuth=auth.currentUser;
 isAdmin=true;adminHistorySynced=true;history=staffLiveOrders;auth.currentUser={uid:'admin-fee-test',email:'kurousagiseira@gmail.com'};
 receiptRows[rid]=mixed;mockData[rid]=mixed;mockData['receipt_estimates_'+d]={entries:{[rid]:feeEntry,'other-receipt':{revision:9,amount:123}}};
 const feeButtonRoot=el('div');appendCurrentEstimate(feeButtonRoot,mixed,stats);
 assert.ok(feeButtonRoot.textContent.includes('新規料金・新規連れ料金を変更'));
 assert.ok(feeButtonRoot.textContent.includes('新規（1回目） 2名'));
 const descend=n=>[n,...n.children.flatMap(x=>typeof x==='string'?[]:descend(x))];
 openNewGuestFees(mixed);const feeDialog=document.body.children.at(-1),nodes=descend(feeDialog);
 const count1=nodes.find(n=>n.attrs['aria-label']==='新規（1回目） 人数'),count2=nodes.find(n=>n.attrs['aria-label']==='新規（2回目） 人数'),comp=nodes.find(n=>n.attrs['aria-label']==='新規連れ 人数'),other=nodes.find(n=>n.attrs['aria-label']==='その他の基本料金（税込）'),feeSave=nodes.find(n=>n.textContent==='新規料金を保存する'&&n.tagName==='BUTTON');
 assert.equal(count1.value,'2');assert.equal(other.value,'6600');
 count1.value='3';count1.oninput();assert.equal(feeSave.disabled,true);assert.equal(writes.length,previousWriteCount);
 count1.value='1';count1.oninput();comp.value='1';comp.oninput();assert.equal(feeSave.disabled,false);assert.ok(feeDialog.textContent.includes('12,600円'));
 accept=false;await feeSave.click();assert.equal(writes.length,previousWriteCount);
 accept=true;await feeSave.click();assert.equal(writes.length,previousWriteCount+2);
 const write=writes[previousWriteCount].fields.entries;
 assert.equal(write[rid].amount,12600);assert.equal(write[rid].taxIncluded,true);assert.equal(write[rid].mode,'manual');assert.equal(write[rid].revision,3);
 assert.equal(write['other-receipt'].amount,123);assert.equal(writes[previousWriteCount+1].col,'club_kiss_receipt_signals');
 assert.equal(feeDialog.open,false);assert.equal(savedNewGuestFees(mixed,write[rid]).amount,12600);
 // Compare-and-set rejects another terminal's fee change.
 mockData['receipt_estimates_'+d]={entries:{[rid]:{...feeEntry,revision:7}}};
 await assert.rejects(()=>writeReceiptEstimate(mixed,2,'admin-fee-test',feeEntry),/別端末/);
 assert.equal(writes.length,previousWriteCount+2);
 mockData[rid]={...mixed,guestCount:4};
 await assert.rejects(()=>writeReceiptEstimate(mixed,7,'admin-fee-test',feeEntry),/卓の情報/);
 assert.equal(writes.length,previousWriteCount+2);
 isAdmin=false;await assert.rejects(()=>writeReceiptEstimate(mixed,7,'admin-fee-test',feeEntry),/管理者/);
 auth.currentUser=previousAuth;receiptRows[rid]=estReceipt;history=[];adminHistorySynced=false;writes.splice(previousWriteCount);delete mockData[rid];delete mockData['receipt_estimates_'+d];
 console.log('PASS: mixed new guests, companions, custom unit prices, tax-included total, validation, modal confirmation, legacy-compatible save, conflict and permission guards');

 estimateEntries={};estReceipt.guestCount=2;estReceipt.visitTypes=originalTypes;refreshSharedViews();
 console.log('PASS: current tax-inclusive estimate, draft, VIP, special fees, stale prices and no estimate when unsynced');

 // Same item, separate senders (one is not the table owner); never merge the order history.
 const originalOrders=staffLiveOrders;
 const second={...originalOrders[0],id:'second-order',staff:'ルパン',items:['緑茶 × 1'],subtotal:1000,served:{},orderKind:'normal',date:'second'};
 staffLiveOrders=[...originalOrders,second,{...second,id:'other-table',table:'3',receiptId:'other-receipt',staff:'無関係なキャスト'}];
 receiptRows[rid].productSubtotal=3000;receiptRows[rid].orderIds=['x','second-order'];
 refreshSharedViews();
 const orderLines=$('sharedReceiptBody').children.filter(n=>n.className==='receipt-line orderer-line');
 assert.equal(orderLines.length,2);
 assert.ok(orderLines.some(n=>n.textContent.includes('緑茶 × 2注文者：輝')));
 assert.ok(orderLines.some(n=>n.textContent.includes('緑茶 × 1注文者：ルパン')));
 assert.ok(!$('sharedReceiptBody').textContent.includes('無関係なキャスト'));
 assert.ok($('sharedReceiptOverview').textContent.includes('3,000円'));
 assert.ok($('pickerLiveTotal').textContent.includes('注文者：ルパン'));
 // With a fresh phone/reload, there are no local session orders. The shared history must still work.
 sessionOrders=[];history=[];drawHistory();assert.ok($('historyTitle').textContent.includes('2卓'));
 assert.ok($('history').textContent.includes('注文者：ルパン'));assert.ok($('history').textContent.includes('緑茶 × 1'));
 assert.ok(!$('history').textContent.includes('無関係なキャスト'));
 // Optional catalogue/audit listeners must not blank out read-only order lines.
 eventReady=false;saleReady=false;refreshSharedViews();assert.ok(!v2Ready());assert.ok($('sharedReceiptBody').textContent.includes('注文者：ルパン'));assert.ok($('history').textContent.includes('注文者：ルパン'));
 eventReady=saleReady=true;
 assignmentsReady=false;refreshSharedViews();assert.ok($('history').textContent.includes('同期'));assert.ok(!$('history').textContent.includes('ルパン'));assert.ok(!$('activeTable').textContent.includes('0円'));assignmentsReady=true;refreshSharedViews();
 // Tapping the orderer's name commits the selection immediately (no scroll animation).
 const previousPerson=person;const staffOption=$('wheel').children.find(x=>x.textContent==='ルパン');staffOption.click();assert.equal(person,'ルパン');assert.equal($('staffName').textContent,'ルパン');assert.equal($('wheel').hidden,true);
 $('wheel').listeners.scroll();assert.equal(person,'ルパン');$('wheel').children.find(x=>x.textContent===previousPerson).click();
 
 isAdmin=true;adminHistorySynced=true;history=staffLiveOrders;drawHistory();
 assert.ok($('history').textContent.includes('緑茶 × 1注文者：ルパン'));
 const grid=$('history').children.find(x=>x.className==='table-order-grid');const tile=grid.children.find(x=>x.id==='live-table-2');const preview=tile.children.find(x=>x.className==='tile-order-preview');assert.ok(preview&&preview.textContent.includes('注文者：ルパン')&&preview.textContent.includes('緑茶 × 1'));assert.equal(tile.children.find(x=>x.tagName==='DETAILS').open,false);
 // One-tap checkout is directly on an occupied card, not nested in the collapsed details.
 let paidButton=tile.children.find(x=>x.className==='wide paid-checkout-button');
 assert.ok(paidButton);assert.equal(paidButton.disabled,false);
 assert.equal(paidButton.attrs['aria-label'],'2卓を会計済みにして空席に戻す');
 assert.ok(!grid.children.find(x=>x.id==='live-table-3').children.some(x=>x.className==='wide paid-checkout-button'));
 assert.equal(closeCalls.length,0);
 accept=false;await paidButton.click();assert.equal(closeCalls.length,0);assert.equal(paidButton.disabled,false);
 accept=true;
 const stale={...receiptRows[rid],revision:receiptRows[rid].revision-1};
 await finishPaidReceipt(stale,paidButton);assert.equal(closeCalls.length,0);
 isAdmin=false;await paidButton.click();assert.equal(closeCalls.length,0);
 const forbiddenRoot=el('div');appendPaidCheckoutButton(forbiddenRoot,receiptRows[rid]);assert.equal(forbiddenRoot.children.length,0);
 isAdmin=true;
 saleReady=false;await paidButton.click();assert.equal(closeCalls.length,0);
 const unsyncedRoot=el('div');appendPaidCheckoutButton(unsyncedRoot,receiptRows[rid]);assert.equal(unsyncedRoot.children[0].disabled,true);
 saleReady=true;
 closeError='未対応の内勤・会計依頼、または紐付け不一致が残っています';
 await paidButton.click();assert.equal(closeCalls.length,1);assert.equal(receiptRows[rid].state,'open');assert.equal(paidButton.disabled,false);
 closeError=null;let releaseClose;closeGate=new Promise(ok=>releaseClose=ok);
 const pendingClose=paidButton.click();
 await paidButton.click();assert.equal(closeCalls.length,2);assert.equal(paidButton.disabled,true);
 assert.equal(closeCalls[1][0],'2');assert.equal(closeCalls[1][1],rid);assert.equal(closeCalls[1][2],receiptRows[rid].revision);
 const pendingRoot=el('div');appendPaidCheckoutButton(pendingRoot,receiptRows[rid]);assert.equal(pendingRoot.children[0].disabled,true);
 releaseClose();await pendingClose;closeGate=null;assert.equal(paidButton.textContent,'✓ 会計済み');assert.equal(paidButton.disabled,true);
 // A delayed snapshot cannot permit another close; when it arrives, the card becomes empty.
 await paidButton.click();assert.equal(closeCalls.length,2);
 const oldReceiptState=receiptRows[rid].state,oldPointerState=assignmentRows['2'].state;
 receiptRows[rid].state='closed';assignmentRows['2'].state='closed';drawHistory();
 assert.equal(tableState('2')[0],'empty');
 const closedGrid=$('history').children.find(x=>x.className==='table-order-grid');
 assert.ok(!closedGrid.children.find(x=>x.id==='live-table-2').children.some(x=>x.className==='wide paid-checkout-button'));
 receiptRows[rid].state=oldReceiptState;assignmentRows['2'].state=oldPointerState;closingPaidReceipts.delete(rid);drawHistory();
 console.log('PASS: direct admin checkout, cancel, stale/unauthorized/unsynced rejection, pending request failure, duplicate tap protection and empty table after closure');

 
 showAdminPage('receipts');assert.ok($('history').textContent.includes('注文者：ルパン'));
 // A cancelled order is no longer active but the orderer is retained in the archive/audit.
 second.deleted=true;receiptEvents=[{id:'cancel-second',orderId:'second-order',receiptId:rid,action:'cancel',actorName:'管理者',reason:'入力ミス',createdAt:Timestamp.fromMillis(now)}];
 drawHistory();assert.ok($('history').textContent.includes('元の注文者：ルパン'));assert.ok($('history').textContent.includes('操作：管理者'));
 showAdminPage('live');isAdmin=false;history=[];staffLiveOrders=originalOrders;receiptRows[rid].productSubtotal=2000;receiptRows[rid].orderIds=['x'];receiptEvents=[];refreshSharedViews();
 console.log('PASS: same product separately attributed by orderer, correct total, table scope, archive and cancellation actor');
 assert.ok(pickerProductList().includes('緑茶'));productCat='frequent';assert.equal(pickerProductList()[0],'緑茶');productCat='all';saleConfig={items:{'緑茶':true}};drawProducts();assert.ok($('products').textContent.includes('売り切れ'));saleConfig={};$('normalOrder').click();assert.equal(draftReceiptId,rid);counts={'緑茶':1};$('orderNote').value='氷なし';$('orderNote').oninput();drawCart();$('pickerReview').click();assert.ok($('summary').textContent.includes('単価 1,000円'));await $('send').click();assert.equal(writes.length,2);assert.equal(writes[1].args[1],rid);assert.equal(writes[1].args[3].note,'氷なし');receiptRows[rid].lastOrderAt=Timestamp.fromMillis(now);receiptRows[rid].lastOrderVersion=2;receiptRows[rid].budget=2000;$('normalOrder').click();counts={'緑茶':1};drawCart();$('pickerReview').click();await $('send').click();assert.equal(writes[2].args[3].confirmedLastOrderVersion,2);assert.equal(writes[2].args[3].budgetConfirmation.budget,2000);saleReady=false;refreshSharedViews();assert.ok($('receiptHealth').textContent.includes('販売状況'));saleReady=true;
 isAdmin=true;adminHistorySynced=true;history=staffLiveOrders;drawHistory();assert.ok($('history').textContent.includes('担当：白'));assert.ok(!$('history').textContent.includes('提供済 1/2'));assert.ok(!$('history').textContent.includes('未提供'));assert.equal(tableState('2')[0],'lo');assert.ok($('history').textContent.includes('注文済'));assert.ok(!$('history').textContent.includes('注文を確認済みにする'));const pendingService={...history[0],id:'request-test',requestKind:'supplies',items:['🧊 氷 依頼'],checked:false};history.push(pendingService);drawHistory();assert.equal(tableState('2')[0],'help');assert.ok($('history').textContent.includes('対応済みにする'));assert.ok(endOfDayIssues().some(x=>x.includes('未対応依頼')));pendingService.checked=true;drawHistory();assert.ok(!$('history').textContent.includes('対応済みにする'));const requestTile=$('history').children.find(x=>x.className==='table-order-grid').children.find(x=>x.id==='live-table-2');const completedFold=requestTile.children.find(x=>x.tagName==='DETAILS').children.find(x=>x.dataset.fold==='completedRequests-2');assert.ok(completedFold&&!completedFold.open);assert.ok(completedFold.textContent.includes('対応済み依頼 1件'));assert.ok(completedFold.textContent.includes('対応待ちに戻す'));assert.equal(tableState('2')[0],'lo');history.pop();drawHistory();assert.ok(!endOfDayIssues().some(x=>x.includes('未提供')||x.includes('未確認注文')));
 showAdminPage('receipts');assert.ok($('history').textContent.includes('伝票ID：receipt-test'));
 assert.ok(csvCell('=1+1').includes(String.fromCharCode(39)+'=1+1')); assert.ok(endOfDayIssues().some(x=>x.includes('未終了')));
 showAdminPage('live');let head=$('history').children.flatMap(x=>x.children).flatMap(x=>x.children).find(x=>x.className==='table-tile-head');
 assert.ok(head&&head.listeners.pointerdown&&head.listeners.pointercancel);
 openTableVoid('2');const dialog=document.body.children.at(-1);assert.ok(dialog.open);assert.ok(dialog.textContent.includes('2卓の伝票を取消'));assert.ok(dialog.children.find(x=>x.textContent==='伝票を取消して空席に戻す').disabled);
 receiptRows[rid].state='closed';receiptRows[rid].lastEventId='void';assignmentRows['2'].state='closed';receiptEvents=[{id:'void',receiptId:rid,scope:'receipt',action:'cancel',reason:'テスト',actorName:'管理者',createdAt:Timestamp.fromMillis(now)}];
 assert.equal(tableState('2')[0],'empty');assert.equal(receiptOrdersFor('2',history).length,0);assert.ok(isVoidOrder(history[0]));
 drawHistory();assert.ok(!$('history').textContent.includes('提供済 1/2'));showAdminPage('receipts');assert.ok($('history').textContent.includes('取消済（空席）'));assert.ok($('history').textContent.includes('テスト'));
 assert.equal(activationIssues(d,[],[],[],[]).length,0);
 assert.ok(activationIssues(d,[{table:'2',day:d,owner:'白'}],[],[],[]).length);
 assert.ok(activationIssues(d,[],[{table:'2',checked:false,date:new Date(now).toISOString()}],[],[]).length);
 assert.ok(activationIssues(d,[],[],[{table:'2',active:true}],[]).length);
 assert.ok(activationIssues(d,[],[],[],[{table:'2',day:d,items:{'緑茶':1}}]).length);
 assert.equal(activationIssues(d,[],[{table:'2',deleted:true,checked:false,date:new Date(now).toISOString()}],[],[]).length,0);
 receiptEnabled=false;receiptFlagKnown=true;assignmentsReady=true;adminHistorySynced=true;assignmentRows={};history=[];helpRows=[];sharedExisting={};showAdminPage('live');
 assert.ok($('history').textContent.includes('電子伝票を有効化'));
 const n=writes.length;await activateReceiptMode();assert.equal(writes.length,n); // staff identity denied
 auth.currentUser={uid:'admin-test',email:'kurousagiseira@gmail.com'};await activateReceiptMode();assert.equal(writes.length,n+1);assert.equal(writes.at(-1).id,'receipt_v2');assert.equal(writes.at(-1).col,'club_kiss_config');assert.equal(writes.at(-1).fields.enabled,true);
 console.log('PASS: admin-only activation, blockers, empty-table flag write');
 for(const id of ['assignmentDialog','dialog','extraPicker'])$(id).close();
 syncModalScrollLock();
 showAppDialog($('extraPicker'));$('extraPicker').close();showAppDialog($('dialog'));syncModalScrollLock();assert.ok(modalPagePosition);$('dialog').close();syncModalScrollLock();assert.equal(modalPagePosition,null);
 showAppDialog($('assignmentDialog'));showAppDialog($('dialog'));$('dialog').close();syncModalScrollLock();assert.ok(modalPagePosition);$('assignmentDialog').close();syncModalScrollLock();assert.equal(modalPagePosition,null);
 assert.equal(window.lastScroll[0],0);assert.equal(window.lastScroll[1],123);console.log('PASS: modal scroll lock across picker/confirmation and nested dialogs');
  console.log('PASS: UI startup, legacy mode, scoped shared receipt, owner, price, no provision tracking, request response, v2 send routing, admin detail, archive');
})()
`;
globals.writes=writes;globals.mockData=mockData;Object.defineProperty(globals,"accept",{get:()=>accept,set:value=>{accept=value}});vm.runInNewContext(src,globals).catch(e=>{console.error(e);process.exitCode=1});


