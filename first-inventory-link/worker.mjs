// FIRST only. No receipt writes, no changes to UI, billing or SECOND.
// Standalone Cloudflare Worker. A preview is entirely read-only.
const ORDERS = 'club_kiss_orders';
const STOCK = 'inventory';
const LEDGER = 'first_inventory_link_orders_v1';
const STATE = 'first_inventory_link_state_v1';
const FIRST_PROJECT = 'zaiko-c706e';
const BATCH_SIZE = 4;
const FIRST_TABLES = new Set(['2','3','4','5','6','7','8','9','VIP1','VIP2','VIP3']);
const own = (obj, key) => Object.hasOwn(obj, key);
const int = (v, min = 0, max = Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(v) && v >= min && v <= max;
const pathId = v => typeof v === 'string' && /^[A-Za-z0-9_-]{1,180}$/.test(v);
const dateMs = v => typeof v === 'string' ? Date.parse(v) : NaN;
const iso = ms => new Date(ms).toISOString();

export function config(env) {
  const mode = env.FIRST_INVENTORY_MODE || 'off';
  if (mode === 'off') return {mode};
  if(mode==='discover'){if(env.FIREBASE_PROJECT_ID!==FIRST_PROJECT)throw Error('FIRST project required');return {mode,projectId:FIRST_PROJECT};}
  if (!['preview','active'].includes(mode)) throw Error('invalid mode');
  const c = JSON.parse(env.FIRST_INVENTORY_CONFIG || '{}');
  const start = dateMs(c.startAt), end = dateMs(c.endAt);
  if (c.floor !== 'FIRST' || c.projectId !== FIRST_PROJECT || c.projectId !== env.FIREBASE_PROJECT_ID || !pathId(c.trialId) ||
      !Number.isFinite(start) || !Number.isFinite(end) || end <= start ||
      end - start > 24*60*60*1000) throw Error('invalid FIRST pilot range');
  if (!Array.isArray(c.mappings) || !c.mappings.length || c.mappings.length > 50) throw Error('explicit product mapping required');
  const mappings = new Map(), stockNames = new Map();
  for (const m of c.mappings) {
    if (typeof m.product !== 'string' || !m.product.trim() || m.product.length > 100 ||
        typeof m.inventoryName !== 'string' || !m.inventoryName.trim() ||
        !pathId(m.inventoryId) || m.units !== 1 ||
        mappings.has(m.product)) throw Error('invalid one-bottle mapping');
    // No guessed recipe, glass, pitcher or shot deductions.
    if (/ショット|ピッチャー|グラス|飲み放題|持ち込み|カラオケ|指名料|チャージ|^テキーラ$|^コカレロ$|^ソフトドリンク$|^スラット$|^ハイボール$/.test(m.product)) throw Error('ambiguous serving unit');
    if (stockNames.has(m.inventoryId) && stockNames.get(m.inventoryId) !== m.inventoryName) throw Error('conflicting stock ID');
    stockNames.set(m.inventoryId, m.inventoryName);
    mappings.set(m.product, {inventoryId:m.inventoryId, inventoryName:m.inventoryName});
  }
  const fingerprint = JSON.stringify([...mappings].sort(([a],[b])=>a.localeCompare(b)));
  return {mode,trialId:c.trialId,projectId:c.projectId,start,end,mappings,fingerprint};
}

// Parse the EXISTING receipt representation. Missing/ambiguous rows fail safe.
// Old/other-floor/requests are never eligible, regardless of their product name.
export function orderTarget(order, cfg) {
  if (!order || order.receiptVersion !== 2 || !FIRST_TABLES.has(String(order.table)) ||
      order.requestKind || !['normal','last'].includes(order.orderKind)) return null;
  const created = dateMs(order.createdAt);
  if (!Number.isFinite(created) || created < cfg.start || created >= cfg.end) return null;
  if (!Array.isArray(order.items) || order.items.length > 100) throw Error('invalid order rows');
  const target = new Map(), seen = new Set();
  for (const row of order.items) {
    const match = typeof row === 'string' && row.match(/^(.*?)\s*[×x]\s*(\d+)$/);
    if (!match) throw Error('invalid order row');
    const name = match[1].trim(), qty = Number(match[2]);
    if (!name || seen.has(name) || !int(qty,1,999)) throw Error('invalid order quantity');
    seen.add(name);
    if (order.deleted || !cfg.mappings.has(name)) continue;
    const m = cfg.mappings.get(name), old = target.get(m.inventoryId);
    target.set(m.inventoryId, {
      inventoryId:m.inventoryId, inventoryName:m.inventoryName,
      desired:(old?.desired || 0)+qty
    });
  }
  return target;
}

// Only physical, bottle-count deductions are automated. A decrease/void is a
// review candidate; it must NEVER put served stock back automatically.
export function planOrder(order, prior, stockById, cfg) {
  const target = orderTarget(order,cfg);
  if (target === null) return {eligible:false,writes:[],rows:[]};
  if (prior && (prior.trialId !== cfg.trialId || prior.mappingFingerprint !== cfg.fingerprint))
    return {eligible:false,writes:[],rows:[],issue:'ledger belongs to another mapping or trial'};
  const oldRows = prior?.rows || [];
  const oldById = new Map(oldRows.map(x => [x.inventoryId,x]));
  const ids = new Set([...target.keys(), ...oldById.keys()]);
  const writes=[], rows=[];
  for (const id of [...ids].sort()) {
    const old = oldById.get(id);
    const want = target.get(id);
    const inventoryName = want?.inventoryName || old.inventoryName;
    const desired = want?.desired || 0;
    const debited = old?.debited || 0;
    if (!int(debited) || (old && old.inventoryName !== inventoryName)) throw Error('invalid movement ledger');
    const stock=stockById.get(id);
    let debit=0, issue=null;
    if (desired > debited) {
      // Do not silently retry an outstanding uncertain shortage: it might
      // already have been corrected manually. Explicit operator reconciliation.
      if (old?.issue) issue=old.issue;
      else if (!stock || stock.name !== inventoryName || !int(stock.quantity)) issue='stock record missing or mismatched';
      else if (stock.quantity < desired-debited) issue='insufficient recorded stock';
      else {
        debit=desired-debited;
        writes.push({id, expectedName:inventoryName, before:stock.quantity, after:stock.quantity-debit, debit});
      }
    }
    const sum=debited+debit;
    rows.push({inventoryId:id,inventoryName,desired,debited:sum,
      returnReview: Math.max(0,sum-desired), issue});
  }
  return {eligible:true,writes,rows};
}

// All reads in the same Firestore transaction as stock and journal updates.
// Concurrent stocktakes/orders are retried by the Firestore REST adapter.
async function applyOrder(db, id, cfg) {
  return db.transaction(async tx => {
    const [order,prior] = await tx.many([[ORDERS,id],[LEDGER,id]]);
    const target = orderTarget(order,cfg);
    if (target===null) return {eligible:false,writes:[],rows:[]};
    if (prior && (prior.trialId!==cfg.trialId || prior.mappingFingerprint!==cfg.fingerprint)) {
      return {eligible:false,writes:[],rows:[],issue:'previous pilot ledger'};
    }
    const ids = [...new Set([...target.keys(), ...(prior?.rows||[]).map(r=>r.inventoryId)])];
    if (!ids.length) return {eligible:true,writes:[],rows:[]};
    const stockRows = await tx.many(ids.map(stockId=>[STOCK,stockId]));
    const current = new Map(ids.map((stockId,i)=>[stockId,stockRows[i]]));
    const p = planOrder(order,prior,current,cfg);
    if (cfg.mode==='active') {
      for (const w of p.writes) tx.update(STOCK,w.id,{quantity:w.after},['updatedAt']);
      if (!prior || JSON.stringify(prior.rows)!==JSON.stringify(p.rows)) {
        tx.set(LEDGER,id,{floor:'FIRST',trialId:cfg.trialId,mappingFingerprint:cfg.fingerprint,rows:p.rows},['updatedAt']);
      }
    }
    return p;
  }, cfg.mode==='preview');
}

export async function sweep(db, cfg, now=Date.now()) {
  if (cfg.mode==='off' || now<cfg.start || now>=cfg.end+15*60*1000) return {mode:cfg.mode,skipped:true};
  const upper=Math.min(now,cfg.end);
  if (upper<=cfg.start) return {mode:cfg.mode,skipped:true};
  const verify=s=>{
    if(s && (s.floor!=='FIRST' || s.fingerprint!==cfg.fingerprint || s.start!==cfg.start || s.end!==cfg.end))
      throw Error('pilot configuration changed; no stock writes');
  };
  let state=await db.get(STATE,cfg.trialId);
  verify(state);
  let pending=state?.pending || [];
  let pendingUpper=state?.pendingUpper || 0;
  if(cfg.mode==='preview' || !pending.length){
    // Two-minute overlap; journal makes repeated records harmless.
    const from=cfg.mode==='active' && state && int(state.cursor) ? Math.max(cfg.start,state.cursor-120000) : cfg.start;
    if (from>=upper) return {mode:cfg.mode,skipped:true};
    const entries=[...new Set([
      ...await db.orderIds('createdAt',from,upper),
      ...await db.orderIds('updatedAt',from,upper)
    ])];
    if(entries.length>500) throw Error('pilot scan too large; no stock writes');
    pending=entries; pendingUpper=upper;
    if(cfg.mode==='active'){
      // Persist the work queue before any stock updates. Only replace a queue
      // if the cursor still matches this scan; overlapping invocations reuse it.
      const observedCursor=state?.cursor??cfg.start;
      const claimed=await db.transaction(async tx=>{
        const s=await tx.get(STATE,cfg.trialId);
        verify(s);
        if(s?.pending?.length || (s?.cursor??cfg.start)!==observedCursor)return {pending:s?.pending||[],pendingUpper:s?.pendingUpper||0};
        const next={floor:'FIRST',fingerprint:cfg.fingerprint,start:cfg.start,end:cfg.end,
          cursor:entries.length?observedCursor:upper,pending:entries,pendingUpper:upper};
        tx.set(STATE,cfg.trialId,next,['updatedAt']);
        return next;
      });
      pending=claimed.pending;pendingUpper=claimed.pendingUpper;
    }
  }
  const batch=pending.slice(0,BATCH_SIZE);
  const totals={mode:cfg.mode,orders:batch.length,pending:pending.length-batch.length,products:Object.create(null),review:0,blocked:0};
  for(const id of batch){
    const p=await applyOrder(db,id,cfg);
    if(p.issue)totals.blocked++;
    for(const w of p.writes)totals.products[w.expectedName]=(totals.products[w.expectedName]||0)+w.debit;
    for(const row of p.rows){
      if(row.returnReview>0)totals.review++;
      if(row.issue)totals.blocked++;
    }
  }
  if(cfg.mode==='active' && batch.length)await db.transaction(async tx=>{
    const s=await tx.get(STATE,cfg.trialId);
    verify(s);
    // If another invocation already advanced the queue, never resurrect it.
    if(!s || s.pendingUpper!==pendingUpper)return;
    const rest=(s.pending||[]).filter(id=>!batch.includes(id));
    tx.update(STATE,cfg.trialId,{pending:rest,cursor:rest.length?s.cursor:Math.max(s.cursor,pendingUpper)},['updatedAt']);
  });
  return totals;
}

// Minimal authenticated Firestore REST adapter. No client permissions needed.
// The existing Firebase project ID and a service-account secret are mandatory.
// Never include them in this repository.
let tokenCache;
async function serviceToken(env) {
  const sa=JSON.parse(env.GOOGLE_SERVICE_ACCOUNT_JSON || '{}');
  if (sa.project_id!==env.FIREBASE_PROJECT_ID || !sa.client_email || !sa.private_key) throw Error('service account not configured');
  const now=Math.floor(Date.now()/1000);
  if(tokenCache?.email===sa.client_email && tokenCache.exp>now+120) return tokenCache.token;
  const base64url=u=>btoa(String.fromCharCode(...u)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
  const enc=v=>base64url(new TextEncoder().encode(JSON.stringify(v)));
  const jwt=enc({alg:'RS256',typ:'JWT'})+'.'+enc({iss:sa.client_email,scope:'https://www.googleapis.com/auth/datastore',aud:'https://oauth2.googleapis.com/token',iat:now,exp:now+3600});
  const pem=sa.private_key.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g,'');
  const key=await crypto.subtle.importKey('pkcs8',Uint8Array.from(atob(pem),x=>x.charCodeAt(0)),{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['sign']);
  const sig=await crypto.subtle.sign('RSASSA-PKCS1-v1_5',key,new TextEncoder().encode(jwt));
  const res=await fetch('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion:jwt+'.'+base64url(new Uint8Array(sig))})});
  if(!res.ok) throw Error('service authentication failed');
  const j=await res.json();
  tokenCache={email:sa.client_email,exp:now+Number(j.expires_in),token:j.access_token};
  return j.access_token;
}
function decode(v) {
  if ('nullValue' in v) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(decode);
  if ('mapValue' in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k,x])=>[k,decode(x)]));
  return undefined;
}
function encode(v) {
  if(v===null) return {nullValue:null};
  if(typeof v==='string') return {stringValue:v};
  if(typeof v==='boolean') return {booleanValue:v};
  if(int(v,Number.MIN_SAFE_INTEGER)) return {integerValue:String(v)};
  if(Array.isArray(v)) return {arrayValue:{values:v.map(encode)}};
  if(typeof v==='object' && v!==null) return {mapValue:{fields:encodeFields(v)}};
  throw Error('unsupported data');
}
const encodeFields = obj=>Object.fromEntries(Object.entries(obj).map(([k,v])=>[k,encode(v)]));
const decodeFields = obj=>Object.fromEntries(Object.entries(obj||{}).map(([k,v])=>[k,decode(v)]));

