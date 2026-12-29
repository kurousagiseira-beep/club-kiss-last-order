'use strict';
const assert=require('node:assert/strict');
const {checkoutBadgeSnapshot}=require('../functions/checkout-badge-count.cjs');
const row=(over={})=>({requestKind:'checkout',checked:false,...over});
function mock(orders,receipts,at=1000){
 const query={where(k,op,v){assert.deepEqual([k,op,v],['requestKind','==','checkout']);return this},select(...keys){assert.ok(keys.includes('legacyVoidId'));return this}};
 return {collection(name){if(name==='club_kiss_orders')return query;assert.equal(name,'club_kiss_receipts');return {doc:id=>({id})}},runTransaction(fn,options){assert.deepEqual(options,{readOnly:true});return fn({get(q){assert.equal(q,query);return {docs:orders.map(o=>({data:()=>o})),readTime:{toMillis:()=>at}}},getAll(...refs){assert.deepEqual(refs.pop(),{fieldMask:['state']});assert.equal(new Set(refs.map(r=>r.id)).size,refs.length);return receipts}})}};
}
(async()=>{
 const orders=[row({receiptVersion:2,receiptId:'open'}),row({pushSentAt:1}),row({receiptVersion:2,receiptId:'open',pushSentAt:2}),row({checked:true}),row({deleted:true}),row({legacyVoidId:'x'}),row({receiptVersion:2,receiptId:'closed'}),row({requestKind:'help'})];
 const receipts=[{id:'open',data:()=>({state:'open'})},{id:'closed',data:()=>({state:'closed'})}];
 assert.deepEqual(await checkoutBadgeSnapshot(mock(orders,receipts)),{pendingCount:'3',pendingCountAt:'1000'});
 assert.deepEqual(await checkoutBadgeSnapshot(mock([],[])),{pendingCount:'0',pendingCountAt:'1000'});
 await assert.rejects(()=>checkoutBadgeSnapshot(mock(orders,[])),/Incomplete/);
 await assert.rejects(()=>checkoutBadgeSnapshot(mock([],[],NaN)),/Missing/);
 console.log('PASS: fallback snapshot matches FIRST count, zero, incomplete data, timestamp validation');
})().catch(e=>{console.error(e);process.exitCode=1});
