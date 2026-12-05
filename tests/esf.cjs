// Electronic invoices: line amounts, prefill from a sale, validation, XML against the official
// IS ESF schema (tests/fixtures/esf, validated with xmllint when it is installed) and server checks.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {PGlite} = require('@electric-sql/pglite');
const {root} = require('./load.cjs');
const E = require('../src/utils/esf.ts');

const COMPANY = {organization_name:'ТОО «Тест & Ко»',bin_iin:'971240001315',vat_payer:true,vat_registration_date:'2020-01-15',legal_address:'Алматы, Абая 1',
  director_name:'Петров Пётр Петрович',bank_name:'АО «Банк»',bik:'HSBKKZKX',iban:'KZ86125KZT5004100100',kbe:'17'};
const TODAY = new Date(2026,10,27);
const esf = (patch={}) => ({...E.newEsf({company:COMPANY,existing:[],today:TODAY}),customerName:'ТОО «Покупатель»',customerBinIin:'900101300017',
  items:[E.newItem(true,{description:'Консультации',quantity:2.5,unitPrice:1000.333333})],...patch});

test('ESF line amounts are exact to the tiyn: quantity × price, VAT by line, totals',()=>{
  assert.deepEqual(E.itemAmounts({quantity:2.5,unitPrice:1000.333333,vatRate:'16'}),{net:2500.83,vat:400.13,gross:2900.96});
  assert.deepEqual(E.itemAmounts({quantity:3,unitPrice:0.1,vatRate:'16'}),{net:0.3,vat:0.05,gross:0.35}); // 0,048 → 0,05
  assert.deepEqual(E.itemAmounts({quantity:1,unitPrice:862.07,vatRate:'16'}),{net:862.07,vat:137.93,gross:1000});
  assert.deepEqual(E.itemAmounts({quantity:1,unitPrice:100,vatRate:'none'}),{net:100,vat:0,gross:100});
  assert.deepEqual(E.itemAmounts({quantity:1,unitPrice:100,vatRate:'0'}),{net:100,vat:0,gross:100});
  assert.deepEqual(E.itemAmounts({quantity:1e9,unitPrice:999_999.99,vatRate:'10'}),{net:999_999_990_000_000,vat:99_999_999_000_000,gross:1_099_999_989_000_000});
  const totals=E.esfTotals({items:[{quantity:2.5,unitPrice:1000.333333,vatRate:'16'},{quantity:1,unitPrice:50000,vatRate:'0'}]});
  assert.deepEqual(totals,{net:52500.83,vat:400.13,gross:52900.96});
  assert.equal(E.nextEsfNumber([{num:'7'},{num:'12'},{num:'abc'}]),'13');
  assert.equal(E.nextEsfNumber([]),'1');
});

test('ESF from a sale: buyer from clients or the contract, net of VAT, payment form, contract',()=>{
  const sale={id:'s1',invoiceNumber:'INV-5',client:'тоо «покупатель» ',date:'20.11.2026',amount:1000,paymentMethod:'Наличные',vatRate:'16',vatAmount:137.93,contractId:'c1'};
  const contract={id:'c1',number:'5/2026',date:'2026-01-10',type:'services',subject:'Разработка сайта',counterparty:'ТОО «Покупатель»',counterpartyKind:'legal',counterpartyBinIin:'900101300017',counterpartyAddress:'Астана'};
  const clients=[{name:'ТОО «Покупатель»',bin_iin:'900101300017',type:'too',address:'Алматы, Сатпаева 2'}];
  const e=E.esfFromSale({sale,company:COMPANY,existing:[{num:'4'}],clients,contracts:[contract],today:TODAY});
  assert.equal(e.num,'5'); assert.equal(e.saleId,'s1'); assert.equal(e.turnoverDate,'2026-11-20'); assert.equal(e.date,'2026-11-27');
  assert.deepEqual([e.customerKind,e.customerName,e.customerBinIin,e.customerAddress],['legal','ТОО «Покупатель»','900101300017','Алматы, Сатпаева 2']);
  assert.deepEqual([e.contractId,e.contractNumber,e.contractDate,e.paymentForm],['c1','5/2026','2026-01-10','CASH']);
  assert.deepEqual([e.items[0].origin,e.items[0].description,e.items[0].unitPrice,e.items[0].vatRate],['6','Разработка сайта',862.07,'16']);
  assert.equal(E.esfTotals(e).gross,1000);
  assert.deepEqual(E.esfErrors(e,COMPANY),{});
  // Without a client: the contract gives the buyer; a supply contract gives goods.
  const goods=E.esfFromSale({sale:{...sale,client:'Неизвестный',paymentMethod:'Банк'},company:COMPANY,existing:[],clients:[],contracts:[{...contract,type:'supply',counterpartyKind:'ip'}],today:TODAY});
  assert.deepEqual([goods.customerKind,goods.customerName,goods.customerAddress,goods.paymentForm,goods.items[0].origin,goods.items[0].unit],['ip','ТОО «Покупатель»','Астана','NON_CASH','5','шт']);
  const individual=E.esfFromSale({sale:{...sale,contractId:undefined,vatRate:undefined,vatAmount:undefined},company:{...COMPANY,vat_payer:false},existing:[],clients:[{name:'Тоо «покупатель»',bin_iin:'',type:'private'}],contracts:[],today:TODAY});
  assert.deepEqual([individual.customerKind,individual.items[0].vatRate,individual.items[0].unitPrice,individual.contractNumber],['individual','none',1000,'']);
  // A non-resident client without a БИН/ИИН is a buyer «нерезидент» with its country; with a БИН it is registered in Kazakhstan.
  const foreign=E.esfFromSale({sale:{...sale,contractId:undefined},company:COMPANY,existing:[],clients:[{name:'Тоо «покупатель»',bin_iin:'',type:'other',country:'RU'}],contracts:[],today:TODAY});
  assert.deepEqual([foreign.customerKind,foreign.customerCountry,foreign.customerBinIin],['nonresident','RU','']);
  assert.deepEqual([E.esfErrors(foreign,COMPANY).customerCountry,E.esfErrors(foreign,COMPANY).customerBinIin],[undefined,undefined]);
  const registered=E.esfFromSale({sale:{...sale,contractId:undefined},company:COMPANY,existing:[],clients:[{name:'Тоо «покупатель»',bin_iin:'123456789012',type:'too',country:'RU'}],contracts:[],today:TODAY});
  assert.deepEqual([registered.customerKind,registered.customerCountry],['legal','KZ']);
});

