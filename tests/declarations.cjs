const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {PGlite} = require('@electric-sql/pglite');
const {root} = require('./load.cjs');
const F = require('../src/utils/declarations/form910.ts');

const IP = {bin_iin:'900101300017',organization_name:'Иванов Иван',entity_type:'ip'};
const LLP = {bin_iin:'971240001315',organization_name:'ТОО «Тест»',entity_type:'too'};
const place = (patch={}) => ({ugd:'6205',city:'Алматы',street:'Абая',house:'1',flat:'',rate:4,income:null,...patch});
const declaration = (patch={}, data={}) => ({id:'d1',form:'910.00',year:2026,period:1,kind:'regular',status:'draft',updatedAt:'2026-07-01T00:00:00Z',
  ...patch, data:{...F.emptyData910({oked:'62010',director_name:'Иванов И.',entity_type:'ip'},patch.year??2026), places:[place()], ogdLocation:'6205', ...data}});
const line = (result, code) => result.lines.find(l => l.code === code)?.value;
const build = (input) => F.build910({ledgerIncome:0,suggestedReduction:0,company:IP,...input});

test('910.00 for an entrepreneur: income in whole tenge, 4% tax, own social payments by month',()=>{
  const r = build({declaration:declaration(),ledgerIncome:10_000_000.4});
  assert.deepEqual(r.errors,[]);
  assert.equal(line(r,'910.00.001'),10_000_000);
  assert.equal(line(r,'910.00.002'),0);
  assert.equal(line(r,'910.00.003'),10_000_000);
  assert.equal(line(r,'910.00.004'),400_000);
  assert.deepEqual(r.appendix.map(a=>[a.income,a.share,a.reduction,a.base,a.tax]),[[10_000_000,100,0,10_000_000,400_000]]);
  // Declared income 1 MZP = 85 000: СО base max(85 000 − ОПВ 8 500, 1 MZP) = 85 000.
  const social = Object.fromEntries(r.social.map(row=>[row.code,row]));
  assert.deepEqual(social['910.00.005'].months,Array(6).fill(85000));
  assert.equal(social['910.00.006'].total,4250*6);
  assert.equal(social['910.00.007'].total,85000*6);
  assert.equal(social['910.00.008'].total,8500*6);
  assert.equal(social['910.00.009'].total,2975*6);  // ОПВР 3.5%
  assert.equal(social['910.00.010'].total,5950*6);  // ВОСМС 5% × 1.4 MZP
  assert.deepEqual(r.deadlines,[['Сдать декларацию','17.08.2026'],['Уплатить налог','25.08.2026']]);
  assert.ok(r.header.some(([k,v])=>k.startsWith('4.')&&v==='индивидуальный предприниматель'));
  assert.ok(r.header.some(([k,v])=>k.startsWith('10.')&&v==='A 62010'));
  // High declared income: ОПВ capped at 50 MZP, СО base at 7 MZP; no ОПВР when not applicable.
  const high = build({declaration:declaration({}, {ipIncome:[5_000_000,1,1,1,1,1].map((v,i)=>i?85000:v), ipEmployerPension:false})});
  const hs = Object.fromEntries(high.social.map(row=>[row.code,row.months[0]]));
  assert.equal(hs['910.00.007'],4_250_000); assert.equal(hs['910.00.008'],425_000);
  assert.equal(hs['910.00.005'],595_000); assert.equal(hs['910.00.006'],29_750); assert.equal(hs['910.00.009'],0);
  assert.match(build({declaration:declaration({}, {ipIncome:[84999,85000,85000,85000,85000,85000]})}).errors[0],/не может быть меньше 1 МЗП/);
});

test('910.01: several places, rates and the 24 000 MRP reduction split by income share',()=>{
  const r = build({company:LLP, declaration:declaration({}, {keepsAccounting:true, reduction:1_000_001,
    places:[place({income:6_000_000}),place({ugd:'6206',income:4_000_000,rate:3})]})});
  assert.deepEqual(r.errors,[]); assert.equal(r.social,null);
  assert.deepEqual(r.appendix.map(a=>[a.share,a.reduction,a.base,a.tax]),[[60,600_001,5_399_999,216_000],[40,400_000,3_600_000,108_000]]);
  assert.equal(line(r,'910.00.001'),10_000_000); assert.equal(line(r,'910.00.002'),1_000_001);
  assert.equal(line(r,'910.00.003'),8_999_999); assert.equal(line(r,'910.00.004'),324_000);
  assert.ok(r.header.some(([k,v])=>k.startsWith('4.')&&v==='юридическое лицо'));
  const capped = build({declaration:declaration({}, {reduction:20, places:[place({income:10})]})});
  assert.equal(line(capped,'910.00.002'),10); assert.match(capped.warnings.join(' '),/ограничено/);
  const manual = build({declaration:declaration({}, {places:[place({income:5})]}),ledgerIncome:7});
  assert.match(manual.warnings.join(' '),/отличается от продаж/);
});

