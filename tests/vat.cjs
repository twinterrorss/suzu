const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {PGlite} = require('@electric-sql/pglite');
const {root} = require('./load.cjs');
const V = require('../src/utils/vat.ts');
const {taxDeadline} = require('../src/utils/dates.ts');

const A='00000000-0000-4000-8000-000000000001';

test('VAT extracted from gross amounts by rate, half-up to a tiyn',()=>{
  assert.equal(V.vatFromGross(1160,'16'),160);
  assert.equal(V.vatFromGross(100,'16'),13.79);   // 13.793…
  assert.equal(V.vatFromGross(0.07,'16'),0.01);   // 0.00965…
  assert.equal(V.vatFromGross(110,'10'),10);
  assert.equal(V.vatFromGross(105,'5'),5);
  assert.equal(V.vatFromGross(1000,'0'),0);
  assert.equal(V.vatFromGross(1000,'none'),0);
  for(const amount of [-1,NaN,0.001]) assert.throws(()=>V.vatFromGross(amount,'16'));
  assert.deepEqual(V.withVat({amount:1160,id:'x'},'16'),{amount:1160,id:'x',vatRate:'16',vatAmount:160});
  assert.equal(V.defaultVatRate(true),'16'); assert.equal(V.defaultVatRate(false),'none'); assert.equal(V.defaultVatRate(null),'none');
  assert.equal(V.isVatRate('12'),false); assert.equal(V.isVatRate(16),false); assert.equal(V.isVatRate('none'),true);
  assert.equal(V.vatRateError('5',2026),null);
  assert.match(V.vatRateError('5',2027),/10%/);
  assert.equal(V.vatRateError('10',2027),null);
});

test('quarters, form 300.00 deadlines moved past weekends',()=>{
  assert.deepEqual(V.quarterBounds({year:2026,quarter:1}),{from:'2026-01-01',to:'2026-03-31'});
  assert.deepEqual(V.quarterBounds({year:2027,quarter:4}),{from:'2027-10-01',to:'2027-12-31'});
  assert.throws(()=>V.quarterBounds({year:2028,quarter:1}),/2026–2027/);
  assert.throws(()=>V.quarterBounds({year:2026,quarter:5}),/квартал/);
  // 15.11.2026 is a Sunday.
  assert.deepEqual(V.vatDeadlines({year:2026,quarter:3}),[['Сдать декларацию 300.00','16.11.2026'],['Уплатить НДС','25.11.2026']]);
  assert.deepEqual(V.vatDeadlines({year:2026,quarter:4}),[['Сдать декларацию 300.00','15.02.2027'],['Уплатить НДС','25.02.2027']]);
  assert.deepEqual(V.vatDeadlines({year:2026,quarter:1}),[['Сдать декларацию 300.00','15.05.2026'],['Уплатить НДС','25.05.2026']]);
  assert.equal(taxDeadline(2026,8,15),'17.08.2026'); assert.equal(taxDeadline(2026,13,25),'25.01.2027');
  assert.deepEqual(V.defaultQuarter(new Date(2026,10,27)),{year:2026,quarter:4});
  assert.deepEqual(V.defaultQuarter(new Date(2027,1,1)),{year:2027,quarter:1});
  assert.deepEqual(V.defaultQuarter(new Date(2027,1,1),2026),{year:2026,quarter:4});
  assert.equal(V.quarterLabel({year:2027,quarter:2}),'II квартал 2027');
});