test('ESF validation: company, numbers, buyer by category, paired fields, lines, VAT',()=>{
  assert.deepEqual(E.esfErrors(esf(),COMPANY),{});
  const errors=(patch,company=COMPANY)=>Object.keys(E.esfErrors(esf(patch),company));
  assert.deepEqual(errors({},{...COMPANY,director_name:''}),['company']);
  assert.match(E.esfErrors(esf(),{bin_iin:'123'}).company,/ИИН\/БИН, наименование, ФИО руководителя/);
  assert.deepEqual(errors({num:'А-1'}),['num']); assert.deepEqual(errors({num:'1'.repeat(31)}),['num']);
  assert.deepEqual(errors({turnoverDate:'2026-02-30'}),['turnoverDate']); assert.deepEqual(errors({date:''}),['date']);
  assert.deepEqual(errors({customerName:' '}),['customerName']);
  assert.deepEqual(errors({customerBinIin:''}),['customerBinIin']); assert.deepEqual(errors({customerBinIin:'900101300018'}),['customerBinIin']);
  assert.deepEqual(errors({customerKind:'individual',customerBinIin:''}),[]);
  assert.deepEqual(errors({customerKind:'retail',customerName:'',customerBinIin:''}),[]);
  assert.deepEqual(errors({customerKind:'retail'}),['customerBinIin']);
  assert.deepEqual(errors({customerKind:'nonresident',customerBinIin:'',customerCountry:'KZ'}),['customerCountry']);
  assert.deepEqual(errors({customerKind:'nonresident',customerBinIin:'',customerCountry:'RU'}),[]);
  assert.deepEqual(errors({contractNumber:'5'}),['contractDate']); assert.deepEqual(errors({contractDate:'2026-01-10'}),['contractNumber']);
  assert.deepEqual(errors({deliveryDocNumber:'12'}),['deliveryDocDate']); assert.deepEqual(errors({deliveryDocDate:'2026-11-20'}),['deliveryDocNumber']);
  assert.deepEqual(errors({status:'registered'}),['registrationNumber']); assert.deepEqual(errors({status:'registered',registrationNumber:'ESF-1'}),[]);
  assert.deepEqual(errors({items:[]}),['items']);
  const line=patch=>errors({items:[E.newItem(true,{description:'Услуги',unitPrice:100,...patch})]});
  assert.deepEqual(line({description:''}),['item.0.description']);
  assert.deepEqual(line({quantity:0}),['item.0.quantity']); assert.deepEqual(line({quantity:NaN}),['item.0.quantity']); assert.deepEqual(line({quantity:1.0000001}),['item.0.quantity']);
  assert.deepEqual(line({unitPrice:-1}),['item.0.unitPrice']); assert.deepEqual(line({unitPrice:0}),['item.0.unitPrice']); assert.deepEqual(line({unitPrice:0.001}),['item.0.unitPrice']);
  assert.deepEqual(line({vatRate:'12'}),['item.0.vatRate']); assert.deepEqual(line({origin:'7'}),['item.0.origin']);
  assert.deepEqual(errors({items:[E.newItem(true,{description:'Лекарство',unitPrice:100,vatRate:'5'})],turnoverDate:'2027-01-10',date:'2027-01-10'}),['item.0.vatRate']);
  assert.match(E.esfErrors(esf(),{...COMPANY,vat_payer:false})['item.0.vatRate'],/не плательщик НДС/);
  // Warnings do not block the export.
  const late=E.esfWarnings(esf({turnoverDate:'2026-11-01'}),COMPANY,'2026-11-27');
  assert.match(late.join(' '),/15 календарных дней/);
  assert.equal(E.esfWarnings(esf({turnoverDate:'2026-11-12'}),COMPANY,'2026-11-27').length,0);
  assert.match(E.esfWarnings(esf(),{...COMPANY,vat_registration_date:null},'2026-11-27').join(' '),/постановки на учёт по НДС/);
  assert.match(E.esfWarnings(esf({items:[E.newItem(true,{origin:'4',description:'Стол',unitPrice:1})]}),COMPANY,'2026-11-27').join(' '),/раздел F/);
});

