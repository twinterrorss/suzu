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
  assert.throws(()=>calculate({grossSalary:100,hasDisability:true}));
  assert.throws(()=>calculate({grossSalary:100.001}));
  const halfTiyn=calculate({grossSalary:1504.66,taxableIncomeYearToDate:36761500,applyBasicDeduction:false});
  assert.equal(halfTiyn.incomeTax,148.62);
  assert.equal(halfTiyn.netSalary,1175.48);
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
