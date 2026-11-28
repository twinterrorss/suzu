// Goszakup client: proxy calls and errors, paging, summaries, contract import, statuses and regions.
const {test} = require('node:test');
const assert = require('node:assert/strict');
require('./load.cjs');
const G = require('../src/utils/goszakup.ts');

const company = {vat_payer:true, entity_type:'too', director_name:'Серикова Айгерим Болатовна', bin_iin:'971240001315'};
const gz = (over={}) => ({
  id:57113, contractNumber:'12/2026', contractNumberSys:'000140001536/260089/00', signDate:'2026-03-15 11:20:00',
  ecEndDate:'2026-12-31 00:00:00', contractEndDate:null, planExecDate:null, faktExecDate:null,
  trdBuyId:413120, trdBuyNumberAnno:'413120-1', trdBuyNameRu:'Услуги по уборке помещений', descriptionRu:'Уборка',
  customerBin:'201040000013', customerLegalAddress:'г. Астана, пр. Женис, 11', customerBik:'hsbkkzkx', customerIik:'KZ86 125K ZT50 0410 0100', customerBankNameRu:'АО «Народный банк»',
  contractSum:1_000_000, contractSumWnds:1_160_000, faktSum:500_000, faktSumWnds:580_000, withNds:1,
  refContractStatusId:190, refContractTypeId:1, parentId:null, finYear:2026,
  Customer:{nameRu:'ГУ «Министерство финансов»', fullNameRu:null}, RefContractStatus:{nameRu:'Действует', code:'Valid'},
  RefSubjectType:{nameRu:'Услуга'}, FaktTradeMethods:{nameRu:'Запрос ценовых предложений'},
  ContractPayment:[{id:1,payDate:'2026-05-02 00:00:00',paySum:290_000},{id:2,payDate:'2026-06-02 00:00:00',paySum:290_000}],
  Acts:[
    {id:7,numberAct:'1',aktDate:'2026-04-30',approveDate:'2026-05-01',revokeDate:null,statusNameRu:'Утвержден',isDeleted:0,Place:[{amount:290_000,isDeleted:0},{amount:5,isDeleted:1}]},
    {id:8,numberAct:'2',aktDate:'2026-05-31',approveDate:null,revokeDate:null,statusNameRu:'На согласовании',isDeleted:0,Place:[{amount:290_000,isDeleted:0}]},
    {id:9,numberAct:'3',aktDate:'2026-05-31',approveDate:null,revokeDate:'2026-06-01',statusNameRu:'Отозван',isDeleted:0,Place:[]},
  ],
  ...over,
});

test('goszakup proxy calls send {op, variables} with the session token and surface server messages',async()=>{
  const sent=[];
  const reply=(status,body)=>async (url,init)=>{ sent.push([url,init]); return {status,ok:status>=200&&status<300,json:async()=>{ if (body===undefined) throw new Error('no json'); return body; }}; };
  const ok=G.proxyCall({apiUrl:'https://api.suzu.kz/',accessToken:'tok',fetchImpl:reply(200,{data:{Contract:[]}})});
  assert.deepEqual(await ok('contracts',{biin:'971240001315'}),{data:{Contract:[]}});
  assert.equal(sent[0][0],'https://api.suzu.kz/goszakup');
  assert.equal(sent[0][1].headers.Authorization,'Bearer tok');
  assert.deepEqual(JSON.parse(sent[0][1].body),{op:'contracts',variables:{biin:'971240001315'}});
  await assert.rejects(G.proxyCall({apiUrl:'x',accessToken:'t',fetchImpl:reply(503,{error:'Доступ к API госзакупок ещё не настроен'})})('lots',{}),/ещё не настроен/);
  await assert.rejects(G.proxyCall({apiUrl:'x',accessToken:'t',fetchImpl:reply(401,{})})('lots',{}),/Сессия приложения истекла/);
  await assert.rejects(G.proxyCall({apiUrl:'x',accessToken:'t',fetchImpl:reply(500)})('lots',{}),/\(500\)/);
  await assert.rejects(G.proxyCall({apiUrl:'x',accessToken:'t',fetchImpl:async()=>{ throw new TypeError('offline'); }})('lots',{}),/Нет связи/);
});

