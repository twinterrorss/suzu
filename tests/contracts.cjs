const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {PGlite} = require('@electric-sql/pglite');
const {root} = require('./load.cjs');
const C = require('../src/utils/contracts.ts');
const D = require('../src/utils/contractDocument.ts');
const N = require('../src/utils/russianNames.ts');
const K = require('../src/utils/kazakhText.ts');

const LLP = {organization_name:'Тест',entity_type:'too',bin_iin:'971240001315',director_name:'Иванов И. И.',vat_payer:true,
  legal_address:'Алматы, Абая 1',bank_name:'Halyk Bank',bik:'HSBKKZKX',iban:'KZ86125KZT5004100100'};
const contract = (patch={}) => ({...C.newContract({company:LLP,existing:[],today:new Date(2026,10,27)}),id:'c1',
  counterparty:'ТОО «Покупатель»',counterpartyBinIin:'971240001315',counterpartySigner:'Серикова Айгерим Болатовна',subject:'разработка сайта',amount:116000,vatRate:'16',vatAmount:16000,
  status:'active',updatedAt:'2026-11-27T00:00:00Z',...patch});

test('amount in words: genders, teens, scales, tiyn',()=>{
  assert.equal(C.numberInWords(0),'ноль');
  assert.equal(C.numberInWords(21),'двадцать один');
  assert.equal(C.numberInWords(1001),'одна тысяча один');
  assert.equal(C.numberInWords(2_000_000),'два миллиона');
  assert.equal(C.numberInWords(11_512_014),'одиннадцать миллионов пятьсот двенадцать тысяч четырнадцать');
  assert.equal(C.numberInWords(22_000),'двадцать две тысячи');
  assert.equal(C.numberInWords(1_000_000_000_000),'один триллион');
  assert.throws(()=>C.numberInWords(-1)); assert.throws(()=>C.numberInWords(1.5));
  assert.equal(C.amountInWords(116000),'Сто шестнадцать тысяч тенге 00 тиын');
  assert.equal(C.amountInWords(1234.05),'Одна тысяча двести тридцать четыре тенге 05 тиын');
  assert.equal(C.amountInWords(0.1),'Ноль тенге 10 тиын');
});

test('numbering, defaults and validation',()=>{
  assert.equal(C.nextContractNumber([{number:'3/2026'},{number:'12/2026'},{number:'40/2025'},{number:'Д-7'}],2026),'13/2026');
  assert.equal(C.nextContractNumber([],2027),'1/2027');
  const fresh = C.newContract({company:LLP,existing:[{number:'1/2026'}],today:new Date(2026,10,27)});
  assert.equal(fresh.number,'2/2026'); assert.equal(fresh.date,'2026-11-27'); assert.equal(fresh.endDate,'2026-12-31');
  assert.equal(fresh.vatRate,'16'); assert.deepEqual([fresh.companySignerPosition,fresh.companySigner,fresh.companyRepresentative,fresh.language],['Директор','Иванов И. И.','','ru']); assert.equal(fresh.companyBasis,'Устава');
  const ip = C.newContract({company:{entity_type:'ip',vat_payer:false},existing:[]});
  assert.equal(ip.vatRate,'none'); assert.equal(ip.companySignerPosition,''); assert.match(ip.companyBasis,/уведомления/);

  assert.deepEqual(C.contractErrors(contract(),LLP),{});
  const errors = (patch, company=LLP) => Object.keys(C.contractErrors(contract(patch),company));
  assert.deepEqual(errors({number:' ',counterparty:'',subject:''}),['number','counterparty','subject']);
  assert.deepEqual(errors({counterpartyBinIin:'971240001316'}),['counterpartyBinIin']);
  assert.deepEqual(errors({counterpartyIban:'KZ00125KZT5004100100',counterpartyBik:'bad'}),['counterpartyBik','counterpartyIban']);
  assert.deepEqual(errors({amount:NaN}),['amount']); assert.deepEqual(errors({amount:1.001}),['amount']); assert.deepEqual(errors({amount:-1}),['amount']);
  assert.deepEqual(errors({endDate:'2026-01-01',startDate:'2026-02-01'}),['endDate']);
  assert.deepEqual(errors({endDate:'2026-02-30'}),['endDate']);
  assert.deepEqual(errors({endDate:''}),[]);
  assert.deepEqual(errors({paymentDays:1.5,prepaymentPercent:101}),['paymentDays','prepaymentPercent']);
  // Only a VAT payer charges VAT to a buyer; a supplier's VAT is recorded as is; 5% only in 2026.
  assert.deepEqual(errors({},{...LLP,vat_payer:false}),['vatRate']);
  assert.deepEqual(errors({direction:'purchase'},{...LLP,vat_payer:false}),[]);
  assert.deepEqual(errors({vatRate:'5',date:'2027-01-10',startDate:'2027-01-10',endDate:''}),['vatRate']);
  const normalized = C.normalizeContract(contract({number:' 5 ',counterpartyIban:'kz86 125k zt50 0410 0100',amount:1160,vatAmount:0}));
  assert.equal(normalized.number,'5'); assert.equal(normalized.counterpartyIban,'KZ86125KZT5004100100'); assert.equal(normalized.vatAmount,160);
});

