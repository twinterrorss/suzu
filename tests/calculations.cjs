const {test} = require('node:test');
const assert = require('node:assert/strict');
const {calculateKazakhstanTaxes:calculate} = require('../src/utils/kazakhstanTaxCalculations.ts');
const {recalculatePayrolls} = require('../src/utils/payroll.ts');
const {withinDates} = require('../src/utils/dates.ts');

test('2026 salary: employee deductions exclude employer contributions',()=>{
  const result=calculate({grossSalary:350000});
  assert.equal(result.pensionContribution,35000);
  assert.equal(result.osmsContribution,7000);
  assert.equal(result.taxableIncome,178250);
  assert.equal(result.incomeTax,17825);
  assert.equal(result.totalDeductions,59825);
  assert.equal(result.netSalary,290175);
  assert.equal(result.socialContributions,15750);
  assert.equal(result.socialTax,18480);
  assert.equal(result.employerOsms,10500);
  assert.equal(result.employerPension,12250);
});
test('zero, caps, progressive threshold, supported scope and monetary rounding',()=>{
  const zero=calculate({grossSalary:0});
  for(const [name,value] of Object.entries(zero))if(name!=='year')assert.equal(value,0,name);
  const high=calculate({grossSalary:5000000,taxableIncomeYearToDate:8500*4325-1000});
  assert.equal(high.pensionContribution,425000);assert.equal(high.osmsContribution,34000);
  assert.equal(high.employerOsms,102000);assert.equal(high.employerPension,148750);
  assert.equal(high.incomeTax,Math.round((100+(high.taxableIncome-1000)*.15)*100)/100);
  const decimals=calculate({grossSalary:123456.78});
  assert.equal(Math.round((decimals.netSalary+decimals.totalDeductions)*100),12345678);
  for(const grossSalary of [-1,NaN,Infinity])assert.throws(()=>calculate({grossSalary}));
  assert.throws(()=>calculate({grossSalary:100,year:2025}));
  assert.throws(()=>calculate({grossSalary:100,year:2028}));
  assert.throws(()=>calculate({grossSalary:100,year:'2027'}));
  assert.throws(()=>calculate({grossSalary:100,hasDisability:true}));
  assert.throws(()=>calculate({grossSalary:100.001}));
  const halfTiyn=calculate({grossSalary:1504.66,taxableIncomeYearToDate:36761500,applyBasicDeduction:false});
  assert.equal(halfTiyn.incomeTax,148.62);
  assert.equal(halfTiyn.netSalary,1175.48);
});
test('2027 salary uses the 2027 MRP, MZP and the 4.5% employer pension rate',()=>{
  // MRP 4 693, MZP 110 000 (budget bill), ОПВР 4.5% (Social Code art. 251).
  const standard=calculate({grossSalary:350000,year:2027});
  assert.equal(standard.year,2027);
  assert.equal(standard.taxableIncome,167210); // 350 000 − 35 000 − 7 000 − 30 × 4 693
  assert.equal(standard.incomeTax,16721);
  assert.equal(standard.totalDeductions,58721);
  assert.equal(standard.netSalary,291279);
  assert.equal(standard.socialContributions,15750);
  assert.equal(standard.socialTax,18480);
  assert.equal(standard.employerOsms,10500);
  assert.equal(standard.employerPension,15750);
  const low=calculate({grossSalary:100000,year:2027}); // below the minimum wage
  assert.equal(low.incomeTax,0);assert.equal(low.socialContributions,5500);assert.equal(low.employerPension,4950);
  assert.equal(low.socialTax,5280);
  const high=calculate({grossSalary:6000000,year:2027});
  assert.equal(high.pensionContribution,550000);assert.equal(high.osmsContribution,44000);
  assert.equal(high.employerOsms,132000);assert.equal(high.employerPension,247500);assert.equal(high.socialContributions,38500);
  // Progressive threshold 8 500 × 4 693 = 39 890 500.
  const threshold=calculate({grossSalary:350000,year:2027,taxableIncomeYearToDate:39890500-1000});
  assert.equal(threshold.incomeTax,Math.round((100+(167210-1000)*.15)*100)/100);
  assert.deepEqual(calculate({grossSalary:350000}),calculate({grossSalary:350000,year:2026}),'inputs without a year are 2026');
});
test('tax year table: defaults, draft warning and supported years',()=>{
  const Y=require('../src/lib/taxYears.ts');
  assert.deepEqual(Y.SUPPORTED_TAX_YEARS,[2026,2027]);
  assert.equal(Y.defaultTaxYear(new Date(2026,10,27)),2026);
  assert.equal(Y.defaultTaxYear(new Date(2027,0,1)),2027);
  assert.equal(Y.defaultTaxYear(new Date(2030,0,1)),2027);
  assert.equal(Y.defaultTaxYear(new Date(2025,0,1)),2026);
  assert.equal(Y.draftYearWarning(2026),null);
  assert.match(Y.draftYearWarning(2027),/4\s693.*110\s000.*проект/);
  assert.throws(()=>Y.taxYear(2028),/2026–2027/);
});
const record=(id,period,status='Ожидается')=>({id,period,status,employees:0,totalSalary:0,taxes:0,netPayout:0,employeeEntries:[{id:'person',name:'Сотрудник',position:'',grossSalary:5000000,taxes:0,netSalary:0}]});
test('payroll recomputes chronological YTD even in reverse UI order and locks paid amounts',()=>{
  const months=['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь'];
  const records=recalculatePayrolls(months.map((m,i)=>record(String(i),m+' 2026')).reverse());
  assert.equal(records[0].period,'Октябрь 2026');
  assert.ok(records[0].taxes>records.at(-1).taxes);
  const paid=records.map((p,i)=>i===0?{...p,status:'Выплачено'}:p);
  assert.throws(()=>recalculatePayrolls(paid.map(p=>p.id==='0'?{...p,status:'Отменено'}:p)),/выплаченную/);
  assert.throws(()=>recalculatePayrolls([record('a','Январь 2026'),record('b','Январь 2026')]),/уже существует/);
});
test('payroll year-to-date income restarts in January of the next year',()=>{
  const {parsePayrollPeriod,payrollPeriod}=require('../src/utils/payroll.ts');
  const months=['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'];
  const rows=recalculatePayrolls([record('jan27','Январь 2027'),...months.map((m,i)=>record(String(i),m+' 2026'))]);
  const jan26=rows.find(r=>r.period==='Январь 2026'), dec26=rows.find(r=>r.period==='Декабрь 2026'), jan27=rows[0];
  assert.ok(dec26.taxes>jan26.taxes,'15% bracket reached by December 2026');
  const fresh=recalculatePayrolls([record('only','Январь 2027')])[0];
  assert.deepEqual(jan27.employeeEntries,fresh.employeeEntries,'January 2027 does not inherit 2026 income');
  assert.notEqual(jan27.taxes,jan26.taxes,'2027 indicators differ from 2026');
  // Opening income must match within a year, but may differ between years.
  const opening=(row,value)=>({...row,employeeEntries:row.employeeEntries.map(e=>({...e,openingTaxableIncome:value}))});
  recalculatePayrolls([opening(record('a','Март 2026'),1000),opening(record('b','Январь 2027'),0)]);
  assert.throws(()=>recalculatePayrolls([opening(record('a','Март 2027'),1000),opening(record('b','Январь 2027'),0)]),/совпадать/);
  assert.deepEqual(parsePayrollPeriod('Декабрь 2027'),{year:2027,month:11});
  assert.equal(payrollPeriod(2027,0),'Январь 2027');
  for(const bad of ['Январь 2028','Январь 2025','Январь','Jan 2026','Январь  2026',' Январь 2026']) assert.throws(()=>parsePayrollPeriod(bad),/2026–2027/,bad);
});
test('business date filters include both endpoints and reject invalid dates',()=>{
  const day=new Date(2026,9,11,12);
  assert.equal(withinDates('11.10.2026',day,day),true);
  assert.equal(withinDates('2026-10-11',day,day),true);
  assert.equal(withinDates('2026-10-12',undefined,day),false);
  assert.equal(withinDates('31.02.2026'),false);
});
test('CSV preserves Cyrillic, escapes quotes and blocks spreadsheet formulas',async()=>{
  const {downloadCsv}=require('../src/utils/exportData.ts');
  const oldDocument=global.document, oldCreate=URL.createObjectURL, oldRevoke=URL.revokeObjectURL;
  let blob,anchor;
  global.document={createElement:()=>anchor={click(){}}};
  URL.createObjectURL=value=>{blob=value;return 'blob:test';};URL.revokeObjectURL=()=>{};
  try{
    downloadCsv({title:'Отчёт',headers:['Клиент','Сумма'],rows:[['=1+1',12],['ИП "Тест"',-2]]});
    const text=await blob.text();assert.ok(text.includes('"\'=1+1";"12"'));assert.ok(text.includes('ИП ""Тест""'));assert.ok(text.includes('"-2"'));assert.equal(anchor.download,'Отчёт.csv');
  }finally{global.document=oldDocument;URL.createObjectURL=oldCreate;URL.revokeObjectURL=oldRevoke;}
});
