// Goszakup proxy: fixed read-only operations, checked variables, the server token, errors and caching.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const {pathToFileURL} = require('node:url');

const ORIGIN = 'https://suzu.kz';
const BIN = '201040000013';

async function start(options={}) {
  const {createProxy} = await import(pathToFileURL(path.join(__dirname,'../scripts/esf-proxy.mjs')).href);
  const logs=[], upstream=[];
  let clock=1_000_000;
  const fetchImpl = async (url, init={}) => {
    if (url.endsWith('/auth/v1/user')) return init.headers.Authorization==='Bearer good' ? {status:200,json:async()=>({id:'user-1'})} : {status:401,json:async()=>({})};
    upstream.push({url, method:init.method??'GET', auth:init.headers.Authorization, body:init.body});
    if (options.upstreamStatus) return {status:options.upstreamStatus,text:async()=>'{}'};
    if (options.down) throw new TypeError('fetch failed');
    if (url.includes('/v2/refs/')) return {status:200,text:async()=>JSON.stringify({total:2,items:[{id:220,name_ru:'Опубликован (прием заявок)'},{id:360,name_ru:'Победитель'}]})};
    return {status:200,text:async()=>JSON.stringify({data:{Contract:[{id:1}]}})};
  };
  const handle = createProxy({allowedOrigin:ORIGIN,supabaseUrl:'http://supabase',anonKey:'anon',fetch:fetchImpl,log:e=>logs.push(e),now:()=>clock,
    goszakupToken:options.token===undefined?'gz-secret':options.token,goszakupUrl:'https://ows.test'});
  const server = http.createServer((req,res)=>{ handle(req,res); });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const base=`http://127.0.0.1:${server.address().port}`;
  const call=(body,{method='POST',token='good',origin=ORIGIN,url='/goszakup'}={})=>fetch(base+url,{method,body:method==='POST'?(typeof body==='string'?body:JSON.stringify(body)):undefined,
    headers:{...(token?{Authorization:'Bearer '+token}:{}),...(origin?{Origin:origin}:{}),'Content-Type':'application/json'}});
  return {call,logs,upstream,close:()=>new Promise(r=>server.close(r)),tick:ms=>{clock+=ms;}};
}