test('execution by linked operations and alerts',()=>{
  const c = contract({startDate:'2026-01-01',endDate:'2026-12-10'});
  const ops = [
    {id:'1',date:'10.03.2026',amount:50000,status:'оплачено',contractId:'c1'},
    {id:'2',date:'2026-04-01',amount:30000.5,status:'ожидание',contractId:'c1'},
    {id:'3',date:'2026-05-01',amount:999,status:'оплачено',contractId:'other'},
    {id:'4',date:'2026-05-01',amount:999,status:'оплачено'},
  ];
  const e = C.contractExecution(c,ops);
  assert.deepEqual([e.records.length,e.done,e.paid,e.unpaid,e.remaining,e.percent,e.overrun,e.outsideTerm],[2,80000.5,50000,30000.5,35999.5,68.9,false,0]);
  assert.deepEqual(C.contractAlerts(c,e,'2026-11-27').map(a=>a.level),['warning']);  // ends within 30 days
  assert.match(C.contractAlerts(c,e,'2026-11-27')[0].text,/истекает 10\.12\.2026/);
  assert.deepEqual(C.contractAlerts(c,e,'2026-10-01'),[]);
  assert.match(C.contractAlerts(c,e,'2026-12-11')[0].text,/истёк/);
  const over = C.contractExecution(c,[...ops,{id:'5',date:'2027-01-05',amount:40000,status:'оплачено',contractId:'c1'}]);
  assert.equal(over.overrun,true); assert.equal(over.outsideTerm,1); assert.equal(over.remaining,-4000.5);
  const texts = C.contractAlerts(c,over,'2026-10-01').map(a=>a.text).join(' | ');
  assert.match(texts,/превышает сумму договора на 4\s000,50/); assert.match(texts,/вне срока действия договора: 1/);
  // Framework contract: no fixed amount, no percent; completed contracts do not expire.
  const framework = C.contractExecution(contract({amount:0,vatAmount:0,startDate:'2026-01-01'}),ops);
  assert.equal(framework.remaining,null); assert.equal(framework.percent,null); assert.equal(framework.overrun,false);
  assert.deepEqual(C.contractAlerts(contract({status:'completed',endDate:'2026-01-31'}),framework,'2026-11-27'),[]);
  assert.match(C.contractAlerts(contract({status:'draft'}),e,'2026-10-01')[0].text,/черновику/);
  assert.match(C.contractAlerts(contract({status:'terminated'}),e,'2026-10-01')[0].text,/не оплачено 30\s000,50/);
  // Linkable: active contracts of the direction, plus the currently linked one.
  const list=[contract(),contract({id:'c2',status:'draft'}),contract({id:'c3',direction:'purchase'}),contract({id:'c4',status:'completed'})];
  assert.deepEqual(C.linkableContracts(list,'sale').map(x=>x.id),['c1']);
  assert.deepEqual(C.linkableContracts(list,'sale','c4').map(x=>x.id).sort(),['c1','c4']);
});