export function restDb(project,token,request=fetch) {
  const root='projects/'+project+'/databases/(default)/documents';
  const url='https://firestore.googleapis.com/v1/'+root;
  const name=(col,id)=>{if(!pathId(id))throw Error('invalid document id');return root+'/'+col+'/'+id};
  async function call(suffix,body){
    const r=await request(url+suffix,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)});
    const j=await r.json();
    if(!r.ok)throw Object.assign(Error('Firestore request failed'),{code:j?.error?.status||'REMOTE_ERROR'});
    return j;
  }
  async function getMany(pairs,transaction){
    if(!pairs.length)return [];
    const names=pairs.map(([col,id])=>name(col,id));
    const rows=await call(':batchGet',{documents:[...new Set(names)],...(transaction?{transaction}:{})});
    const map=new Map(rows.filter(row=>row.found||row.missing).map(row=>[row.found?.name||row.missing,row.found?decodeFields(row.found.fields):null]));
    return names.map(n=>{if(!map.has(n))throw Error('Firestore read incomplete');return map.get(n);});
  }
  async function get(col,id,transaction){return (await getMany([[col,id]],transaction))[0];}
  async function transaction(fn,readOnly=false){
    for(let attempt=0;attempt<4;attempt++){
      const {transaction:t}=await call(':beginTransaction',{options:readOnly?{readOnly:{}}:{readWrite:{}}});
      let committed=false;
      const writes=[];
      function add(col,id,obj,transforms,update){
        if(readOnly)throw Error('preview must not write');
        writes.push({update:{name:name(col,id),fields:encodeFields(obj)},
          ...(update?{updateMask:{fieldPaths:Object.keys(obj)},currentDocument:{exists:true}}:{}),
          ...(transforms?.length?{updateTransforms:transforms.map(fieldPath=>({fieldPath,setToServerValue:'REQUEST_TIME'}))}:{})});
      }
      try{
        const result=await fn({get:(c,i)=>get(c,i,t),many:pairs=>getMany(pairs,t),set:(c,i,o,s)=>add(c,i,o,s,false),update:(c,i,o,s)=>add(c,i,o,s,true)});
        if(!readOnly && writes.length){await call(':commit',{transaction:t,writes});committed=true;}
        return result;
      }catch(e){if(e.code==='ABORTED'&&attempt<3)continue;throw e;}
      finally{if(!committed)await call(':rollback',{transaction:t}).catch(()=>{});}
    }
  }
  async function orderIds(field,from,to) {
    if(!['createdAt','updatedAt'].includes(field))throw Error('invalid cursor field');
    const ids=[];
    let cursor;
    for(let i=0;i<6;i++){
      const filter={compositeFilter:{op:'AND',filters:[
        {fieldFilter:{field:{fieldPath:field},op:'GREATER_THAN_OR_EQUAL',value:{timestampValue:iso(from)}}},
        {fieldFilter:{field:{fieldPath:field},op:'LESS_THAN',value:{timestampValue:iso(to)}}}
      ]}};
      const result=await call(':runQuery',{structuredQuery:{from:[{collectionId:ORDERS}],where:filter,orderBy:[{field:{fieldPath:field},direction:'ASCENDING'},{field:{fieldPath:'__name__'},direction:'ASCENDING'}],limit:100,...(cursor?{startAt:cursor}:{})}});
      const docs=result.filter(r=>r.document).map(r=>r.document);
      for(const doc of docs)ids.push(doc.name.split('/').pop());
      if(docs.length<100)return ids;
      const last=docs.at(-1);
      if(!last.fields[field]?.timestampValue)throw Error('invalid cursor');
      cursor={values:[last.fields[field],{referenceValue:last.name}],before:false};
    }
    throw Error('pilot scan exceeds limit; no stock writes');
  }
  async function catalogue(){
    const inventory=[];
    let cursor;
    for(let i=0;i<6;i++){
      const result=await call(':runQuery',{structuredQuery:{from:[{collectionId:STOCK}],orderBy:[{field:{fieldPath:'__name__'},direction:'ASCENDING'}],
        select:{fields:[{fieldPath:'name'}]},limit:100,...(cursor?{startAt:cursor}:{})}});
      const docs=result.filter(x=>x.document).map(x=>x.document);
      for(const d of docs)inventory.push({id:d.name.split('/').pop(),name:d.fields?.name?.stringValue||''});
      if(docs.length<100){
        const products=await get('club_kiss_config','products');
        const menu=Array.isArray(products?.items)?products.items.filter(x=>typeof x==='string'):[];
        return {menu,inventory};
      }
      cursor={values:[{referenceValue:docs.at(-1).name}],before:false};
    }
    throw Error('catalogue size exceeds pilot limit');
  }
  return {get,transaction,orderIds,catalogue};
}
export default {
  async fetch(){return new Response('FIRST inventory connector (no public operations)',{status:200});},
  async scheduled(_event,env){
    const cfg=config(env);
    if(cfg.mode==='off')return;
    if(cfg.mode!=='discover' && (Date.now()>=cfg.end+15*60*1000||Date.now()<cfg.start))return;
    const db=restDb(cfg.projectId,await serviceToken(env));
    if(cfg.mode==='discover'){
      // Read-only catalogue inspection inside the owner's Cloudflare logs.
      // No orders, staff, money or customer data are included.
      console.log('FIRST_CATALOGUE',JSON.stringify(await db.catalogue()));
      return;
    }
    // Log only aggregated product quantities, never customer/order/account data.
    console.log('FIRST_INVENTORY',JSON.stringify(await sweep(db,cfg)));
  }
};
