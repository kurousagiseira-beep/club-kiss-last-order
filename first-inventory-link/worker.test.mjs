import test from 'node:test';
import assert from 'node:assert/strict';
import {config,orderTarget,planOrder,sweep,restDb} from './worker.mjs';
const start=Date.parse('2026-12-25T10:00:00Z'), end=start+86400000;
const ts=n=>new Date(n).toISOString();
const settings={floor:'FIRST',projectId:'zaiko-c706e',trialId:'test-01',startAt:ts(start),endAt:ts(end),
  mappings:[
    {product:'アンジュエール 白',inventoryId:'white',inventoryName:'アンジュエール 白',units:1},
    {product:'アン白',inventoryId:'white',inventoryName:'アンジュエール 白',units:1},
    {product:'アサヒ瓶ビール',inventoryId:'beer',inventoryName:'アサヒ瓶ビール',units:1}
  ]};
const cfg=(mode='active',obj=settings)=>config({FIREBASE_PROJECT_ID:'zaiko-c706e',FIRST_INVENTORY_MODE:mode,FIRST_INVENTORY_CONFIG:JSON.stringify(obj)});
const O='club_kiss_orders', I='inventory', L='first_inventory_link_orders_v1', S='first_inventory_link_state_v1';
const row=(items,extra={})=>({receiptVersion:2,table:'2',orderKind:'normal',createdAt:ts(start+1000),items,...extra});
function fake() {
  let data=new Map(), transactionTail=Promise.resolve();
  const clone=x=>x===undefined?undefined:structuredClone(x);
  const key=(col,id)=>col+'/'+id;
  const set=(col,id,v)=>data.set(key(col,id),clone(v));
  const get=(col,id)=>clone(data.get(key(col,id)));
  function transaction(fn,readOnly=false){
    const result=transactionTail.then(async()=>{
      const draft=new Map([...data].map(([k,v])=>[k,clone(v)]));
      const tx={
        get:(c,i)=>clone(draft.get(key(c,i))),
        many:p=>p.map(([c,i])=>clone(draft.get(key(c,i)))),
        set(c,i,v){assert(!readOnly);draft.set(key(c,i),clone(v));},
        update(c,i,v){assert(!readOnly);assert(draft.has(key(c,i)));draft.set(key(c,i),{...draft.get(key(c,i)),...clone(v)});}
      };
      const r=await fn(tx);if(!readOnly)data=draft;return r;
    });
    transactionTail=result.catch(()=>{});
    return result;
  }
  return {get,set,transaction,orderIds(field,from,to){
    return [...data].filter(([k,v])=>k.startsWith(O+'/')&&Date.parse(v[field])>=from&&Date.parse(v[field])<to).map(([k])=>k.split('/')[1]);
  }};
}
function base(){
  const db=fake();
  db.set(I,'white',{name:'アンジュエール 白',quantity:10,caseSize:6,pendingOrder:{count:2},orderHold:true});
  db.set(I,'beer',{name:'アサヒ瓶ビール',quantity:12,minQuantity:5});
  return db;
}
test('off by default; reject SECOND, unconfirmed product units and conflicting mappings',()=>{
  assert.equal(config({}).mode,'off');
  assert.throws(()=>cfg('active',{...settings,floor:'SECOND'}));
  assert.throws(()=>cfg('active',{...settings,projectId:'second'}));
  assert.throws(()=>cfg('active',{...settings,mappings:[{product:'ピッチャー',inventoryId:'bad',inventoryName:'水',units:1}]}));
  assert.throws(()=>cfg('active',{...settings,mappings:[{product:'瓶ビール',inventoryId:'beer',inventoryName:'ビール',units:2}]}));
});
test('normal and last orders, exact stock-only deduction; skip shots, service requests, old/unknown orders',async()=>{
  const db=base();
  db.set(O,'a',row(['アンジュエール 白 × 2','テキーラ × 5']));
  db.set(O,'b',row(['アサヒ瓶ビール × 3'],{orderKind:'last'}));
  db.set(O,'c',row(['アンジュエール 白 × 9'],{requestKind:'help'}));
  db.set(O,'d',row(['アンジュエール 白 × 9'],{createdAt:ts(start-1)}));
  db.set(O,'e',row(['アンジュエール 白 × 9'],{table:'1'}));
  db.set(O,'f',row(['アンジュエール 白 × 9'],{receiptVersion:1}));
  let p=await sweep(db,cfg(),start+30000);
  assert.equal(db.get(I,'white').quantity,8);
  assert.equal(db.get(I,'beer').quantity,9);
  assert.deepEqual(db.get(I,'white').pendingOrder,{count:2});
  assert.equal(db.get(I,'white').caseSize,6);
  assert.equal(db.get(I,'white').orderHold,true);
  assert.deepEqual(db.get(O,'a'),row(['アンジュエール 白 × 2','テキーラ × 5']));
  await sweep(db,cfg(),start+60000);
  await sweep(db,cfg(),start+90000);
  assert.equal(db.get(I,'white').quantity,8);
  assert.equal(db.get(L,'d'),undefined);
  assert.equal(db.get(L,'c'),undefined);
  assert.equal(db.get(L,'e'),undefined);
  assert.equal(db.get(L,'f'),undefined);
});
test('preview makes no stock, state, or ledger writes',async()=>{
  const db=base();db.set(O,'a',row(['アンジュエール 白 × 2']));
  const p=await sweep(db,cfg('preview'),start+10000);
  assert.equal(p.products['アンジュエール 白'],2);
  assert.equal(db.get(I,'white').quantity,10);
  assert.equal(db.get(L,'a'),undefined);
  assert.equal(db.get(S,'test-01'),undefined);
});
test('quantity increases and duplicate/concurrent sweeps do not double-debit',async()=>{
  const db=base();db.set(O,'a',row(['アンジュエール 白 × 2']));
  await Promise.all([sweep(db,cfg(),start+10000),sweep(db,cfg(),start+10000)]);
  assert.equal(db.get(I,'white').quantity,8);
  db.set(O,'a',row(['アンジュエール 白 × 4'],{updatedAt:ts(start+20000)}));
  await sweep(db,cfg(),start+30000);
  await sweep(db,cfg(),start+40000);
  assert.equal(db.get(I,'white').quantity,6);
  assert.equal(db.get(L,'a').rows[0].debited,4);
});
test('cancellation/decrease never invents returned bottles; a review remains',async()=>{
  const db=base();db.set(O,'a',row(['アンジュエール 白 × 4']));
  await sweep(db,cfg(),start+10000);
  db.set(O,'a',row(['アンジュエール 白 × 2'],{updatedAt:ts(start+20000),served:{'アンジュエール 白':2}}));
  await sweep(db,cfg(),start+30000);
  assert.equal(db.get(I,'white').quantity,6);
  assert.equal(db.get(L,'a').rows[0].returnReview,2);
  db.set(O,'a',row(['アンジュエール 白 × 3'],{updatedAt:ts(start+40000)}));
  await sweep(db,cfg(),start+50000);
  assert.equal(db.get(I,'white').quantity,6);
  db.set(O,'a',row([],{deleted:true,updatedAt:ts(start+60000)}));
  await sweep(db,cfg(),start+70000);
  assert.equal(db.get(I,'white').quantity,6);
  assert.equal(db.get(L,'a').rows[0].returnReview,4);
});
test('out-of-stock, absent or wrongly named records never subtract or create inventory',async()=>{
  const db=base();
  db.set(I,'white',{name:'wrong sku',quantity:10});
  db.set(I,'beer',{name:'アサヒ瓶ビール',quantity:1});
  db.set(O,'a',row(['アンジュエール 白 × 2','アサヒ瓶ビール × 3']));
  await sweep(db,cfg(),start+10000);
  assert.equal(db.get(I,'white').quantity,10);
  assert.equal(db.get(I,'beer').quantity,1);
  assert.equal(db.get(L,'a').rows.filter(r=>r.issue).length,2);
  db.set(I,'beer',{name:'アサヒ瓶ビール',quantity:6});
  await sweep(db,cfg(),start+20000);
  assert.equal(db.get(I,'beer').quantity,6);
});
test('two menu aliases sharing one inventory ID aggregate safely',()=>{
  const p=planOrder(row(['アンジュエール 白 × 2','アン白 × 2']),null,new Map([['white',{name:'アンジュエール 白',quantity:5}]]),cfg());
  assert.equal(p.writes.length,1);
  assert.equal(p.writes[0].after,1);
});
test('queue makes progress under bursts and survives duplicate passes',async()=>{
  const db=base();
  db.set(I,'white',{name:'アンジュエール 白',quantity:50});
  for(let n=0;n<9;n++)db.set(O,'o'+n,row(['アンジュエール 白 × 1']));
  await sweep(db,cfg(),start+10000);
  assert.equal(db.get(I,'white').quantity,46);
  assert.equal(db.get(S,'test-01').pending.length,5);
  await sweep(db,cfg(),start+20000);
  await sweep(db,cfg(),start+30000);
  assert.equal(db.get(I,'white').quantity,41);
  assert.equal(db.get(S,'test-01').pending.length,0);
  await sweep(db,cfg(),start+40000);
  assert.equal(db.get(I,'white').quantity,41);
});
test('changing the mapping in an active pilot is rejected before any writes',async()=>{
  const db=base();db.set(O,'a',row(['アンジュエール 白 × 2']));
  await sweep(db,cfg(),start+10000);
  const revised={...settings,mappings:settings.mappings.slice(1)};
  await assert.rejects(sweep(db,cfg('active',revised),start+20000),/configuration changed/);
  assert.equal(db.get(I,'white').quantity,8);
});
test('REST writes update only stock quantity plus timestamp; no receipt overwrite',async()=>{
  const calls=[];
  const request=async(url,opts)=>{
    const j=JSON.parse(opts.body);calls.push({url,j});
    if(url.endsWith(':beginTransaction'))return {ok:true,json:async()=>({transaction:'trx'})};
    if(url.endsWith(':batchGet'))return {ok:true,json:async()=>j.documents.map(name=>({found:{name,fields:{name:{stringValue:'アンジュエール 白'},quantity:{integerValue:'10'}}}}))};
    if(url.endsWith(':commit'))return {ok:true,json:async()=>({})};
    throw Error('unexpected endpoint');
  };
  const db=restDb('zaiko-c706e','test-token',request);
  await db.transaction(async tx=>{const [stock]=await tx.many([[I,'white']]);assert.equal(stock.quantity,10);tx.update(I,'white',{quantity:8},['updatedAt']);});
  const w=calls.find(x=>x.url.endsWith(':commit')).j.writes[0];
  assert.deepEqual(w.updateMask.fieldPaths,['quantity']);
  assert.deepEqual(w.updateTransforms,[{fieldPath:'updatedAt',setToServerValue:'REQUEST_TIME'}]);
  assert(w.update.name.endsWith('/inventory/white'));
});