test('suggested reduction: payroll from the month the year income passed 24 000 MRP, within the half-year',()=>{
  // 24 000 × 4 325 = 103 800 000; cumulative income passes it in March.
  const sales=[{date:'2026-01-15',amount:50_000_000},{date:'10.02.2026',amount:50_000_000},{date:'2026-03-01',amount:4_000_000},
    {date:'2026-03-02',amount:1160,vatAmount:160},{date:'2025-12-31',amount:1e9}];
  const payroll=['Январь','Февраль','Март','Апрель','Май','Июнь','Июль'].map((m,i)=>({period:m+' 2026',status:i===4?'Отменено':'Выплачено',totalSalary:1_000_000.4}));
  payroll.push({period:'Март 2027',status:'Ожидается',totalSalary:5});
  assert.deepEqual(F.suggestReduction(sales,payroll,2026,1),{amount:3_000_001,fromMonth:2,threshold:103_800_000});
  assert.deepEqual(F.suggestReduction(sales,payroll,2026,2),{amount:1_000_000,fromMonth:2,threshold:103_800_000});
  assert.equal(F.suggestReduction(sales.slice(0,2),payroll,2026,1).fromMonth,null);
  assert.equal(F.halfYearIncome(sales,2026,1),104_001_000);
  assert.equal(F.halfYearIncome(sales,2026,2),0);
});

test('validation before filing, invalid amounts and 2027 indicators',()=>{
  const r = build({company:{entity_type:'ip'}, declaration:declaration({kind:'notice'}, {activities:['123'], ogdLocation:'', director:'', akimBin:'1',
    places:[place({ugd:'62',city:'',rate:7})]})});
  for(const pattern of [/ИИН\/БИН/,/наименование/,/уведомления/,/пятизначный код ОКЭД/,/БИН аппарата акима/,/органа госдоходов/,/ФИО руководителя/,/код УГД/,/населённый пункт/,/от 2% до 6%/])
    assert.ok(r.errors.some(e=>pattern.test(e)),String(pattern));
  const bad = build({declaration:declaration({}, {reduction:NaN, places:[place({income:-1})], ipIncome:[NaN,85000,85000,85000,85000,85000]})});
  assert.equal(bad.inputErrors,3); assert.match(bad.errors.join(' '),/Место 1, доход/);
  assert.equal(build({declaration:declaration()}).inputErrors,0);
  const y27 = build({declaration:declaration({year:2027,period:2})});
  assert.match(y27.warnings[0],/проект/);
  const s27 = Object.fromEntries(y27.social.map(row=>[row.code,row.months[0]]));
  assert.equal(s27['910.00.010'],7700); assert.equal(s27['910.00.009'],4950); assert.equal(s27['910.00.005'],110_000);
  assert.deepEqual(y27.deadlines[0],['Сдать декларацию','15.02.2028']);
  assert.throws(()=>build({declaration:declaration({year:2028})}),/2026–2027/);
  assert.equal(F.halfLabel(2027,2),'II полугодие 2027');
});

test('server stores declarations as a validated collection',async()=>{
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
    const save=(records,rev)=>db.query("SELECT public.save_user_collection($1,'declarations',$2::jsonb,$3) AS revision",[A,JSON.stringify(records),rev]);
    const rejected=promise=>assert.rejects(promise,e=>e.code==='23514');
    const ok=declaration();
    await save([ok],0);
    for(const patch of [{year:2028},{year:2026.5},{year:1e12},{period:3},{period:0},{form:'220.00'},{form:'100.00',period:2},{form:'300.00',period:5},{kind:'other'},{status:'done'},{data:[]},{data:'x'},{updatedAt:''}])
      await rejected(save([{...ok,...patch}],1));
    await rejected(save([{...ok,data:{blob:'x'.repeat(200001)}}],1));
    await save([ok,{...ok,id:'d2',year:2027,period:2,status:'submitted'},{...ok,id:'d3',form:'300.00',period:4},{...ok,id:'d4',form:'200.00',period:4},{...ok,id:'d5',form:'100.00',period:1}],1);
    assert.equal((await db.query("SELECT jsonb_array_length(records) AS n FROM public.user_collections WHERE name='declarations'")).rows[0].n,5);
    await assert.rejects(db.query("SELECT public.save_user_collection($1,'unknown','[]'::jsonb,0)",[A]));
  } finally { await db.close(); }
});