test('GraphQL replies: errors, cursor from pageInfo or the last id, all contract pages newest first',async()=>{
  assert.throws(()=>G.readGraphQl({errors:[{message:'Field "x" not found'}]},'Contract'),/Портал госзакупок: Field "x" not found/);
  assert.deepEqual(G.readGraphQl({data:{Lots:[{id:5},{id:9}]},extensions:{pageInfo:{hasNextPage:true,lastId:9}}},'Lots',50),{items:[{id:5},{id:9}],next:9});
  assert.deepEqual(G.readGraphQl({data:{Lots:[{id:5},{id:9}]}},'Lots',2),{items:[{id:5},{id:9}],next:9});
  assert.deepEqual(G.readGraphQl({data:{Lots:[{id:5}]}},'Lots',2),{items:[{id:5}],next:null});
  assert.deepEqual(G.readGraphQl({data:{Lots:null}},'Lots',2),{items:[],next:null});
  const calls=[];
  const pages=[
    {data:{Contract:Array.from({length:100},(_,i)=>({id:i+1,signDate:'2025-01-01'}))}},
    {data:{Contract:[{id:101,signDate:'2026-02-01'},{id:102,signDate:null}]}},
  ];
  const list=await G.fetchContracts(async (op,v)=>{ calls.push([op,v]); return pages[calls.length-1]; },'971240001315');
  assert.deepEqual(calls,[['contracts',{biin:'971240001315'}],['contracts',{biin:'971240001315',after:100}]]);
  assert.equal(list.length,102); assert.equal(list[0].id,101); assert.equal(list[list.length-1].id,102);
});

test('contract summary, status and type from portal fields',()=>{
  const c=gz();
  assert.deepEqual(G.contractSummary(c),{amount:1_160_000,paid:580_000,remaining:580_000,acts:2,approvedActs:1,payments:2});
  assert.equal(G.actAmount(c.Acts[0]),290_000);
  assert.equal(G.contractSummary(gz({faktSum:null,faktSumWnds:null})).paid,580_000);
  assert.equal(G.contractSummary(gz({contractSumWnds:null,withNds:0})).amount,1_000_000);
  assert.equal(G.contractStatus(c),'active');
  assert.equal(G.contractStatus(gz({RefContractStatus:{nameRu:'Исполнен'}})),'completed');
  assert.equal(G.contractStatus(gz({RefContractStatus:{nameRu:'Расторгнут'}})),'terminated');
  assert.equal(G.contractStatus(gz({RefContractStatus:{nameRu:'Проект'}})),'draft');
  assert.equal(G.contractType(c),'services');
  assert.equal(G.contractType(gz({RefSubjectType:{nameRu:'Товар'}})),'supply');
  assert.equal(G.contractType(gz({RefSubjectType:{nameRu:'Работа'}})),'works');
  assert.equal(G.isAmendment(gz({refContractTypeId:2})),true);
  assert.equal(G.contractNumber(gz({contractNumber:' '})),'000140001536/260089/00');
  assert.equal(G.customerName(gz({Customer:null})),'БИН 201040000013');
});