test('printed contract: roles by direction and type, VAT wording, escaping',()=>{
  const html = D.contractHtml(contract({city:'Алматы',counterpartyRepresentative:'директора Сериковой А. Б.'}),LLP);
  assert.match(html,/ДОГОВОР ВОЗМЕЗДНОГО ОКАЗАНИЯ УСЛУГ № 1\/2026/);
  assert.match(html,/«27» ноября 2026 г\./);
  assert.match(html,/<b>ТОО «Тест»<\/b>, именуемое в дальнейшем «Исполнитель», в лице директора Иванова И\. И\., действующего\(-ей\) на основании Устава, с одной стороны/);
  assert.match(html,/«Заказчик», в лице директора Сериковой А\. Б\./);
  assert.match(html,/116\s000,00 тенге \(Сто шестнадцать тысяч тенге 00 тиын\), в том числе НДС 16% — 16\s000,00 тенге/);
  assert.match(html,/Срок оплаты услуг — 10 \(десять\) календарных дней с даты подписания акта выполненных работ/);
  assert.match(html,/оказать услуги: разработка сайта,/);
  assert.match(D.contractHtml(contract({subject:'Разработка',paymentDays:1}),LLP),/услуги: разработка,[\s\S]*— 1 \(один\) календарный день/);
  assert.match(D.contractHtml(contract({subject:'IT-аудит',paymentDays:3}),LLP),/услуги: IT-аудит,[\s\S]*— 3 \(три\) календарных дня/);
  assert.match(html,/действует по 31\.12\.2026/);
  assert.match(html,/БИК: HSBKKZKX/);
  // Purchase from an entrepreneur: the counterparty is the provider and comes first.
  const supply = D.contractHtml(contract({direction:'purchase',type:'supply',counterparty:'ИП Петров <b>',counterpartyKind:'ip',
    counterpartyBasis:'уведомления',vatRate:'none',vatAmount:0,amount:0,prepaymentPercent:50,endDate:'',notes:'Доставка\nсамовывозом'}),{...LLP,vat_payer:false});
  assert.match(supply,/^[\s\S]*<b>ИП Петров &lt;b&gt;<\/b>, именуемый\(-ая\) в дальнейшем «Поставщик», действующий\(-ая\) на основании уведомления, с одной стороны, и <b>ТОО «Тест»<\/b>, именуемое в дальнейшем «Покупатель»/);
  assert.match(supply,/Сумма Договора определяется суммой счетов на оплату и накладной на отпуск запасов на сторону[^.]*без НДС\./);
  assert.match(supply,/предоплату в размере 50%/);
  assert.match(supply,/до полного исполнения Сторонами обязательств/);
  assert.match(supply,/Особые условия: Доставка<br>самовывозом/);
  assert.doesNotMatch(supply,/не является плательщиком/);  // the supplier's VAT status is not ours to state
  const own = D.contractHtml(contract({vatRate:'none',vatAmount:0}),{...LLP,vat_payer:false});
  assert.match(own,/без НДС \(Исполнитель не является плательщиком НДС\)/);
  assert.match(D.contractHtml(contract({type:'lease'}),LLP),/Общая сумма арендной платы[\s\S]*ежемесячно/);
  assert.equal(D.companyName({entity_type:'ip',organization_name:'Иванов Иван'}),'Индивидуальный предприниматель Иванов Иван');
  assert.equal(D.companyName({entity_type:'too',organization_name:'«Ромашка»'}),'ТОО «Ромашка»');
  assert.equal(D.companyName({entity_type:'too',organization_name:'ТОО «Ромашка»'}),'ТОО «Ромашка»');
});

test('server stores contracts and contract links as validated collections',async()=>{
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
    const save=(name,records,rev)=>db.query("SELECT public.save_user_collection($1,$2,$3::jsonb,$4) AS revision",[A,name,JSON.stringify(records),rev]);
    const rejected=promise=>assert.rejects(promise,e=>e.code==='23514');
    const ok=contract();
    await save('contracts',[ok],0);
    for(const patch of [{direction:'both'},{type:'loan'},{status:'signed'},{counterparty:' '},{counterpartyKind:'state'},{subject:''},
      {amount:-1},{vatRate:'12'},{vatAmount:15000},{date:'27.11.2026'},{date:'2026-02-30'},{startDate:''},{endDate:'2025-12-31'},{endDate:'2026-13-01'},{endDate:'31.12.2026'},
      {counterpartyBinIin:'123'},{counterpartyIban:'KZ1'},{counterpartyBik:'hsbkkzkx'},{paymentDays:3651},{paymentDays:1.5},{prepaymentPercent:101},
      {notes:'x'.repeat(40001)},{city:null},{updatedAt:''}])
      await rejected(save('contracts',[{...ok,...patch}],1));
    await save('contracts',[ok,{...ok,id:'c2',endDate:'',amount:0,vatRate:'none',vatAmount:0,counterpartyBinIin:'',counterpartyIban:'',counterpartyBik:''}],1);
    // Sales and expenses may link to a contract by id.
    const sale={id:'s1',invoiceNumber:'1',client:'ТОО «Покупатель»',date:'2026-11-27',amount:1160,status:'оплачено',paymentMethod:'Банк'};
    await save('sales',[{...sale,contractId:'c1'},{...sale,id:'s2'}],0);
    for(const contractId of ['',1,'x'.repeat(65),null]) await rejected(save('sales',[{...sale,contractId}],1));
    const expense={id:'e1',title:'Аренда',category:'Аренда',date:'2026-11-27',amount:100,status:'оплачено'};
    await save('expenses',[{...expense,contractId:'missing-contract'}],0);
    await rejected(save('expenses',[{...expense,contractId:{}}],1));
  } finally { await db.close(); }
});

