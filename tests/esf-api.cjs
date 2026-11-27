// IS ESF API client (SOAP requests and replies, the send flow with polling), NCALayer client and
// mapping of IS ESF statuses to ESF records. No network: transport and signer are test doubles.
const {test} = require('node:test');
const assert = require('node:assert/strict');
require('./load.cjs');
const A = require('../src/utils/esfApi.ts');
const N = require('../src/utils/ncalayer.ts');
const E = require('../src/utils/esf.ts');

const soap = body => `<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body>${body}</soap:Body></soap:Envelope>`;
// A real createAuthTicket reply of the IS ESF test server (2026-11-27).
const TICKET_REPLY = soap('<ns2:createAuthTicketResponse xmlns:ns2="esf"><authTicketXml>&lt;?xml version="1.0" encoding="UTF-8" standalone="yes"?>&lt;authSign>&lt;timeMark>1795804755972&lt;/timeMark>&lt;state>uRmhLTsxZ0iLgs7bccSDmiKyWgf9znmYpM9faPbBUsk=&lt;/state>&lt;iin>123456789011&lt;/iin>&lt;ttlInMinutes>30&lt;/ttlInMinutes>&lt;/authSign></authTicketXml></ns2:createAuthTicketResponse>');
const fault = (kind, description) => soap(`<soap:Fault><faultcode>soap:Server</faultcode><faultstring>x</faultstring><detail><ns2:${kind} xmlns:ns2="esf"><description>${description}</description></ns2:${kind}></detail></soap:Fault>`);

test('IS ESF SOAP requests: operations, escaping, invoice upload list',()=>{
  assert.equal(A.authTicketRequest('123456789011'),'<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:esf="esf"><soapenv:Header/><soapenv:Body><esf:createAuthTicketRequest><iin>123456789011</iin></esf:createAuthTicketRequest></soapenv:Body></soapenv:Envelope>');
  assert.match(A.createSessionRequest('971240001315','<signed a="1">&</signed>'),/<esf:createSessionSignedRequest><tin>971240001315<\/tin><signedAuthTicket>&lt;signed a=&quot;1&quot;&gt;&amp;&lt;\/signed&gt;<\/signedAuthTicket><sourceType>OTHER<\/sourceType><\/esf:createSessionSignedRequest>/);
  const sync=A.syncInvoiceRequest('S1',[{invoiceBody:'<v2:invoice>Тест</v2:invoice>',signature:'c2ln'}],'Q0VSVA==');
  assert.match(sync,/<esf:syncInvoiceRequest><sessionId>S1<\/sessionId><invoiceUploadInfoList><invoiceUploadInfo><invoiceBody>&lt;v2:invoice&gt;Тест&lt;\/v2:invoice&gt;<\/invoiceBody><signature>c2ln<\/signature><signatureType>COMPANY<\/signatureType><version>InvoiceV2<\/version><\/invoiceUploadInfo><\/invoiceUploadInfoList><x509Certificate>Q0VSVA==<\/x509Certificate><\/esf:syncInvoiceRequest>/);
  assert.match(A.invoiceSummaryRequest('S1',['10','11']),/<esf:queryInvoiceSummaryByIdRequest><sessionId>S1<\/sessionId><idList><id>10<\/id><id>11<\/id><\/idList>/);
  assert.match(A.closeSessionRequest('S1'),/<esf:closeSessionRequest><sessionId>S1<\/sessionId>/);
});

