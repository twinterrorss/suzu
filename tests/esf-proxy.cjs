// IS ESF proxy: origin and token checks, allowed operations, limits, forwarding and logging.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const {pathToFileURL} = require('node:url');

const ORIGIN = 'https://suzu.kz';
const envelope = op => `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:esf="esf"><soapenv:Body><esf:${op}><iin>123456789011</iin></esf:${op}></soapenv:Body></soapenv:Envelope>`;

async function start(options={}) {
  const {createProxy} = await import(pathToFileURL(path.join(__dirname,'../scripts/esf-proxy.mjs')).href);
  const logs=[], upstream=[], auth=[];
  let clock=1_000_000;
  const fetchImpl = async (url, init={}) => {
    if (url.endsWith('/auth/v1/user')) { auth.push(init.headers.Authorization);
      return init.headers.Authorization==='Bearer good' ? {status:200,json:async()=>({id:'user-1'})} : {status:401,json:async()=>({})}; }
    upstream.push([url, init.body]);
    if (options.hang) return new Promise((_,reject)=>init.signal.addEventListener('abort',()=>reject(new Error('aborted'))));
    if (options.down) throw new TypeError('fetch failed');
    return {status:200,text:async()=>'<soap:Envelope>ok</soap:Envelope>'};
  };
  const handle = createProxy({allowedOrigin:ORIGIN,supabaseUrl:'http://supabase',anonKey:'anon',fetch:fetchImpl,log:e=>logs.push(e),now:()=>clock,
    timeoutMs:options.timeoutMs??1000,rateLimit:options.rateLimit,upstreams:{test:'https://esf-test/ws/'}});
  const server = http.createServer((req,res)=>{ handle(req,res); });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const base=`http://127.0.0.1:${server.address().port}`;
  const call=(url,{method='POST',token='good',origin=ORIGIN,body=envelope('createAuthTicketRequest')}={})=>fetch(base+url,{method,body:method==='POST'?body:undefined,
    headers:{...(token?{Authorization:'Bearer '+token}:{}),...(origin?{Origin:origin}:{}),'Content-Type':'text/xml'}});
  return {call,logs,upstream,auth,close:()=>new Promise(r=>server.close(r)),tick:ms=>{clock+=ms;}};
}

test('ESF proxy forwards allowed operations of signed-in users with CORS for the app origin',async()=>{
  const p=await start();
  try {
    const pre=await p.call('/esf/test/AuthService',{method:'OPTIONS'});
    assert.equal(pre.status,204); assert.equal(pre.headers.get('access-control-allow-origin'),ORIGIN);
    assert.match(pre.headers.get('access-control-allow-headers'),/authorization/);
    assert.equal((await p.call('/esf/test/AuthService',{method:'OPTIONS',origin:'https://evil.example'})).status,403);
    const ok=await p.call('/esf/test/AuthService');
    assert.equal(ok.status,200); assert.equal(await ok.text(),'<soap:Envelope>ok</soap:Envelope>');
    assert.equal(ok.headers.get('access-control-allow-origin'),ORIGIN); assert.equal(ok.headers.get('cache-control'),'no-store');
    assert.deepEqual(p.upstream[0],['https://esf-test/ws/AuthService',envelope('createAuthTicketRequest')]);
    // The token is verified once and cached for a minute.
    await p.call('/esf/test/SessionService',{body:envelope('closeSessionRequest')});
    assert.equal(p.auth.length,1);
    // Logs carry no body.
    assert.deepEqual(Object.keys(p.logs[0]).sort(),['environment','ms','operation','service','status','time','user']);
    assert.equal(JSON.stringify(p.logs).includes('123456789011'),false);
  } finally { await p.close(); }
});

test('ESF proxy rejects other origins, missing or bad tokens, unknown paths and operations, large bodies',async()=>{
  const p=await start();
  try {
    assert.equal((await p.call('/esf/test/AuthService',{origin:'https://evil.example'})).status,403);
    assert.equal((await p.call('/esf/test/AuthService',{token:''})).status,401);
    assert.equal((await p.call('/esf/test/AuthService',{token:'bad'})).status,401);
    assert.equal((await p.call('/esf/stage/AuthService')).status,404);
    assert.equal((await p.call('/esf/test/RegistrationService')).status,404);
    assert.equal((await p.call('/esf/test/AuthService',{method:'GET'})).status,405);
    assert.equal((await p.call('/esf/test/AuthService',{body:envelope('closeSessionRequest')})).status,400);
    assert.equal((await p.call('/esf/test/InvoiceService',{body:envelope('revokeInvoiceByIdRequest')})).status,400);
    assert.equal((await p.call('/esf/test/AuthService',{body:'<not-soap/>'})).status,400);
    assert.equal((await p.call('/esf/test/UploadInvoiceService',{body:envelope('syncInvoiceRequest')+'x'.repeat(5*1024*1024)})).status,413);
    assert.equal(p.upstream.length,0);
    // Without Origin (server-to-server tools) the token still decides.
    assert.equal((await p.call('/esf/test/AuthService',{origin:null})).status,200);
  } finally { await p.close(); }
});

test('ESF proxy limits requests per user and reports upstream failures',async()=>{
  const limited=await start({rateLimit:{requests:2,windowMs:60_000}});
  try {
    assert.equal((await limited.call('/esf/test/AuthService')).status,200);
    assert.equal((await limited.call('/esf/test/AuthService')).status,200);
    assert.equal((await limited.call('/esf/test/AuthService')).status,429);
    limited.tick(61_000);
    // After the window the user may call again; the expired token cache is refilled by a new check.
    assert.equal((await limited.call('/esf/test/AuthService')).status,200);
    assert.equal(limited.auth.length,2);
  } finally { await limited.close(); }
  const down=await start({down:true});
  try { const r=await down.call('/esf/test/AuthService'); assert.equal(r.status,502); assert.equal(down.logs[0].status,502); } finally { await down.close(); }
  const slow=await start({hang:true,timeoutMs:50});
  try { assert.equal((await slow.call('/esf/test/AuthService')).status,504); } finally { await slow.close(); }
});