test('genitive case of names and positions for «в лице …»',()=>{
  const g = name => N.genitiveFullName(name).text;
  assert.equal(g('Иванов Иван Иванович'),'Иванова Ивана Ивановича');
  assert.equal(g('Серикова Айгерим Болатовна'),'Сериковой Айгерим Болатовны');
  assert.equal(g('Ахметов Ерлан Серикұлы'),'Ахметова Ерлана Серикұлы');
  assert.equal(g('Нурланова Алия Маратқызы'),'Нурлановой Алии Маратқызы');
  assert.equal(g('Шевченко Ольга Петровна'),'Шевченко Ольги Петровны');
  assert.equal(g('Шевченко Андрей Петрович'),'Шевченко Андрея Петровича');
  assert.equal(g('Достоевский Фёдор Михайлович'),'Достоевского Фёдора Михайловича');
  assert.equal(g('Толстая Татьяна Никитична'),'Толстой Татьяны Никитичны');
  assert.equal(g('Черных Илья Игоревич'),'Черных Ильи Игоревича');
  assert.equal(g('Петров-Водкин Кузьма Сергеевич'),'Петрова-Водкина Кузьмы Сергеевича');
  assert.equal(g('Иванова И. И.'),'Ивановой И. И.');
  assert.equal(g('Иванов И.И.'),'Иванова И.И.');
  assert.equal(g('Ким Любовь Игоревна'),'Ким Любови Игоревны');
  assert.equal(g('Ким Виктор Игоревич'),'Кима Виктора Игоревича');
  assert.equal(g('Петров Пётр Петрович'),'Петрова Петра Петровича');
  assert.equal(g('Толстой Лев Николаевич'),'Толстого Льва Николаевича');
  // No patronymic and a surname that does not show the gender: left as is and flagged.
  assert.deepEqual(N.genitiveFullName('Ким Жанар'),{text:'Ким Жанар',gender:null});
  assert.equal(N.genitivePosition('Директор'),'директора');
  assert.equal(N.genitivePosition('Генеральный директор'),'генерального директора');
  assert.equal(N.genitivePosition('Управляющий директор'),'управляющего директора');
  assert.equal(N.genitivePosition('Председатель правления'),'председателя правления');
  assert.equal(N.genitivePosition('Руководитель филиала'),'руководителя филиала');
  assert.equal(N.genitivePosition('CEO'),'CEO');
  assert.equal(N.shortName('Серикова Айгерим Болатовна'),'Серикова А. Б.');
  assert.equal(N.shortName('Иванов И. И.'),'Иванов И. И.');
});

test('Kazakh: amount in words, dates, legal forms, positions and bases',()=>{
  assert.equal(K.numberInWordsKk(0),'нөл');
  assert.equal(K.numberInWordsKk(116000),'бір жүз он алты мың');
  assert.equal(K.numberInWordsKk(2_025_040),'екі миллион жиырма бес мың қырық');
  assert.equal(K.amountInWordsKk(1234.05),'Бір мың екі жүз отыз төрт теңге 05 тиын');
  assert.equal(K.longDateKk('2026-11-27'),'2026 жылғы «27» қараша');
  assert.equal(K.organizationNameKk('ТОО «Ромашка»'),'«Ромашка» ЖШС');
  assert.equal(K.organizationNameKk('АО «Банк»'),'«Банк» АҚ');
  assert.equal(K.organizationNameKk('ИП Петров П. П.'),'Дара кәсіпкер Петров П. П.');
  assert.equal(K.organizationNameKk('Иванов Иван'),'Иванов Иван');
  assert.equal(K.positionKk('Генеральный  директор'),'бас директор');
  assert.equal(K.positionKk('Сторож'),'');
  assert.equal(K.basisKk('Устава'),'Жарғы');
  assert.equal(K.basisKk('доверенности № 15 от 01.02.2026'),'01.02.2026 ж. № 15 сенімхат');
  assert.equal(K.basisKk('приказа'),'');
});