test('quarterly return: output VAT by rate, input VAT, payable or excess, legacy records flagged',()=>{
  const sales=[
    V.withVat({date:'2026-10-05',amount:1160},'16'),
    V.withVat({date:'15.11.2026',amount:550},'10'),
    V.withVat({date:'2026-12-31',amount:500},'0'),
    V.withVat({date:'2026-12-01',amount:300},'none'),
    V.withVat({date:'2026-09-30',amount:116000},'16'),   // previous quarter
    {date:'2026-11-01',amount:999},                      // saved before VAT fields existed
    {date:'not a date',amount:5,vatRate:'16',vatAmount:0.69},
  ];
  const Q4={year:2026,quarter:4};
  const totals=V.summarizeVat(sales,'2026-10-01','2026-12-31');
  assert.deepEqual(totals.byRate['16'],{gross:1160,vat:160,count:1});
  assert.deepEqual(totals.byRate['10'],{gross:550,vat:50,count:1});
  assert.equal(totals.vat,210); assert.equal(totals.missing,1); assert.equal(totals.invalidDates,1);
  const payable=V.calculateVatReturn({period:Q4,sales:totals,inputVat:60.5});
  assert.equal(payable.outputVat,210); assert.equal(payable.payable,149.5); assert.equal(payable.excess,0);
  assert.deepEqual(payable.rows.find(r=>r[0].startsWith('Облагаемый оборот 16%')),['Облагаемый оборот 16%, без НДС',V.formatMoney(1000)]);
  assert.ok(payable.rows.some(r=>r[0]==='Оборот без НДС (освобождённый)'));
  assert.ok(payable.rows.some(r=>r[0]==='НДС к уплате'&&r[1]===V.formatMoney(149.5)));
  assert.match(payable.warnings.join(' '),/без указанной ставки НДС за квартал: 1/);
  assert.match(payable.warnings.join(' '),/нераспознанной датой: 1/);
  const excess=V.calculateVatReturn({period:Q4,sales:totals,inputVat:300});
  assert.equal(excess.payable,0); assert.equal(excess.excess,90);
  assert.ok(excess.rows.some(r=>r[0]==='Превышение НДС в зачёт'));
  assert.match(excess.warnings.join(' '),/ст\. 502/);
  assert.match(V.calculateVatReturn({period:{year:2027,quarter:1},sales:V.summarizeVat([],'2027-01-01','2027-03-31'),inputVat:0}).warnings[0],/проект/);
  assert.throws(()=>V.calculateVatReturn({period:Q4,sales:totals,inputVat:-1}));
});

test('registration threshold 10 000 MRP and income net of VAT',()=>{
  const sales=[{date:'2026-01-10',amount:43_000_000},{date:'2025-12-31',amount:9_000_000},{date:'2026-06-01',amount:250_000}];
  assert.deepEqual(V.yearTurnover(sales,2026),{turnover:43_250_000,threshold:43_250_000,exceeded:false});
  assert.equal(V.yearTurnover([...sales,{date:'2026-12-31',amount:0.01}],2026).exceeded,true);
  assert.equal(V.yearTurnover(sales,2026,'2026-05-31').turnover,43_000_000);
  assert.equal(V.yearTurnover([V.withVat({date:'2026-02-01',amount:1160},'16')],2026).turnover,1000);
  assert.equal(V.yearTurnover([],2027).threshold,46_930_000);
  const records=[V.withVat({date:'2026-02-01',amount:1160},'16'),{date:'2026-02-01',amount:100}];
  assert.deepEqual(V.netOfVat(records,true).map(r=>r.amount),[1000,100]);
  assert.deepEqual(V.netOfVat(records,false).map(r=>r.amount),[1160,100]);
});