test('goszakup proxy runs fixed queries with the server token and the app session check',async()=>{
  const p=await start();
  try {
    const pre=await p.call(null,{method:'OPTIONS'});
    assert.equal(pre.status,204); assert.equal(pre.headers.get('access-control-allow-origin'),ORIGIN);
    const r=await p.call({op:'contracts',variables:{biin:BIN,after:500}});
    assert.equal(r.status,200);
    assert.deepEqual(await r.json(),{data:{Contract:[{id:1}]}});
    assert.equal(r.headers.get('content-type'),'application/json; charset=utf-8');
    const sent=p.upstream[0];
    assert.equal(sent.url,'https://ows.test/v3/graphql'); assert.equal(sent.method,'POST'); assert.equal(sent.auth,'Bearer gz-secret');
    const body=JSON.parse(sent.body);
    assert.match(body.query,/^query\(\$filter: ContractFiltersInput, \$after: Int\) \{ Contract\(filter: \$filter, limit: 100/);
    assert.deepEqual(body.variables,{filter:{supplierBiin:BIN},after:500});
    // Lots: text search and statuses; counterparty: three registries in one query.
    await p.call({op:'lots',variables:{text:'  бумага  ',statuses:[220,230]}});
    assert.deepEqual(JSON.parse(p.upstream[1].body).variables,{filter:{nameDescriptionRu:'бумага',refLotStatusId:[220,230]}});
    await p.call({op:'counterparty',variables:{biin:BIN}});
    const check=JSON.parse(p.upstream[2].body);
    assert.match(check.query,/byBin: Subjects/); assert.match(check.query,/Rnu\(filter: \$rnu/);
    assert.deepEqual(check.variables,{bin:{bin:BIN},iin:{iin:BIN},rnu:{supplierBiin:BIN}});
    // Logs: operation names only, no BIN or token.
    assert.deepEqual(p.logs.map(l=>l.operation),['contracts','lots','counterparty']);
    assert.equal(JSON.stringify(p.logs).includes(BIN)||JSON.stringify(p.logs).includes('gz-secret'),false);
  } finally { await p.close(); }
});

test('goszakup proxy rejects arbitrary GraphQL, bad variables, foreign origins and missing sessions',async()=>{
  const p=await start();
  try {
    const bad=async (body,status=400)=>{ const r=await p.call(body); assert.equal(r.status,status,JSON.stringify(body)); return (await r.json()).error; };
    assert.equal(await bad({query:'{ Contract { id } }'}),'Операция не разрешена');
    assert.equal(await bad({op:'mutation'}),'Операция не разрешена');
    assert.equal(await bad({op:'contracts',variables:{biin:'12345'}}),'БИН/ИИН — 12 цифр');
    assert.equal(await bad({op:'contracts',variables:{biin:BIN,after:-1}}),'Неверная страница');
    assert.equal(await bad({op:'contracts',variables:{biin:{$ne:1}}}),'БИН/ИИН — 12 цифр');
    assert.equal(await bad({op:'lots',variables:{text:'a'}}),'Запрос для поиска — от 2 до 100 символов');
    assert.equal(await bad({op:'lots',variables:{text:'бумага',statuses:['1']}}),'Неверные статусы');
    assert.equal(await bad({op:'ref',variables:{name:'ref_kato'}}),'Неизвестный справочник');
    assert.equal(await bad('not json'),'Неверный запрос');
    assert.equal((await p.call('x'.repeat(17*1024))).status,413);
    assert.equal((await p.call({op:'contracts',variables:{biin:BIN}},{origin:'https://evil.example'})).status,403);
    assert.equal((await p.call({op:'contracts',variables:{biin:BIN}},{token:''})).status,401);
    assert.equal((await p.call({op:'contracts',variables:{biin:BIN}},{token:'bad'})).status,401);
    assert.equal((await p.call(null,{method:'GET'})).status,405);
    assert.equal((await p.call({op:'contracts'},{url:'/goszakup/v3/graphql'})).status,404);
    assert.equal(p.upstream.length,0);
    assert.ok(p.logs.every(l=>['invalid','contracts','lots','ref'].includes(l.operation)));
  } finally { await p.close(); }
});

test('goszakup proxy explains a missing or rejected token and upstream failures; references are cached for a day',async()=>{
  const none=await start({token:''});
  try { const r=await none.call({op:'contracts',variables:{biin:BIN}}); assert.equal(r.status,503); assert.match((await r.json()).error,/нет токена Минфина/); assert.equal(none.upstream.length,0); } finally { await none.close(); }
  const rejected=await start({upstreamStatus:401});
  try { const r=await rejected.call({op:'contracts',variables:{biin:BIN}}); assert.equal(r.status,502); assert.match((await r.json()).error,/не принял токен/); } finally { await rejected.close(); }
  const down=await start({down:true});
  try { const r=await down.call({op:'contracts',variables:{biin:BIN}}); assert.equal(r.status,502); assert.match((await r.json()).error,/недоступен/); } finally { await down.close(); }
  const p=await start();
  try {
    const first=await p.call({op:'ref',variables:{name:'ref_lots_status'}});
    assert.equal(first.status,200); assert.equal((await first.json()).items.length,2);
    assert.equal(p.upstream[0].url,'https://ows.test/v2/refs/ref_lots_status'); assert.equal(p.upstream[0].method,'GET');
    await p.call({op:'ref',variables:{name:'ref_lots_status'}});
    assert.equal(p.upstream.length,1);
    p.tick(25*3600_000);
    await p.call({op:'ref',variables:{name:'ref_lots_status'}});
    assert.equal(p.upstream.length,2);
  } finally { await p.close(); }
});
