// Staged calculator; rows must be explicitly reconciled before final checkout.
export function calculateInvoice({table,plan,guests,nominations,companions=0,existing,extra}){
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
export function buildInvoiceSnapshot(record,existing,extra){
 if(!record?.visitId||record.state!=='open')throw Error('営業中の会計を確認してください');
 const copy=rows=>{if(!Array.isArray(rows)||rows.length>200)throw Error('商品明細を確認してください');return rows.map(r=>{if(typeof r.p!=='string'||!r.p.trim()||r.p.length>200)throw Error('商品名が不正です');return {p:r.p,n:r.n,price:r.price}})};
 const a=copy(existing),b=copy(extra);
 const conditions={table:record.table,plan:record.plan,guests:record.guests,nominations:record.nominations,companions:record.companions??0};
 return {version:1,visitId:record.visitId,businessDay:record.day,revision:record.revision,...conditions,existing:a,extra:b,...calculateInvoice({...conditions,existing:a,extra:b})};
}

 // Only server-confirmed visit orders may be passed here. Legacy orders require reconciliation.
export function reviewedOrderRows(record,orders){
 if(!record?.visitId||!Array.isArray(orders))throw Error('注文情報を確認してください');
 const ids=new Set(),rows=[];
 for(const o of orders){
 if(o.deleted||o.requestKind)continue;
 if(o.visitId!==record.visitId||o.businessDay!==record.day||typeof o.id!=='string'||!o.id||ids.has(o.id)||!Array.isArray(o.items)||!o.unitPrices)throw Error('注文の来店ID・単価を確認してください');
 ids.add(o.id);
 let subtotal=0;
 for(const item of o.items){const m=typeof item==='string'&&item.match(/^(.*?)\s*[×x]\s*(\d+)$/);if(!m)throw Error('注文明細が不正です');const p=m[1].trim(),n=Number(m[2]),price=o.unitPrices[p];if(!p||!Number.isSafeInteger(n)||n<1||!Number.isSafeInteger(price)||price<0)throw Error('注文単価・数量が不正です');subtotal+=n*price;if(!Number.isSafeInteger(subtotal))throw Error('注文金額が大きすぎます');rows.push({p,n,price});}
 if(subtotal!==o.subtotal)throw Error('注文小計が一致しません');
 }
 return rows;
}
