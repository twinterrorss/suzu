const {test} = require('node:test');
const assert = require('node:assert/strict');
require('./load.cjs');
const T = require('../src/utils/regimeTaxes.ts');

const calc = input => T.calculateRegimeTax(input);
const H1 = {kind:'half',year:2026,index:1}, H2 = {kind:'half',year:2026,index:2}, YEAR = {kind:'year',year:2026};
const month = (index, year=2026) => ({kind:'month',year,index});

test('simplified declaration: 4% by default, maslikhat range 2-6%, tiyn rounding, 600 000 MRP limit',()=>{
  const ip = calc({regime:'simplified',entityType:'ip',period:H1,income:10_000_000});
  assert.equal(ip.tax,400_000); assert.equal(ip.taxName,'ИПН'); assert.equal(ip.form,'910.00');
  assert.deepEqual(ip.deadlines,[['Сдать декларацию','17.08.2026'],['Уплатить налог','25.08.2026']]); // 15.08.2026 is a Saturday
  assert.deepEqual(ip.warnings,[]);
  const llp = calc({regime:'simplified',entityType:'too',period:H2,income:10_000_000,rate:3});
  assert.equal(llp.tax,300_000); assert.equal(llp.taxName,'КПН');
  assert.deepEqual(llp.deadlines,[['Сдать декларацию','15.02.2027'],['Уплатить налог','25.02.2027']]);
  assert.match(llp.warnings[0],/маслихата/);
  assert.equal(calc({regime:'simplified',entityType:'ip',period:H1,income:10_000_000,rate:4.1}).tax,410_000);
  assert.equal(calc({regime:'simplified',entityType:'ip',period:H1,income:0.13}).tax,0.01); // 0.0052 rounds half-up to a tiyn
  assert.equal(calc({regime:'simplified',entityType:'ip',period:H1,income:0.12}).tax,0);    // 0.0048
  for(const rate of [1.99,6.01,NaN,4.001]) assert.throws(()=>calc({regime:'simplified',entityType:'ip',period:H1,income:1,rate}),/от 2% до 6%/);
  // 600 000 MRP × 4 325 = 2 595 000 000 ₸ over the whole year.
  assert.deepEqual(calc({regime:'simplified',entityType:'ip',period:H2,income:95_000_000,incomeBeforePeriod:2_500_000_000}).warnings,[]);
  assert.match(calc({regime:'simplified',entityType:'ip',period:H2,income:95_000_000.01,incomeBeforePeriod:2_500_000_000}).warnings[0],/600\s000 МРП/);
  assert.throws(()=>calc({regime:'simplified',entityType:'ip',period:YEAR,income:1}),/Период не соответствует/);
});

test('general regime: CIT 20% for legal entities, progressive IIT 10/15% at 230 000 MRP for entrepreneurs',()=>{
  const llp = calc({regime:'general',entityType:'too',period:YEAR,income:50_000_000,expenses:30_000_000});
  assert.equal(llp.base,20_000_000); assert.equal(llp.tax,4_000_000); assert.equal(llp.taxName,'КПН'); assert.equal(llp.form,'100.00');
  const loss = calc({regime:'general',entityType:'ao',period:YEAR,income:1_000,expenses:1_500});
  assert.equal(loss.tax,0); assert.match(loss.warnings[0],/500,00/);
  // Threshold 230 000 × 4 325 = 994 750 000 ₸.
  const below = calc({regime:'general',entityType:'ip',period:YEAR,income:994_750_000});
  assert.equal(below.tax,99_475_000); assert.equal(below.rateLabel,'10%'); assert.equal(below.form,'220.00');
  const above = calc({regime:'general',entityType:'ip',period:YEAR,income:1_200_000_000,expenses:200_000_000});
  assert.equal(above.base,1_000_000_000);
  assert.equal(above.tax,99_475_000+787_500); assert.equal(above.rateLabel,'10% / 15%');
  assert.equal(calc({regime:'general',entityType:'other',period:YEAR,income:100}).taxName,'КПН');
});

test('mobile-app regime: 0% IIT, 4% social payments, monthly and yearly limits, payment by the 25th',()=>{
  const march = calc({regime:'mobile_app',entityType:'ip',period:month(3),income:1_000_000});
  assert.equal(march.tax,40_000); assert.equal(march.taxName,'Социальные платежи'); assert.equal(march.form,null);
  assert.deepEqual(march.deadlines,[['Уплатить через приложение','27.04.2026']]);
  assert.deepEqual(march.warnings,[]);
  assert.deepEqual(calc({regime:'mobile_app',entityType:'ip',period:month(12),income:1}).deadlines[0][1],'25.01.2027');
  assert.match(calc({regime:'mobile_app',entityType:'ip',period:month(1),income:1_297_500.01}).warnings[0],/300 МРП/);
  assert.equal(calc({regime:'mobile_app',entityType:'ip',period:month(1),income:1_297_500}).warnings.length,0);
  assert.match(calc({regime:'mobile_app',entityType:'ip',period:month(12),income:1_000_000,incomeBeforePeriod:14_570_000.01}).warnings.at(-1),/3\s600 МРП/);
  assert.throws(()=>calc({regime:'mobile_app',entityType:'too',period:month(1),income:1}),/только индивидуальные/);
});