test('signers and Kazakh texts are validated; Kazakh and bilingual printouts',()=>{
  const errors = (patch, company=LLP) => Object.keys(C.contractErrors(contract(patch),company));
  assert.deepEqual(errors({counterpartySigner:''}),['counterpartySigner']);
  assert.deepEqual(errors({counterpartySigner:'Ким Жанар'}),['counterpartyRepresentative']);
  assert.deepEqual(errors({counterpartySigner:'Ким Жанар',counterpartyRepresentative:'директора Ким Жанар'}),[]);
  assert.deepEqual(errors({counterpartyKind:'individual',counterpartySigner:''}),[]);
  assert.deepEqual(errors({companySigner:''}),['companySigner']);
  assert.deepEqual(errors({companySigner:''},{...LLP,entity_type:'ip'}),[]);
  // Kazakh needs the subject and anything the dictionary does not know.
  assert.deepEqual(errors({language:'both'}),['subjectKk']);
  assert.deepEqual(errors({language:'kk',subjectKk:'сайт',notes:'x',counterpartySignerPosition:'Сторож',counterpartyBasis:'приказа'}),
    ['notesKk','counterpartyPositionKk','counterpartyBasisKk']);
  assert.deepEqual(errors({language:'kk',subjectKk:'сайт',counterpartySignerPosition:'Сторож',counterpartyPositionKk:'күзетші'}),[]);

  const kk = D.contractHtml(contract({language:'kk',subjectKk:'Сайтты әзірлеу',city:'Алматы',vatRate:'none',vatAmount:0}),{...LLP,vat_payer:false});
  assert.match(kk,/АҚЫЛЫ ҚЫЗМЕТ КӨРСЕТУ ШАРТЫ № 1\/2026/);
  assert.match(kk,/Алматы қ\.<\/span><span>2026 жылғы «27» қараша/);
  assert.match(kk,/бұдан әрі «Орындаушы» деп аталатын, Жарғы негізінде әрекет ететін директор Иванов И\. И\. атынан <b>«Тест» ЖШС<\/b>, бір тараптан, және бұдан әрі «Тапсырыс беруші» деп аталатын, Жарғы негізінде әрекет ететін директор Серикова Айгерим Болатовна атынан <b>«Покупатель» ЖШС<\/b>, екінші тараптан/);
  assert.match(kk,/Орындаушы Тапсырыс берушінің тапсырмасы бойынша мына қызметтерді көрсетуге міндеттенеді: сайтты әзірлеу,/);
  assert.match(kk,/116\s000,00 теңгені \(Бір жүз он алты мың теңге 00 тиын\) құрайды, ҚҚС-сыз \(Орындаушы ҚҚС төлеушісі болып табылмайды\)/);
  assert.match(kk,/Қызметтерді төлеу мерзімі — орындалған жұмыстар \(көрсетілген қызметтер\) актісіне қол қойылған күннен бастап 10 \(он\) күнтізбелік күн/);
  assert.match(kk,/Шарт мемлекеттік тілде/);
  assert.match(kk,/БСН: 971240001315/); assert.match(kk,/Серикова А\. Б\./);
  assert.doesNotMatch(kk,/Договор|Исполнитель/);

  const both = D.contractHtml(contract({language:'both',subjectKk:'сайтты әзірлеу',direction:'purchase',type:'supply'}),LLP);
  assert.match(both,/<table class="bi">/);
  // Each clause sits next to its translation, Kazakh on the left.
  assert.match(both,/<tr><td><h2>1\. ШАРТТЫҢ МӘНІ<\/h2><\/td><td><h2>1\. ПРЕДМЕТ ДОГОВОРА<\/h2><\/td><\/tr>/);
  assert.match(both,/<tr><td><p><span class="n">2\.1\.<\/span> Шарттың жалпы сомасы[^<]*<\/p><\/td><td><p><span class="n">2\.1\.<\/span> Общая сумма Договора/);
  assert.match(both,/мемлекеттік және орыс тілдерінде/); assert.match(both,/на государственном и русском языках/);
  assert.match(both,/<b>Жеткізуші \/ Поставщик<\/b><\/p><p><b>«Покупатель» ЖШС<\/b><\/p><p><b>ТОО «Покупатель»<\/b>/);
  assert.match(both,/БСН \/ БИН: 971240001315/);
  const kkRows = both.match(/<tr><td>.*?<\/td><td>/gs).length;
  assert.ok(kkRows > 25);
});