test('ESF XML: the import container in schema order, escaped text, buyer categories',(t)=>{
  const list=[
    esf({contractNumber:'5/2026',contractDate:'2026-01-10',deliveryDocNumber:'12',deliveryDocDate:'2026-11-20',addInf:'<тест> & "кавычки"',destination:'Алматы',
      items:[E.newItem(true,{description:'Консультации',quantity:2.5,unitPrice:1000.333333}),E.newItem(true,{origin:'4',description:'Стол',unit:'шт',unitPrice:50000,vatRate:'0'}),
        E.newItem(true,{description:'Освобождённая услуга',unitPrice:100,vatRate:'none'})]}),
    esf({num:'2',customerKind:'retail',customerName:'',customerBinIin:'',paymentForm:'CASH'}),
    esf({num:'3',customerKind:'nonresident',customerCountry:'RU',customerBinIin:'',customerName:'ООО «Ромашка»'}),
    esf({num:'4',customerKind:'individual',customerBinIin:'',customerName:'Иванов Иван'}),
  ];
  const xml=E.esfImportXml(list,COMPANY);
  assert.match(xml,/^<\?xml version="1.0" encoding="UTF-8" standalone="yes"\?>\n<esf:invoiceContainer xmlns:esf="esf"><invoiceSet><v2:invoice xmlns:a="abstractInvoice.esf" xmlns:v2="v2.esf"><date>27.11.2026<\/date><invoiceType>ORDINARY_INVOICE<\/invoiceType><num>1<\/num><operatorFullname>Петров Пётр Петрович<\/operatorFullname><turnoverDate>27.11.2026<\/turnoverDate>/);
  assert.match(xml,/<addInf>&lt;тест&gt; &amp; &quot;кавычки&quot;<\/addInf>/);
  assert.match(xml,/<deliveryTerm><contractDate>10.01.2026<\/contractDate><contractNum>5\/2026<\/contractNum><destination>Алматы<\/destination><hasContract>true<\/hasContract><paymentForm>NON_CASH<\/paymentForm><\/deliveryTerm>/);
  assert.match(xml,/<product><catalogTruId>1<\/catalogTruId><description>Консультации<\/description><ndsAmount>400.13<\/ndsAmount><ndsRate>16<\/ndsRate><priceWithTax>2900.96<\/priceWithTax><priceWithoutTax>2500.83<\/priceWithoutTax><quantity>2.5<\/quantity><truOriginCode>6<\/truOriginCode><turnoverSize>2500.83<\/turnoverSize><unitNomenclature>услуга<\/unitNomenclature><unitPrice>1000.333333<\/unitPrice><\/product>/);
  assert.match(xml,/<description>Освобождённая услуга<\/description><ndsAmount>0.00<\/ndsAmount><priceWithTax>100.00<\/priceWithTax>/); // no ndsRate: «Без НДС»
  assert.match(xml,/<totalNdsAmount>400.13<\/totalNdsAmount><totalPriceWithTax>53000.96<\/totalPriceWithTax><totalPriceWithoutTax>52600.83<\/totalPriceWithoutTax>/);
  assert.match(xml,/<sellers><seller><address>Алматы, Абая 1<\/address><bank>АО «Банк»<\/bank><bik>HSBKKZKX<\/bik><iik>KZ86125KZT5004100100<\/iik><kbe>17<\/kbe><name>ТОО «Тест &amp; Ко»<\/name><ndsRegistrationDate>15.01.2020<\/ndsRegistrationDate><tin>971240001315<\/tin><\/seller><\/sellers>/);
  assert.match(xml,/<customer><address>Розничная торговля<\/address><countryCode>KZ<\/countryCode><name>Физические лица<\/name><statuses><status>RETAIL<\/status><\/statuses><\/customer>/);
  assert.match(xml,/<customer><countryCode>RU<\/countryCode><name>ООО «Ромашка»<\/name><statuses><status>NONRESIDENT<\/status><\/statuses><\/customer>/);
  assert.match(xml,/<customer><countryCode>KZ<\/countryCode><name>Иванов Иван<\/name><statuses><status>INDIVIDUAL<\/status><\/statuses><\/customer>/);
  assert.match(xml,/<deliveryTerm><hasContract>false<\/hasContract><paymentForm>CASH<\/paymentForm><\/deliveryTerm>/);
  assert.equal(E.esfFileName({num:'5',date:'2026-11-27'}),'ESF_5_27.11.2026.xml');
  let xmllint=true; try { execFileSync('xmllint',['--version'],{stdio:'ignore'}); } catch { xmllint=false; }
  if (!xmllint) { t.skip('xmllint is not installed'); return; }
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'esf-'));
  try {
    const file=path.join(dir,'esf.xml'); fs.writeFileSync(file,xml);
    execFileSync('xmllint',['--noout','--schema',path.join(__dirname,'fixtures/esf/esf.xsd'),file],{stdio:'pipe'});
    assert.match(E.invoiceXml(esf(),{...COMPANY,vat_registration_date:'2020-01-15T00:00:00.000Z'}),/<ndsRegistrationDate>15.01.2020<\/ndsRegistrationDate>/);
    // A non-VAT payer without bank details and VAT registration date is valid too.
    fs.writeFileSync(file,E.esfImportXml([esf({items:[E.newItem(false,{description:'Услуги',unitPrice:10})]})],{organization_name:'ИП Иванов',bin_iin:'900101300017',director_name:'Иванов И. И.'}));
    execFileSync('xmllint',['--noout','--schema',path.join(__dirname,'fixtures/esf/esf.xsd'),file],{stdio:'pipe'});
  } finally { fs.rmSync(dir,{recursive:true,force:true}); }
});