test('IS ESF replies: ticket, session, accepted and declined invoices, summaries, errors, faults',()=>{
  assert.equal(A.parseAuthTicket(TICKET_REPLY),'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><authSign><timeMark>1795804755972</timeMark><state>uRmhLTsxZ0iLgs7bccSDmiKyWgf9znmYpM9faPbBUsk=</state><iin>123456789011</iin><ttlInMinutes>30</ttlInMinutes></authSign>');
  assert.equal(A.parseSessionId(soap('<ns2:createSessionSignedResponse xmlns:ns2="esf"><sessionId>abc-1</sessionId></ns2:createSessionSignedResponse>')),'abc-1');
  assert.throws(()=>A.parseSessionId(fault('AccessDeniedFault','Пользователь не зарегистрирован')),e=>e instanceof A.EsfApiError&&e.code==='AccessDeniedFault'&&/Нет прав.*Пользователь не зарегистрирован/.test(e.message));
  assert.throws(()=>A.parseAuthTicket(fault('SessionClosedFault','')),/Сессия ИС ЭСФ закрыта/);
  assert.throws(()=>A.parseAuthTicket(soap('<x/>')),/не выдала тикет/);
  const sync=A.parseSyncInvoice(soap('<ns2:syncInvoiceResponse xmlns:ns2="esf"><acceptedSet><standardResponse><id>501</id><num>1</num><date>27.11.2026</date></standardResponse></acceptedSet>'
    +'<declinedSet><standardResponse><errors><error><property>customers.customer.tin</property><errorCode>TIN_NOT_FOUND</errorCode><text>ИИН/БИН не найден</text></error><error><errorCode>WRONG_SIGNATURE</errorCode></error></errors><num>2</num><date>27.11.2026</date></standardResponse></declinedSet></ns2:syncInvoiceResponse>'));
  assert.deepEqual(sync,{accepted:[{num:'1',date:'27.11.2026',id:'501',errors:[]}],declined:[{num:'2',date:'27.11.2026',id:undefined,errors:['ИИН/БИН не найден (поле customers.customer.tin)','WRONG_SIGNATURE']}]});
  assert.deepEqual(A.parseInvoiceSummaries(soap('<ns2:queryInvoiceSummaryByIdResponse xmlns:ns2="esf"><invoiceSummaryList><invoiceSummary><invoiceId>501</invoiceId><invoiceStatus>CREATED</invoiceStatus><num>1</num><registrationNumber>ESF-971240001315-20261127-1</registrationNumber></invoiceSummary><invoiceSummary><invoiceId>502</invoiceId><invoiceStatus>FAILED</invoiceStatus><num>3</num><cancelReason>Ошибка ФЛК</cancelReason></invoiceSummary></invoiceSummaryList></ns2:queryInvoiceSummaryByIdResponse>')),
    [{id:'501',num:'1',status:'CREATED',registrationNumber:'ESF-971240001315-20261127-1',cancelReason:''},{id:'502',num:'3',status:'FAILED',registrationNumber:'',cancelReason:'Ошибка ФЛК'}]);
  assert.deepEqual([...A.parseInvoiceErrors(soap('<ns2:r xmlns:ns2="esf"><invoiceErrorList><invoiceError><invoiceId>502</invoiceId><errors><error><text>Сумма &amp; итог не совпадают</text></error></errors></invoiceError></invoiceErrorList></ns2:r>'))],[['502',['Сумма & итог не совпадают']]]);
  assert.equal(A.certificateFromXmlDsig('<a><ds:Signature><ds:KeyInfo><ds:X509Data><ds:X509Certificate>MIIB\nAAA=\n</ds:X509Certificate></ds:X509Data></ds:KeyInfo></ds:Signature></a>'),'MIIBAAA=');
  assert.throws(()=>A.certificateFromXmlDsig('<a/>'),/нет сертификата/);
});

function fakeTransport(script) {
  const calls=[];
  const transport=async (service,body)=>{ const op=/<esf:([A-Za-z]+)>/.exec(body)[1]; calls.push(service+'.'+op); const reply=script(op,body,calls); if(reply instanceof Error) throw reply; return reply; };
  return {transport,calls};
}
const signer={iin:'123456789011',signAuthTicket:async t=>'<signed>'+t+'</signed>',signInvoice:async x=>'sig:'+x.length,certificate:async()=>'CERT'};