const D300 = require('../src/utils/declarations/form300.ts');
const D200 = require('../src/utils/declarations/form200.ts');
const D100 = require('../src/utils/declarations/form100.ts');
const V = require('../src/utils/vat.ts');
const common = {noticeNumber:'',noticeDate:'',director:'Иванов И.',ogdLocation:'6205',submitDate:'',currency:'KZT',resident:true};
const decl = (form,period,data,year=2026) => ({id:'x',form,year,period,kind:'regular',status:'draft',updatedAt:'',data:{...common,...data}});
const cell = (result,code,i=0) => { for(const s of result.sections) for(const r of s.rows) if(r.code===code){const c=r.cells[i];return c===null?null:'amount' in c?c.amount:'percent' in c?c.percent:'count' in c?c.count:c.text;} throw new Error('no line '+code); };
const LLP_VAT = {...LLP,tax_regime:'general',vat_payer:true};

test('300.00: turnover by rate, zero-rated and exempt, proportional and separate offset, excess',()=>{
  const sales=[V.withVat({date:'2026-10-05',amount:1160},'16'),V.withVat({date:'2026-11-15',amount:550},'10'),V.withVat({date:'2026-12-31',amount:500},'0'),
    V.withVat({date:'2026-12-01',amount:300},'none'),V.withVat({date:'2026-09-30',amount:116000},'16'),{date:'2026-11-01',amount:7}];
  const expenses=[V.withVat({date:'2026-10-10',amount:580},'16'),V.withVat({date:'2026-10-11',amount:200},'none')];
  const build=(data,company=LLP_VAT)=>D300.build300({declaration:decl('300.00',4,{...D300.emptyData300(company,{vatCertSeries:'60001',vatCertNumber:'0012345'}),...common,...data}),company,sales,expenses});
  const r=build({});
  assert.deepEqual(r.errors,[]); assert.equal(r.inputErrors,0);
  assert.deepEqual([cell(r,'300.00.001',0),cell(r,'300.00.001',1)],[1500,210]);
  assert.deepEqual([cell(r,'300.00.001 I 1',0),cell(r,'300.00.001 I 1',1),cell(r,'300.00.001 I 2',1)],[1000,160,50]);
  assert.equal(cell(r,'300.00.002'),500); assert.equal(cell(r,'300.00.005'),300);
  assert.equal(cell(r,'300.00.006'),2300); assert.equal(cell(r,'300.00.006 I'),2000);
  assert.equal(cell(r,'300.00.007',1),86.96); assert.equal(cell(r,'300.00.008',1),25);
  assert.equal(cell(r,'300.00.012',1),210);
  assert.deepEqual([cell(r,'300.00.013',0),cell(r,'300.00.013',1)],[500,80]);
  assert.equal(cell(r,'300.00.015'),200); assert.equal(cell(r,'300.00.021'),700); assert.equal(cell(r,'300.00.023',1),80);
  assert.equal(cell(r,'300.00.025 I',1),70);  // 80 × 86,96% = 69,57
  assert.equal(cell(r,'300.00.026 I',1),10);
  assert.equal(cell(r,'300.00.030 I',1),140); assert.equal(cell(r,'300.00.030 II',1),0);
  assert.equal(r.summary[0][1],140);
  assert.match(r.warnings.join(' '),/без указанной ставки НДС за квартал: 1/);
  assert.match(r.warnings.join(' '),/300\.01/); assert.match(r.warnings.join(' '),/300\.02/);
  assert.deepEqual(r.deadlines[0],['Сдать декларацию 300.00','15.02.2027']);
  const separate=build({method:'separate'});
  assert.equal(cell(separate,'300.00.025 II',1),80); assert.equal(cell(separate,'300.00.025 I',1),null); assert.equal(cell(separate,'300.00.030 I',1),130);
  const excess=build({inputVat:300,priorExcess:100});
  assert.equal(cell(excess,'300.00.025 I',1),261); assert.equal(cell(excess,'300.00.030 I',1),0); assert.equal(cell(excess,'300.00.030 II',1),51);
  assert.equal(cell(excess,'300.00.027 II',1),151); assert.match(excess.warnings.join(' '),/вручную/);
  assert.equal(D300.ledgerInputVat(expenses,2026,4),80);
  assert.match(build({},{...LLP_VAT,vat_payer:false}).errors.join(' '),/плательщиком НДС/);
  assert.equal(build({inputVat:NaN}).inputErrors,1);
});