test('a portal contract becomes a draft sale contract; VAT only when the sums and the company allow it',()=>{
  const draft=G.contractFromGoszakup(gz(),{company,existing:[],today:new Date(2026,10,28)});
  assert.equal(draft.direction,'sale'); assert.equal(draft.number,'12/2026'); assert.equal(draft.date,'2026-03-15'); assert.equal(draft.startDate,'2026-03-15'); assert.equal(draft.endDate,'2026-12-31');
  assert.equal(draft.type,'services'); assert.equal(draft.status,'active');
  assert.equal(draft.counterparty,'ГУ «Министерство финансов»'); assert.equal(draft.counterpartyKind,'legal'); assert.equal(draft.counterpartyBinIin,'201040000013');
  assert.equal(draft.counterpartyBik,'HSBKKZKX'); assert.equal(draft.counterpartyIban,'KZ86125KZT5004100100'); assert.equal(draft.counterpartyBank,'АО «Народный банк»');
  assert.equal(draft.subject,'Услуги по уборке помещений'); assert.equal(draft.amount,1_160_000); assert.equal(draft.vatRate,'16'); assert.equal(draft.vatAmount,160_000);
  assert.equal(draft.counterpartySigner,''); // the signer is filled in by the user in the contract editor
  assert.equal(draft.notes,'Договор госзакупок, системный № 000140001536/260089/00, объявление № 413120-1, способ закупки: Запрос ценовых предложений.');
  assert.equal(draft.companySigner,'Серикова Айгерим Болатовна');
  // Not a VAT payer, 12% of 2025 (not an app rate) or no VAT in the contract → «Без НДС».
  assert.equal(G.contractFromGoszakup(gz(),{company:{...company,vat_payer:false},existing:[]}).vatRate,'none');
  assert.equal(G.contractVatRate(gz({signDate:'2025-06-01',contractSumWnds:1_120_000}),company),'none');
  assert.equal(G.contractVatRate(gz({withNds:0}),company),'none');
  // Bad bank details from the portal are left empty rather than failing validation.
  const odd=G.contractFromGoszakup(gz({customerBik:'123',customerIik:'KZ00125KZT5004100100',ecEndDate:'2025-01-01'}),{company,existing:[]});
  assert.equal(odd.counterpartyBik,''); assert.equal(odd.counterpartyIban,''); assert.equal(odd.endDate,'');
  // Already imported: by the system number in the notes or by number and customer BIN.
  assert.equal(G.findImported([{...draft,id:'a'}],gz())?.id,'a');
  assert.equal(G.findImported([{...draft,id:'b',notes:''}],gz())?.id,'b');
  assert.equal(G.findImported([{...draft,id:'c',notes:'',number:'99'}],gz()),undefined);
  assert.equal(G.findImported([{...draft,id:'d',direction:'purchase'}],gz()),undefined);
});

test('open lot statuses from the reference with a fallback; regions by KATO',()=>{
  assert.deepEqual(G.openStatuses({items:[{id:210,name_ru:'Опубликован'},{id:220,name_ru:'Опубликован (прием заявок)'},{id:360,name_ru:'Победитель'}]}),[210,220]);
  assert.deepEqual(G.openStatuses(null),G.OPEN_LOT_STATUS_FALLBACK);
  assert.deepEqual(G.openStatuses({items:[{id:360,name_ru:'Победитель'}]}),G.OPEN_LOT_STATUS_FALLBACK);
  assert.deepEqual(G.regions(['751110000','750000000','711110000','990000000']),['Алматы','Астана']);
  assert.equal(G.dateTime('2026-12-01 18:00:00'),'01.12.2026 18:00');
  assert.equal(G.announceUrl(413120),'https://goszakup.gov.kz/ru/announce/index/413120');
});

test('counterparty check: subject by BIN or IIN, RNU entries of that BIN only',async()=>{
  const r=await G.checkCounterparty(async ()=>({data:{byBin:[],byIin:[{pid:1,iin:'880101300123',nameRu:'ИП Тест'}],Rnu:[{id:1,supplierBiin:'880101300123',startDate:'2025-01-01',endDate:'2027-01-01'},{id:2,supplierBiin:'000000000000'}]}}),'880101300123');
  assert.equal(r.subject.nameRu,'ИП Тест'); assert.deepEqual(r.rnu.map(x=>x.id),[1]);
  await assert.rejects(G.checkCounterparty(async ()=>({errors:[{message:'boom'}]}),'880101300123'),/boom/);
});