test('send flow: ticket → session → upload → polling until registered, session always closed',async()=>{
  let polls=0;
  const {transport,calls}=fakeTransport((op,body)=>{
    if(op==='createAuthTicketRequest') return TICKET_REPLY;
    if(op==='createSessionSignedRequest'){ assert.match(body,/<tin>971240001315<\/tin>/); assert.match(body,/&lt;signed&gt;&lt;\?xml/); return soap('<r><sessionId>S1</sessionId></r>'); }
    if(op==='syncInvoiceRequest'){ assert.match(body,/<signature>sig:\d+<\/signature>/); assert.match(body,/<x509Certificate>CERT</);
      return soap('<r><acceptedSet><standardResponse><id>501</id><num>1</num><date>d</date></standardResponse><standardResponse><id>502</id><num>3</num><date>d</date></standardResponse></acceptedSet><declinedSet><standardResponse><errors><error><text>Неверная подпись</text></error></errors><num>2</num><date>d</date></standardResponse></declinedSet></r>'); }
    if(op==='queryInvoiceSummaryByIdRequest'){ polls++;
      return polls===1 ? soap('<r><invoiceSummary><invoiceId>501</invoiceId><invoiceStatus>IN_PROCESSING</invoiceStatus></invoiceSummary><invoiceSummary><invoiceId>502</invoiceId><invoiceStatus>FAILED</invoiceStatus></invoiceSummary></r>')
        : soap('<r><invoiceSummary><invoiceId>501</invoiceId><invoiceStatus>CREATED</invoiceStatus><registrationNumber>ESF-1</registrationNumber></invoiceSummary></r>'); }
    if(op==='queryInvoiceErrorByIdRequest') return soap('<r><invoiceError><invoiceId>502</invoiceId><errors><error><text>Получатель не найден</text></error></errors></invoiceError></r>');
    if(op==='closeSessionRequest') return soap('<r><status>CLOSED</status></r>');
    throw new Error(op);
  });
  const sleeps=[];
  const out=await A.sendInvoices({transport,signer,tin:'971240001315',invoices:[{num:'1',xml:'<a/>'},{num:'2',xml:'<b/>'},{num:'3',xml:'<c/>'}],poll:{attempts:5,delayMs:10},sleep:async ms=>{sleeps.push(ms);}});
  assert.deepEqual(out.map(o=>[o.num,o.id,o.status,o.registrationNumber,o.errors]),[
    ['1','501','CREATED','ESF-1',[]],['2','','','',['Неверная подпись']],['3','502','FAILED','',['Получатель не найден']]]);
  assert.deepEqual(calls,['AuthService.createAuthTicketRequest','SessionService.createSessionSignedRequest','UploadInvoiceService.syncInvoiceRequest',
    'InvoiceService.queryInvoiceSummaryByIdRequest','InvoiceService.queryInvoiceErrorByIdRequest','InvoiceService.queryInvoiceSummaryByIdRequest','SessionService.closeSessionRequest']);
  assert.deepEqual(sleeps,[10,10]);
  // The session is closed even when the upload fails.
  const failing=fakeTransport(op=>op==='createAuthTicketRequest'?TICKET_REPLY:op==='createSessionSignedRequest'?soap('<r><sessionId>S2</sessionId></r>'):op==='syncInvoiceRequest'?fault('BusinessFault','Сервис недоступен'):soap('<r/>'));
  await assert.rejects(A.sendInvoices({transport:failing.transport,signer,tin:'971240001315',invoices:[{num:'1',xml:'<a/>'}]}),/Ошибка ИС ЭСФ: Сервис недоступен/);
  assert.equal(failing.calls.at(-1),'SessionService.closeSessionRequest');
  // Refresh: statuses of earlier uploads.
  const r=fakeTransport(op=>op==='createAuthTicketRequest'?TICKET_REPLY:op==='createSessionSignedRequest'?soap('<r><sessionId>S3</sessionId></r>'):op==='queryInvoiceSummaryByIdRequest'?soap('<r><invoiceSummary><invoiceId>501</invoiceId><invoiceStatus>REVOKED</invoiceStatus><registrationNumber>ESF-1</registrationNumber></invoiceSummary></r>'):soap('<r/>'));
  assert.deepEqual(await A.refreshInvoices({transport:r.transport,signer,tin:'971240001315',ids:['501']}),[{id:'501',num:'',status:'REVOKED',registrationNumber:'ESF-1',cancelReason:'',errors:[]}]);
});