const payroll=(month,status='Ожидается',gross=350000)=>({id:month,period:month+' 2026',status,employees:1,totalSalary:gross,taxes:0,netPayout:0,
  employeeEntries:[{id:'e1',name:'Сотрудник',position:'',grossSalary:gross,taxes:0,netSalary:0}]});
const payrolls=[payroll('Октябрь','Выплачено'),payroll('Ноябрь'),payroll('Декабрь'),payroll('Сентябрь','Отменено')];

test('200.00 and 200.01 from payrolls: monthly taxes and bases, social tax by regime, entrepreneur own payments',()=>{
  const build=(company,data={},period=4)=>D200.build200({declaration:decl('200.00',period,{...D200.emptyData200(company,2026),...common,...data}),company,payrolls});
  const llp=build({...LLP,tax_regime:'general'});
  assert.deepEqual(llp.errors,[]);
  assert.deepEqual([0,1,2,3].map(i=>cell(llp,'200.00.001',i)),[17825,17825,17825,53475]);
  assert.equal(cell(llp,'200.00.002',3),105000); assert.equal(cell(llp,'200.00.005',3),55440);
  assert.equal(cell(llp,'200.00.007',3),0); assert.equal(cell(llp,'200.00.008',3),47250);
  assert.equal(cell(llp,'200.00.010',3),31500); assert.equal(cell(llp,'200.00.011',3),21000); assert.equal(cell(llp,'200.00.013',3),36750);
  assert.equal(cell(llp,'200.00.004',3),0);
  assert.deepEqual([0,1,2].map(i=>cell(llp,'200.01.007',i)),[350000,0,0]);
  assert.equal(cell(llp,'200.01.001',3),1050000); assert.equal(cell(llp,'200.01.001 A',3),1050000);
  assert.equal(cell(llp,'200.01.008',0),178250); assert.equal(cell(llp,'200.01.016',0),308000);
  assert.equal(cell(llp,'200.01.017',0),315000); assert.equal(cell(llp,'200.01.019',0),350000); assert.equal(cell(llp,'200.01.020',0),350000);
  assert.ok(llp.header.some(([k,v])=>k.startsWith('Общая численность')&&v==='1 / 1 / 1'));
  assert.deepEqual(llp.deadlines[0],['Сдать декларацию 200.00','15.02.2027']);
  const simplified=build({...LLP,tax_regime:'simplified'});
  assert.equal(cell(simplified,'200.00.005',3),0); assert.equal(cell(simplified,'200.01.016',3),0);
  assert.match(simplified.warnings.join(' '),/ст\. 555/);
  assert.ok(simplified.header.some(([,v])=>v.startsWith('D')));
  const ip=build({...IP,tax_regime:'general'});
  assert.equal(cell(ip,'200.00.007',0),12975); // (1 employee + 2 for himself) × 4 325
  assert.equal(cell(ip,'200.00.005',3),0);
  assert.deepEqual(['200.00.004','200.00.009','200.00.012','200.00.014'].map(c=>cell(ip,c,0)),[8500,4250,5950,2975]);
  assert.equal(cell(ip,'200.01.012',3),255000); assert.equal(cell(ip,'200.01.021',0),119000);
  // Field 10 counts employees only; line 200.01.016 of an entrepreneur counts employees and himself.
  assert.ok(ip.header.some(([k,v])=>k.startsWith('Общая численность')&&v==='1 / 1 / 1'));
  assert.deepEqual([0,1,2,3].map(i=>cell(ip,'200.01.016',i)),[2,2,2,6]);
  assert.match(build({...IP,tax_regime:'general'},{ipIncome:[80000,85000,85000]}).errors.join(' '),/1 МЗП/);
  assert.match(build({...LLP,tax_regime:'general'},{foreignEmployees:[2,0,0]}).errors.join(' '),/Иностранцев/);
  assert.match(build({...LLP,tax_regime:'general'},{},3).warnings.join(' '),/нет ведомостей/);
  assert.match(build({...LLP,tax_regime:'mobile_app'}).errors.join(' '),/не формируется/);
});