test('farm regime and input validation',()=>{
  const farm = calc({regime:'farm',entityType:'ip',period:YEAR,income:10_000_000});
  assert.equal(farm.tax,50_000); assert.equal(farm.rateLabel,'0.5%');
  assert.throws(()=>calc({regime:'farm',entityType:'too',period:YEAR,income:1}),/только индивидуальные/);
  assert.throws(()=>calc({regime:'general',entityType:null,period:YEAR,income:1}),/организационно-правовую форму/);
  for(const income of [-1,0.001,Infinity,NaN]) assert.throws(()=>calc({regime:'general',entityType:'too',period:YEAR,income}),/тиына/);
});

test('periods and ledger aggregation by date',()=>{
  assert.deepEqual(T.periodBounds(month(2)),{from:'2026-02-01',to:'2026-02-28'});
  assert.deepEqual(T.periodBounds(H2),{from:'2026-07-01',to:'2026-12-31'});
  assert.throws(()=>T.periodBounds(month(13)),/месяц/);
  assert.equal(T.periodKindFor('simplified'),'half'); assert.equal(T.periodKindFor('mobile_app'),'month'); assert.equal(T.periodKindFor('farm'),'year');
  assert.deepEqual(T.defaultPeriod('simplified',new Date(2026,10,26)),H2);
  assert.deepEqual(T.defaultPeriod('mobile_app',new Date(2027,0,5)),month(1,2027));
  assert.deepEqual(T.defaultPeriod('mobile_app',new Date(2028,0,5)),month(12,2027),'after the last supported year');
  assert.deepEqual(T.defaultPeriod('simplified',new Date(2027,0,5),2026),H2,'a past year defaults to its last period');
  assert.deepEqual(T.defaultPeriod('general',new Date(2026,10,26),2027),{kind:'year',year:2027});
  assert.throws(()=>T.periodBounds({kind:'year',year:2028}),/2026–2027/);
  assert.equal(T.periodLabel(H1),'I полугодие 2026');
  const records=[
    {date:'2026-01-01',amount:100.10},{date:'30.06.2026',amount:0.2},{date:'2026-07-01',amount:5},
    {date:'31.12.2025',amount:1000},{date:'not a date',amount:7},{date:'2026-06-31',amount:9},
  ];
  assert.deepEqual(T.sumByDate(records,'2026-01-01','2026-06-30'),{total:100.3,count:2,invalid:2});
  assert.equal(T.yearToDateBefore(records,H2),100.3);
  assert.equal(T.yearToDateBefore(records,H1),0);
  assert.equal(T.yearToDateBefore(records,month(7)),100.3);
});

test('2027: MRP 4 693 for limits and thresholds, deadlines in the next year, draft warning',()=>{
  const H2_27={kind:'half',year:2027,index:2};
  const ip=calc({regime:'simplified',entityType:'ip',period:H2_27,income:10_000_000});
  assert.equal(ip.tax,400_000);
  assert.deepEqual(ip.deadlines,[['Сдать декларацию','15.02.2028'],['Уплатить налог','25.02.2028']]);
  assert.match(ip.warnings[0],/проект/);
  assert.equal(ip.warnings.length,1);
  // 600 000 × 4 693 = 2 815 800 000 ₸: above the 2026 limit, within the 2027 one.
  assert.equal(calc({regime:'simplified',entityType:'ip',period:H2_27,income:100_000_000,incomeBeforePeriod:2_700_000_000}).warnings.length,1);
  assert.match(calc({regime:'simplified',entityType:'ip',period:H2_27,income:115_800_000.01,incomeBeforePeriod:2_700_000_000}).warnings[1],/600\s000 МРП/);
  // IIT threshold 230 000 × 4 693 = 1 079 390 000 ₸.
  const ipGeneral=calc({regime:'general',entityType:'ip',period:{kind:'year',year:2027},income:1_079_390_000});
  assert.equal(ipGeneral.tax,107_939_000); assert.equal(ipGeneral.rateLabel,'10%');
  assert.deepEqual(calc({regime:'mobile_app',entityType:'ip',period:month(12,2027),income:1}).deadlines[0][1],'25.01.2028');
  assert.deepEqual(calc({regime:'mobile_app',entityType:'ip',period:month(3,2027),income:1}).deadlines[0][1],'26.04.2027') // 25.04.2027 is a Sunday;
  assert.equal(T.periodLabel(H2_27),'II полугодие 2027');
  assert.deepEqual(T.periodBounds(month(2,2028-1)),{from:'2027-02-01',to:'2027-02-28'});
  assert.equal(T.yearToDateBefore([{date:'2026-12-31',amount:5},{date:'2027-03-01',amount:7}],H2_27),7);
});