async function setup() {
  const db=new PGlite();
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
    CREATE TABLE auth.users(id uuid PRIMARY KEY,raw_user_meta_data jsonb DEFAULT '{}');
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    GRANT USAGE ON SCHEMA auth,public TO authenticated,anon;`);
  const dir=path.join(root,'supabase/migrations');
  for(const file of fs.readdirSync(dir).filter(f=>f.endsWith('.sql')).sort()) await db.exec(fs.readFileSync(path.join(dir,file),'utf8'));
  await db.query('INSERT INTO auth.users(id) VALUES ($1)',[A]);
  await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)",[A]);
  await db.exec('SET ROLE authenticated');
  return db;
}
const rejected=(promise,pattern)=>assert.rejects(promise,error=>error.code==='23514'&&(!pattern||pattern.test(error.message)));
const save=(db,name,records,rev)=>db.query('SELECT public.save_user_collection($1,$2,$3::jsonb,$4) AS revision',[A,name,JSON.stringify(records),rev]);
const setPayer=async(db,payer)=>db.query("UPDATE public.profiles SET tax_regime='general', entity_type='too', vat_payer=$2 WHERE id=$1",[A,payer]);

test('server: VAT formula parity, sales VAT only for payers, verbatim records survive deregistration, invoices',async()=>{
  const db=await setup();
  try {
    const amounts=Array.from({length:600},(_,i)=>((i*7919+3)%10000000+1)/100);
    for(const rate of ['16','10','5']){
      const rows=(await db.query('SELECT public.vat_from_gross(value::numeric,$2) AS vat FROM jsonb_array_elements_text($1::jsonb)',[JSON.stringify(amounts),rate])).rows;
      rows.forEach((row,i)=>assert.equal(Number(row.vat),V.vatFromGross(amounts[i],rate),rate+'% of '+amounts[i]));
    }
    const sale=(id,amount,rate)=>V.withVat({id,amount,invoiceNumber:'1',client:'Клиент',date:'2026-11-27',status:'оплачено',paymentMethod:'Банк'},rate);
    const legacy={id:'old',amount:500,invoiceNumber:'0',client:'Клиент',date:'2026-01-10',status:'оплачено',paymentMethod:'Банк'};
    // Not a VAT payer: only «without VAT» sales.
    await rejected(save(db,'sales',[sale('s1',1160,'16')],0),/плательщик НДС/);
    await save(db,'sales',[legacy,sale('s0',300,'none')],0);
    await setPayer(db,true);
    await save(db,'sales',[legacy,sale('s0',300,'none'),sale('s1',1160,'16')],1);
    await rejected(save(db,'sales',[{...sale('s1',1160,'16'),vatAmount:150}],2),/не соответствует/);
    await rejected(save(db,'sales',[{...sale('s1',1160,'16'),vatRate:'12'}],2),/ставка/);
    await rejected(save(db,'sales',[{...sale('s1',1160,'16'),vatAmount:'160'}],2),/ставка/);
    await rejected(save(db,'sales',[{...sale('s1',1160,'16'),amount:1200}],2),/не соответствует/);
    const {vatAmount,...rateOnly}=sale('s1',1160,'16');
    await rejected(save(db,'sales',[rateOnly],2));
    // After deregistration the stored VAT sale stays, a new one is rejected.
    await setPayer(db,false);
    const kept=[legacy,sale('s0',300,'none'),sale('s1',1160,'16')];
    await save(db,'sales',[...kept,sale('s2',100,'none')],2);
    await rejected(save(db,'sales',[...kept,sale('s3',116,'16')],3),/плательщик НДС/);
    // Expenses record the supplier's VAT whatever the company status.
    await save(db,'expenses',[V.withVat({id:'e1',title:'Аренда',category:'Офис',date:'2026-11-01',amount:58000,status:'оплачено'},'16')],0);
    await rejected(save(db,'expenses',[{...V.withVat({id:'e1',title:'Аренда',category:'Офис',date:'2026-11-01',amount:58000,status:'оплачено'},'16'),vatAmount:1}],1));
    // A return keeps a positive amount with isReturn: true; import VAT is an expense without a rate.
    const rent=V.withVat({id:'e1',title:'Аренда',category:'Офис',date:'2026-11-01',amount:58000,status:'оплачено'},'16');
    const importVat={id:'e2',title:'НДС на импорт, ГТД 1',category:'Таможенные платежи',date:'2026-11-02',amount:1600,status:'оплачено',importVat:true,customsValue:10000};
    await save(db,'expenses',[rent,{...rent,id:'e3',isReturn:true},importVat],1);
    await rejected(save(db,'expenses',[{...rent,id:'e3',isReturn:false}],2),/возврата/);
    await rejected(save(db,'expenses',[{...rent,id:'e3',amount:-58000,vatAmount:-8000,isReturn:true}],2));
    await rejected(save(db,'expenses',[{...importVat,vatRate:'none',vatAmount:0}],2),/нет ставки/);
    await rejected(save(db,'expenses',[{...importVat,customsValue:-1}],2),/таможенная стоимость/);
    await rejected(save(db,'expenses',[{...rent,customsValue:1}],2),/только у НДС на импорт/);
    await rejected(save(db,'sales',[{...sale('s9',100,'none'),importVat:true}],3),/только у расходов/);

    const insert=(rate,vat,amount=1160)=>db.query("INSERT INTO public.invoices(user_id,number,client,date,amount,vat_rate,vat_amount) VALUES ($1,'СЧ','Клиент','2026-11-27',$2,$3,$4)",[A,amount,rate,vat]);
    await insert(null,null);
    await insert('none',0);
    await rejected(insert('16',160),/плательщик НДС/);
    await setPayer(db,true);
    await insert('16',160);
    await assert.rejects(insert('16',150),e=>e.code==='23514');
    await assert.rejects(insert('16',null),e=>e.code==='23514');
    await assert.rejects(insert(null,160),e=>e.code==='23514');
    await assert.rejects(insert('none',null),e=>e.code==='23514');
    await assert.rejects(insert('12',0),e=>e.code==='23514');
    await assert.rejects(db.query("UPDATE public.invoices SET amount=2000 WHERE vat_rate='16'"),e=>e.code==='23514');
    await db.query("UPDATE public.invoices SET amount=2320, vat_amount=320 WHERE vat_rate='16'");
    await setPayer(db,false);
    await db.query("UPDATE public.invoices SET status='Оплачен' WHERE vat_rate='16'"); // status changes stay possible
    assert.equal((await db.query("SELECT count(*)::int AS n FROM public.invoices")).rows[0].n,3);
    // An invoice transferred from 1C keeps its reference, once per user.
    const fromOneC=ref=>db.query("INSERT INTO public.invoices(user_id,number,client,date,amount,source1c) VALUES ($1,'РМШ-1','Клиент','2026-11-27',100,$2)",[A,ref]);
    await fromOneC('e8c63ba4-f6cc-11df-9a6f-001111589bce');
    await assert.rejects(fromOneC('e8c63ba4-f6cc-11df-9a6f-001111589bce'),e=>e.code==='23505');
    await assert.rejects(fromOneC(''),e=>e.code==='23514');
    await fromOneC(null);
  } finally { await db.close(); }
});

test('returns count with a minus: income, VAT, input VAT and the 910 income of the period go down',()=>{
  const {signed,signedAmount}=require('../src/lib/returns.ts');
  const {halfYearIncome}=require('../src/utils/declarations/form910.ts');
  const {ledgerInputVat}=require('../src/utils/declarations/form300.ts');
  const sale={id:'s1',date:'10.02.2026',amount:1160,vatRate:'16',vatAmount:160};
  const back={id:'s2',date:'20.02.2026',amount:116,vatRate:'16',vatAmount:16,isReturn:true};
  assert.deepEqual(signed(back),{...back,amount:-116,vatAmount:-16});
  assert.equal(signed(sale),sale,'other records are left as they are');
  assert.equal(signedAmount(back),-116);
  const ledger=[sale,back].map(signed);
  const totals=V.summarizeVat(ledger,'2026-01-01','2026-03-31');
  assert.deepEqual([totals.byRate['16'].gross,totals.byRate['16'].vat,totals.vat],[1044,144,144]);
  assert.deepEqual(V.netOfVat(ledger,true).map(r=>r.amount),[1000,-100],'the VAT of a return is removed too');
  assert.equal(halfYearIncome(ledger,2026,1),900);
  assert.equal(ledgerInputVat([{date:'01.02.2026',amount:5800,vatRate:'16',vatAmount:800},{date:'05.02.2026',amount:1160,vatRate:'16',vatAmount:160,isReturn:true}].map(signed),2026,1),640);
});