test('server stores ESF as a validated collection',async()=>{
  const db=new PGlite();
  try {
    await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
      CREATE TABLE auth.users(id uuid PRIMARY KEY,raw_user_meta_data jsonb DEFAULT '{}');
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      GRANT USAGE ON SCHEMA auth,public TO authenticated,anon;`);
    const dir=path.join(root,'supabase/migrations');
    for(const file of fs.readdirSync(dir).filter(f=>f.endsWith('.sql')).sort()) await db.exec(fs.readFileSync(path.join(dir,file),'utf8'));
    const A='00000000-0000-4000-8000-000000000001';
    await db.query('INSERT INTO auth.users(id) VALUES ($1)',[A]);
    await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)",[A]);
    await db.exec('SET ROLE authenticated');
    const save=(records,rev)=>db.query("SELECT public.save_user_collection($1,'esf',$2::jsonb,$3) AS revision",[A,JSON.stringify(records),rev]);
    const rejected=promise=>assert.rejects(promise,e=>e.code==='23514');
    const ok={...esf(),id:'e1',updatedAt:'2026-11-27T00:00:00Z'};
    await save([ok],0);
    const item=ok.items[0];
    for(const patch of [{num:'A1'},{num:''},{date:'27.11.2026'},{turnoverDate:'2026-02-30'},{status:'sent'},{customerKind:'state'},{customerBinIin:'123'},
      {customerCountry:'kz'},{contractNumber:'5'},{contractDate:'2026-01-10'},{contractNumber:'5',contractDate:'10.01.2026'},{deliveryDocNumber:'1'},
      {paymentForm:'CARD'},{status:'registered'},{items:[]},{items:Array.from({length:201},(_,i)=>({...item,id:'i'+i}))},{items:'x'},
      {items:[{...item,quantity:0}]},{items:[{...item,unitPrice:-1}]},{items:[{...item,vatRate:'12'}]},{items:[{...item,origin:'7'}]},{items:[{...item,description:' '}]},
      {items:[item,item]},{addInf:'x'.repeat(200001)},{updatedAt:''},{registrationNumber:null}])
      await rejected(save([{...ok,...patch}],1));
    await rejected(save([ok,{...ok,id:'e2'}],1)); // duplicate number
    await save([ok,{...ok,id:'e2',num:'2',status:'registered',registrationNumber:'ESF-1',customerKind:'retail',customerName:'',customerBinIin:'',
      contractNumber:'5',contractDate:'2026-01-10',deliveryDocNumber:'1',deliveryDocDate:'2026-11-20'}],1);
  } finally { await db.close(); }
});