test('proxy transport: URL, token, HTTP errors in Russian, SOAP faults passed through',async()=>{
  const seen=[];
  const fetchImpl=async(url,init)=>{ seen.push([url,init.headers.Authorization]); const status=Number(/status=(\d+)/.exec(init.body)?.[1]??200);
    return {status,ok:status<300,text:async()=>status===500?fault('BusinessFault','x'):'<ok/>'}; };
  const t=A.proxyTransport({apiUrl:'https://api.suzu.kz/',environment:'test',accessToken:'jwt',fetchImpl});
  assert.equal(await t('AuthService','<a/>'),'<ok/>');
  assert.deepEqual(seen[0],['https://api.suzu.kz/esf/test/AuthService','Bearer jwt']);
  assert.match(await t('AuthService','status=500'),/Fault/);
  await assert.rejects(t('AuthService','status=401'),/войдите снова/);
  await assert.rejects(t('AuthService','status=429'),/подождите/);
  await assert.rejects(t('AuthService','status=504'),/не отвечает/);
  await assert.rejects(t('AuthService','status=403'),/\(403\)/);
  await assert.rejects(A.proxyTransport({apiUrl:'x',environment:'prod',accessToken:'',fetchImpl:async()=>{throw new TypeError('fetch failed');}})('AuthService','<a/>'),/Нет связи/);
});

test('ESF record after an IS ESF answer: registered, pending, failed, revoked, declined',()=>{
  const base={...E.newEsf({company:{vat_payer:true},existing:[]}),status:'exported'};
  assert.deepEqual(pick(E.applyRemote(base,{id:'501',status:'CREATED',registrationNumber:'ESF-1',errors:[]})),['registered','501','CREATED','ESF-1','']);
  assert.deepEqual(pick(E.applyRemote(base,{id:'501',status:'IN_QUEUE',registrationNumber:'',errors:[]})),['sent','501','IN_QUEUE','','']);
  assert.deepEqual(pick(E.applyRemote(base,{id:'502',status:'FAILED',registrationNumber:'',errors:['Получатель не найден']})),['failed','502','FAILED','','Получатель не найден']);
  assert.deepEqual(pick(E.applyRemote(base,{id:'502',status:'DECLINED',registrationNumber:'',errors:[]})),['failed','502','DECLINED','','Отклонён']);
  assert.deepEqual(pick(E.applyRemote({...base,registrationNumber:'ESF-1'},{id:'501',status:'REVOKED',registrationNumber:'',errors:[]})),['revoked','501','REVOKED','ESF-1','']);
  assert.deepEqual(pick(E.applyRemote(base,{id:'',status:'',registrationNumber:'',errors:['Неверная подпись','Нет БИН']})),['failed',undefined,'','','Неверная подпись; Нет БИН']);
  assert.equal(E.canSend({status:'failed'}),true); assert.equal(E.canSend({status:'sent'}),false);
  assert.equal(E.isLocked({status:'registered'}),true); assert.equal(E.isLocked({status:'exported'}),false);
  assert.equal(E.remoteStatusLabel('DELIVERED'),'Доставлен'); assert.equal(E.remoteStatusLabel('NEW_ONE'),'NEW_ONE');
  function pick(e){ return [e.status,e.esfId,e.remoteStatus,e.registrationNumber,e.lastError]; }
});