test('100.00 and 100.01: income and deductions from the ledger, carried losses, CIT 20%, loss to carry',()=>{
  const sales=[V.withVat({date:'2026-03-01',amount:1_160_000},'16'),{date:'2026-05-01',amount:2_000_000},{date:'2025-12-31',amount:9e6}];
  const expenses=[V.withVat({date:'2026-04-01',amount:580_000},'16')];
  const ledger=D100.ledger100({year:2026,vatPayer:true,sales,expenses,payrolls:[payroll('Март','Выплачено')]});
  assert.deepEqual(ledger,{salesIncome:300_000_000n,purchases:50_000_000n,payrollExpenses:38_850_000n,taxes:1_848_000n});
  assert.equal(D100.ledger100({year:2026,vatPayer:false,sales,expenses,payrolls:[]}).purchases,58_000_000n);
  const build=(data,company={...LLP,tax_regime:'general'})=>D100.build100({declaration:decl('100.00',1,{...D100.emptyData100(company),...common,...data}),company,ledger});
  const r=build({carriedLosses:93_020,withheld:1_000});
  assert.deepEqual(r.errors,[]);
  assert.equal(cell(r,'100.01.001'),3_000_000); assert.equal(cell(r,'100.01.021'),3_000_000);
  assert.equal(cell(r,'100.01.022'),500_000); assert.equal(cell(r,'100.01.035'),388_500); assert.equal(cell(r,'100.01.037'),18_480);
  assert.equal(cell(r,'100.01.043'),906_980); assert.equal(cell(r,'100.01.045'),2_093_020); assert.equal(cell(r,'100.01.046'),0);
  assert.equal(cell(r,'100.01.054'),2_000_000); assert.equal(cell(r,'100.01.053'),0);
  assert.equal(cell(r,'100.01.055'),20); assert.equal(cell(r,'100.01.056'),400_000); assert.equal(cell(r,'100.01.057'),399_000);
  assert.equal(cell(r,'100.01.061'),399_000); assert.equal(cell(r,'100.00.001'),399_000);
  assert.deepEqual(r.deadlines,[['Сдать декларацию 100.00','31.03.2027'],['Уплатить КПН','12.04.2027']]); // 10.04.2027 is a Saturday
  const loss=build({salesIncome:100_000,carriedLosses:93_020,inventoryStart:10,inventoryEnd:10});
  assert.equal(cell(loss,'100.01.046'),-806_980); assert.equal(cell(loss,'100.01.053'),900_000); assert.equal(cell(loss,'100.00.001'),0);
  assert.match(build({},{...IP,tax_regime:'general'}).errors.join(' '),/220\.00/);
  assert.equal(build({otherIncome:-5}).inputErrors,1);
});

test('300.00 and 100.00: import VAT goes to 300.00.016 and offset, not to expenses; returns reduce turnover',()=>{
  const {signed}=require('../src/lib/returns.ts');
  const sales=[V.withVat({date:'2026-10-05',amount:11600},'16'),{...V.withVat({date:'2026-10-20',amount:1160},'16'),isReturn:true}].map(signed);
  const expenses=[V.withVat({date:'2026-10-10',amount:580},'16'),{date:'2026-10-12',amount:1600,importVat:true,customsValue:10000},{date:'2026-10-12',amount:700,...V.withVat({date:'',amount:700},'none'),date:'2026-10-12'}];
  const r=D300.build300({declaration:decl('300.00',4,{...D300.emptyData300(LLP_VAT,{vatCertSeries:'60001',vatCertNumber:'0012345'}),...common}),company:LLP_VAT,sales,expenses});
  assert.deepEqual(r.errors,[]);
  assert.deepEqual([cell(r,'300.00.001',0),cell(r,'300.00.001',1)],[9000,1440],'the return reduces the turnover and the VAT');
  assert.deepEqual([cell(r,'300.00.016',0),cell(r,'300.00.016',1)],[10000,1600]);
  assert.equal(cell(r,'300.00.013',1),80);
  assert.equal(cell(r,'300.00.021'),11200);
  assert.equal(cell(r,'300.00.023',1),1680);
  assert.doesNotMatch(r.warnings.join(' '),/Расходов без указанной ставки/);
  // For income tax import VAT taken to offset is not an expense.
  const {ledger100}=require('../src/utils/declarations/form100.ts');
  const payer=ledger100({year:2026,vatPayer:true,sales,expenses,payrolls:[]});
  const nonPayer=ledger100({year:2026,vatPayer:false,sales,expenses,payrolls:[]});
  assert.deepEqual([payer.salesIncome,nonPayer.salesIncome],[900000n,900000n]);
  assert.deepEqual([payer.purchases,nonPayer.purchases],[120000n,288000n],'a non-payer keeps import VAT in the cost');
});
