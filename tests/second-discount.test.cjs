const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require('node:path').join(__dirname,'../second-demo/index.html'),'utf8');
const sql = fs.readFileSync(require('node:path').join(__dirname,'../second-demo/discount.sql'),'utf8');
const extract = (start,end) => source.slice(source.indexOf(start),source.indexOf(end,source.indexOf(start)+start.length));
const ctx={Date,Number,Math,String,Array,console,round:n=>Math.ceil(n*132/100000)*1000, yen:n=>n.toLocaleString('ja-JP')+'円',reportTitle:()=>'',reportGuests:()=>''};
vm.createContext(ctx);
vm.runInContext(extract('function isExtra(b)','function canEditBasic(b)') + extract('function total(t,b)','function applyCloud(snapshot)') + extract(' function receiptDetail(h)',' let activeDetail=null'),ctx);
const normal={plan:'normal',guests:1,noms:1,items:[{name:'ピッチャー',qty:1,price:1000},{name:'キープボトル',qty:1,price:10000}]};
const gross=ctx.total('7',normal).total;
assert.equal(gross,22000);
for(const [raw,payment,valid,amount,fee,charge] of [
 ['2000','現金',true,20000,0,20000], ['2000','カード',true,20000,2000,22000],
 ['2000','未収',true,20000,0,20000], ['0','現金',true,22000,0,22000],
 ['','現金',true,22000,0,22000], ['2001','カード',true,19999,2000,21999],
 ['22000','現金',true,0,0,0], ['22001','現金',false,22000,0,22000],
 ['-1','現金',false,22000,0,22000], ['1.5','現金',false,22000,0,22000],
 ['1e3','現金',false,22000,0,22000], ['9999999999999999999','現金',false,22000,0,22000]
]){
 const c=ctx.checkoutAmounts(gross,raw,payment);
 assert.equal(c.valid,valid,raw); assert.equal(c.amount,amount,raw);assert.equal(c.fee,fee,raw);assert.equal(c.charge,charge,raw);
}
const free={plan:'free',guests:1,noms:0,freePrice:5000,started:1,stopped:7200000,items:[]};
assert.equal(ctx.total('1',free).total,10000);
const hist=ctx.receiptDetail({bill:{...normal,fee:2000},total:20000,discount:2000,discountGross:22000,payment:'カード'});
const lines=hist.sections[2].lines;
assert.equal(lines.find(x=>x.label==='割引前会計額').value,'22,000円');
assert.equal(lines.find(x=>x.label==='割引').value,'−2,000円');
assert.equal(lines.find(x=>x.label==='確定会計額').value,'20,000円');
assert.equal(lines.find(x=>x.label==='カード請求額').value,'22,000円');
assert.equal(hist.notes.length,0);
const freeHist=ctx.receiptDetail({bill:free,total:8000,discount:2000,discountGross:10000,payment:'現金'});
assert.ok(freeHist.sections[0].lines.some(x=>x.label.includes('2時間')));
const oldHist=ctx.receiptDetail({bill:normal,total:22000,payment:'現金'});
assert.ok(!oldHist.sections[2].lines.some(x=>x.label==='割引'));
assert.equal(oldHist.notes.length,0);
assert.match(sql,/p_discount > gross_total/);assert.match(sql,/final_total := gross_total - p_discount/);assert.match(sql,/total = final_total,\s+discount_amount = p_discount/);
assert.match(sql,/OLD.status = 'closed' AND NEW.status = 'open'/);
assert.match(source,/h.discount>0\?'second_close_receipt_discount':'second_close_receipt_v2'/);
assert.match(source,/discountReady=!error&&data===true/);
console.log('SECOND discount: amount, invalid input, fee, history, free plan, old receipts, RPC wiring passed');