test('NCALayer: replies, errors, key list, IIN, queued calls, signer',async()=>{
  assert.equal(N.readReply('{"code":"200","result":"ok"}'),'ok');
  assert.equal(N.readReply('{"errorCode":"NONE","responseObject":"old"}'),'old');
  assert.throws(()=>N.readReply('{"errorCode":"WRONG_PASSWORD","result":2}'),/Неверный пароль ключа \(осталось попыток: 2\)/);
  assert.throws(()=>N.readReply('{"errorCode":"CANCEL"}'),e=>e.code==='CANCEL');
  assert.throws(()=>N.readReply('{"code":"500","message":"Модуль не найден"}'),/Модуль не найден/);
  assert.throws(()=>N.readReply('not json'),/непонятный/);
  assert.throws(()=>N.readReply('{"code":"200"}'),/не вернул результат/);
  assert.deepEqual(N.parseKeys('ГОСТ|ИВАНОВ ИВАН|1a2b|alias-1\nRSA|ТОО ТЕСТ|ff|a|b\n'),[{algorithm:'ГОСТ',name:'ИВАНОВ ИВАН',serial:'1a2b',alias:'alias-1'},{algorithm:'RSA',name:'ТОО ТЕСТ',serial:'ff',alias:'a|b'}]);
  assert.deepEqual(N.subjectIds('CN=ИВАНОВ ИВАН,SURNAME=ИВАНОВ,SERIALNUMBER=IIN123456789011,C=KZ,O=ТОО ТЕСТ,OU=BIN123456789021'),{iin:'123456789011',bin:'123456789021'});
  // A fake NCALayer socket answering in order.
  const sent=[];
  const answers={browseKeyStore:'/home/u/AUTH.p12',getKeys:'ГОСТ|ИВАНОВ|1|auth-alias',getSubjectDN:'CN=X,SERIALNUMBER=IIN123456789011',signXml:'<s><X509Certificate>CE\nRT</X509Certificate></s>',signPlainData:'UkFX'};
  const create=()=>{ const s={readyState:1,onopen:null,onmessage:null,onerror:null,onclose:null,
    send(msg){ const {method,args}=JSON.parse(msg); sent.push([method,args]); setTimeout(()=>s.onmessage({data:JSON.stringify({code:'200',errorCode:'NONE',result:answers[method]})}),1); },
    close(){ s.readyState=3; s.onclose?.({}); } }; setTimeout(()=>s.onopen({}),1); return s; };
  const layer=await N.NcaLayer.connect({create});
  const [a,b]=await Promise.all([layer.call('getKeys',['PKCS12','p','','AUTH']),layer.call('signPlainData',['x'])]);
  assert.deepEqual([a,b],['ГОСТ|ИВАНОВ|1|auth-alias','UkFX']);
  const key=await N.chooseKey(layer,'AUTH','pw');
  assert.deepEqual(key,{path:'/home/u/AUTH.p12',alias:'auth-alias',name:'ИВАНОВ'});
  const signer2=await N.ncaLayerSigner(layer,{auth:key,sign:{...key,alias:'sign-alias'},password:'pw'});
  assert.equal(signer2.iin,'123456789011');
  assert.equal(await signer2.signInvoice('<v2:invoice/>'),'UkFX');
  assert.equal(await signer2.certificate(),'CERT'); assert.equal(await signer2.certificate(),'CERT');
  assert.deepEqual(sent.slice(-3),[['getSubjectDN',['PKCS12','/home/u/AUTH.p12','auth-alias','pw']],['signPlainData',['PKCS12','/home/u/AUTH.p12','sign-alias','pw','<v2:invoice/>']],['signXml',['PKCS12','/home/u/AUTH.p12','sign-alias','pw','<certificate/>']]]);
  layer.close();
  await assert.rejects(layer.call('getKeys',[]),/закрыто/);
  await assert.rejects(N.NcaLayer.connect({create:()=>{ const s={onopen:null,onerror:null,close(){}}; setTimeout(()=>s.onerror({}),1); return s; }}),e=>e.code==='NOT_RUNNING');
  await assert.rejects(N.NcaLayer.connect({timeoutMs:5,create:()=>({close(){}})}),/NCALayer не запущен/);
});
