const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {PGlite} = require('@electric-sql/pglite');
const {root} = require('./load.cjs');
const {calculateKazakhstanTaxes,MAX_MONEY,sumMoney} = require('../src/utils/kazakhstanTaxCalculations.ts');
const {recalculatePayrolls, MONTHS} = require('../src/utils/payroll.ts');
const A='00000000-0000-4000-8000-000000000001', B='00000000-0000-4000-8000-000000000002';
const migrationDir=path.join(root,'supabase/migrations');
const financialMigration='20261031000000_authoritative_financial_validation.sql';
async function setup(beforeFinancial=false) {
  const db=new PGlite();
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
    CREATE TABLE auth.users(id uuid PRIMARY KEY,raw_user_meta_data jsonb DEFAULT '{}');
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    GRANT USAGE ON SCHEMA auth,public TO authenticated,anon;`);
  for(const filename of fs.readdirSync(migrationDir).filter(f=>f.endsWith('.sql')).sort()) {
    if(beforeFinancial && filename>=financialMigration) continue;
    await db.exec(fs.readFileSync(path.join(migrationDir,filename),'utf8'));
  }
  await db.query('INSERT INTO auth.users(id) VALUES ($1),($2)',[A,B]);
  return db;
}
async function login(db,id=A) {
  await db.exec('RESET ROLE');
  await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)",[id]);
  await db.exec('SET ROLE authenticated');
}
const save=(db,name,records,rev=0,owner=A)=>db.query('SELECT public.save_user_collection($1,$2,$3::jsonb,$4) AS revision',[owner,name,JSON.stringify(records),rev]);
const rejected=promise=>assert.rejects(promise,error=>error.code==='23514');
const taxRecord=(input,id='tax',period='2026-10-01')=>({...calculateKazakhstanTaxes(input),id,calculation_input:input,calculation_period:period,created_at:'2026-10-31T00:00:00Z',updated_at:'2026-10-31T00:00:00Z'});
const payroll=(id,month,salary=350000,year=2026)=>({id,period:MONTHS[month]+' '+year,status:'Ожидается',employeeEntries:[{id:'employee',name:'Тестовый сотрудник',position:'Бухгалтер',grossSalary:salary,taxes:0,netSalary:0}]});

test('server recomputes salary from inputs and rejects coherent forged tax totals atomically',async()=>{
  const db=await setup();
  try {
    const fixtures=JSON.parse(fs.readFileSync(path.join(root,'tests/fixtures/accountant-cases.json'),'utf8'));
    for(const fixture of fixtures.cases) {
      const sql=(await db.query('SELECT public.calculate_salary($1::jsonb) AS result',[JSON.stringify(fixture.input)])).rows[0].result;
      assert.deepEqual(sql,fixture.expected,fixture.id+' SQL');
      assert.deepEqual(calculateKazakhstanTaxes(fixture.input),fixture.expected,fixture.id+' browser');
    }
    // Independent NUMERIC and integer-tiyn implementations must agree around
    // half-tiyn boundaries, not only on rounded example salaries.
    const samples=Array.from({length:1000},(_,i)=>({grossSalary:((i*7919+5)%100000000)/100,year:i%3===0?2027:2026,taxableIncomeYearToDate:i%3===0?39890500-1000:36761500,applyBasicDeduction:i%2===0,employerPensionEligible:i%5!==0}));
    const sqlSamples=(await db.query('SELECT public.calculate_salary(value) AS result FROM jsonb_array_elements($1::jsonb)',[JSON.stringify(samples)])).rows;
    for(let i=0;i<samples.length;i++) assert.deepEqual(calculateKazakhstanTaxes(samples[i]),sqlSamples[i].result,'rounding sample '+i);
    await login(db);
    const original=taxRecord({grossSalary:350000});
    await save(db,'tax_calculations',[original]);
    const before=(await db.query('SELECT records,revision FROM public.user_collections')).rows;
    const auditBefore=(await db.query('SELECT count(*) AS n FROM public.audit_trail')).rows[0].n;
    // Sums still reconcile, but do not correspond to the salary and input flags.
    await rejected(save(db,'tax_calculations',[{...original,incomeTax:0,totalDeductions:42000,netSalary:308000}],1));
    await rejected(save(db,'tax_calculations',[{...original,employerOsms:0}],1));
    await rejected(save(db,'tax_calculations',[{...original,calculation_input:{grossSalary:350000,applyBasicDeduction:false}}],1));
    await rejected(save(db,'tax_calculations',[{...original,calculation_input:{grossSalary:350000,year:2027}}],1));
    await rejected(save(db,'tax_calculations',[{...original,calculation_input:{grossSalary:350000,applyBasicDeduction:null}}],1));
    await rejected(save(db,'tax_calculations',[{...original,calculation_input:{grossSalary:350000.001}}],1));
    await rejected(save(db,'tax_calculations',[{...original,calculation_period:'2027-01-01'}],1));
    assert.deepEqual((await db.query('SELECT records,revision FROM public.user_collections')).rows,before);
    assert.equal((await db.query('SELECT count(*) AS n FROM public.audit_trail')).rows[0].n,auditBefore);
    await assert.rejects(db.query("SELECT public.calculate_salary('{\"grossSalary\":350000}')"),e=>e.code==='42501');
    await save(db,'tax_calculations',[taxRecord({grossSalary:350000,applyBasicDeduction:false,employerPensionEligible:false})],1);
    // 2027 is accepted when the input year matches the month; other years are not.
    const next=taxRecord({grossSalary:350000,year:2027},'tax-2027','2027-01-01');
    await save(db,'tax_calculations',[next],2);
    await rejected(save(db,'tax_calculations',[{...next,calculation_period:'2026-12-01'}],3));
    await rejected(save(db,'tax_calculations',[{...taxRecord({grossSalary:350000}),calculation_period:'2028-01-01'}],3));
    await rejected(save(db,'tax_calculations',[{...next,calculation_input:{grossSalary:350000,year:2028}}],3));
    await rejected(save(db,'tax_calculations',[{...next,calculation_input:{grossSalary:350000,year:2027.5}}],3));
    await rejected(save(db,'tax_calculations',[{...next,calculation_input:{grossSalary:350000,year:'2027'}}],3));
    await rejected(save(db,'tax_calculations',[{...next,...calculateKazakhstanTaxes({grossSalary:350000}),year:2027}],3));
  } finally {await db.close();}
});

test('server enforces payroll chronology, consistent opening income and explicit paid reopening',async()=>{
  const db=await setup();
  try {
    await login(db);
    const records=recalculatePayrolls(MONTHS.slice(0,10).map((_,i)=>payroll('p'+i,i,5000000)).reverse());
    await save(db,'payroll',records);
    await rejected(save(db,'payroll',[...records,{...records[0],id:'duplicate-month'}],1));
    const differentOpening=structuredClone(records);
    differentOpening[0].employeeEntries[0].openingTaxableIncome=100;
    await rejected(save(db,'payroll',differentOpening,1));
    const forged=structuredClone(records);
    forged[0].employeeEntries[0].taxes=0;
    forged[0].employeeEntries[0].netSalary=5000000;
    forged[0].taxes=0;forged[0].netPayout=5000000;
    await rejected(save(db,'payroll',forged,1));
    const paid=records.map((row,i)=>i===0?{...row,status:'Выплачено'}:row);
    await save(db,'payroll',paid,1);
    await rejected(save(db,'payroll',paid.slice(1),2));
    await rejected(save(db,'payroll',paid.map((row,i)=>i===0?{...row,status:'Отменено'}:row),2));
    const edited=structuredClone(paid);
    edited[0].status='Ожидается';edited[0].employeeEntries[0].grossSalary=4000000;
    await rejected(save(db,'payroll',recalculatePayrolls(edited),2));
    const earlierChanged=structuredClone(paid);
    earlierChanged.at(-1).status='Отменено';
    await rejected(save(db,'payroll',earlierChanged,2));
    const reopened=paid.map((row,i)=>i===0?{...row,status:'Ожидается'}:row);
    await save(db,'payroll',reopened,2);
    await save(db,'payroll',recalculatePayrolls(edited),3);
    assert.equal((await db.query("SELECT revision FROM public.user_collections WHERE name='payroll'")).rows[0].revision,4);
    await save(db,'payroll',[],4);
    // Across the year boundary: 2027 income starts from zero, 2028 is not supported.
    const twoYears=recalculatePayrolls([payroll('j27',0,5000000,2027),...MONTHS.map((_,i)=>payroll('m'+i,i,5000000))]);
    await save(db,'payroll',twoYears,5);
    const fresh=recalculatePayrolls([payroll('j27',0,5000000,2027)])[0];
    assert.deepEqual(twoYears[0],fresh);
    // A January 2027 entry computed with the 2026 year-to-date income (15% bracket) is rejected.
    const ytd2026=sumMoney(twoYears.slice(1).map(r=>r.employeeEntries[0].taxableIncome));
    const carriedTax=calculateKazakhstanTaxes({grossSalary:5000000,year:2027,taxableIncomeYearToDate:ytd2026});
    assert.ok(carriedTax.totalDeductions>fresh.taxes,'the carried-over income would push January 2027 into the 15% bracket');
    const carried=structuredClone(twoYears);
    Object.assign(carried[0].employeeEntries[0],{taxes:carriedTax.totalDeductions,netSalary:carriedTax.netSalary,taxableIncome:carriedTax.taxableIncome});
    Object.assign(carried[0],{taxes:carriedTax.totalDeductions,netPayout:carriedTax.netSalary});
    await rejected(save(db,'payroll',carried,6));
    await rejected(save(db,'payroll',[{...fresh,period:'Январь 2028'}],6));
    await rejected(save(db,'payroll',[{...fresh,period:'Январь'}],6));
  } finally {await db.close();}
});

test('money limits preserve exact cents and reject oversized totals and yearly accumulation in both engines',async()=>{
  const db=await setup();
  try {
    assert.equal(MAX_MONEY,1_000_000_000_000);
    for(const salary of [MAX_MONEY,MAX_MONEY-0.01,MAX_MONEY-0.02,MAX_MONEY-0.99,MAX_MONEY-1000.01]) {
      const input={grossSalary:salary};
      const actual=calculateKazakhstanTaxes(input);
      const expected=(await db.query('SELECT public.calculate_salary($1::jsonb) AS result',[JSON.stringify(input)])).rows[0].result;
      assert.deepEqual(actual,expected,'upper-bound salary '+salary);
    }
    for(const input of [
      {grossSalary:MAX_MONEY+0.01},
      {grossSalary:90071992547408.98},
      {grossSalary:0,taxableIncomeYearToDate:MAX_MONEY+0.01},
      {grossSalary:350000,taxableIncomeYearToDate:MAX_MONEY},
    ]) {
      assert.throws(()=>calculateKazakhstanTaxes(input));
      await rejected(db.query('SELECT public.calculate_salary($1::jsonb)',[JSON.stringify(input)]));
    }
    const priorAtLimit={grossSalary:0,taxableIncomeYearToDate:MAX_MONEY};
    assert.deepEqual(calculateKazakhstanTaxes(priorAtLimit),(await db.query('SELECT public.calculate_salary($1::jsonb) AS result',[JSON.stringify(priorAtLimit)])).rows[0].result);
    assert.equal(sumMoney([MAX_MONEY-0.01,0.01]),MAX_MONEY);
    assert.throws(()=>sumMoney([MAX_MONEY,0.01]));
    const salary=MAX_MONEY/2+0.01;
    const salaryResult=calculateKazakhstanTaxes({grossSalary:salary});
    const oversized={id:'oversized',period:'Январь 2026',status:'Ожидается',employees:2,totalSalary:MAX_MONEY+0.02,taxes:sumMoney([salaryResult.totalDeductions,salaryResult.totalDeductions]),netPayout:sumMoney([salaryResult.netSalary,salaryResult.netSalary]),employeeEntries:['one','two'].map(id=>({id,name:id,position:'',grossSalary:salary,taxes:salaryResult.totalDeductions,netSalary:salaryResult.netSalary,taxableIncome:salaryResult.taxableIncome}))};
    assert.throws(()=>recalculatePayrolls([oversized]));
    const cumulative=[payroll('jan',0,MAX_MONEY/2+1000000),payroll('feb',1,MAX_MONEY/2+1000000)];
    assert.throws(()=>recalculatePayrolls(cumulative));
    const individuallyValid=cumulative.map(row=>recalculatePayrolls([row])[0]);
    await login(db);
    await rejected(save(db,'payroll',[oversized]));
    await rejected(save(db,'payroll',individuallyValid));
    assert.equal((await db.query('SELECT * FROM public.user_collections')).rows.length,0);
  } finally {await db.close();}
});

test('each owner table blocks another account read update delete and owner/parent substitution',async()=>{
  const db=await setup();
  try {
    await login(db);
    const client=(await db.query("INSERT INTO public.clients(user_id,type,name,bin_iin) VALUES ($1,'too','Клиент A','123456789012') RETURNING id",[A])).rows[0].id;
    const invoice=(await db.query("INSERT INTO public.invoices(user_id,number,client,date,amount) VALUES ($1,'СЧ-1','Клиент A','2026-10-31',100) RETURNING id",[A])).rows[0].id;
    const account=(await db.query("INSERT INTO public.chart_of_accounts(user_id,account_code,account_name,account_type) VALUES ($1,'1000','Касса','Assets') RETURNING id",[A])).rows[0].id;
    const category=(await db.query("INSERT INTO public.expense_categories(user_id,name) VALUES ($1,'Аренда') RETURNING id",[A])).rows[0].id;
    await db.query("INSERT INTO public.profiles(id,full_name) VALUES ($1,'Владелец A') ON CONFLICT(id) DO UPDATE SET full_name=excluded.full_name",[A]);
    const collections={
      sales:[{id:'sale',amount:100,invoiceNumber:'ИНВ-1',client:'Клиент A',date:'2026-10-31',status:'ожидание',paymentMethod:'Банк'}],
      expenses:[{id:'expense',title:'Аренда',category:'Офис',date:'2026-10-31',amount:100,status:'оплачено'}],
      transactions:[{id:'transaction',description:'Оплата',category:'Продажи',date:'2026-10-31',amount:100,type:'income',paymentMethod:'Банк'}],
      employees:[{id:'employee',name:'Сотрудник',salary:350000,hireDate:'2026-10-31',position:'Бухгалтер',employmentType:'',avatarText:'С'}],
      inventory:[{id:'stock',code:'A1',name:'Товар',category:'Товары',quantity:2,price:100,value:200,color:'',status:'В наличии'}],
      payroll:recalculatePayrolls([payroll('payroll',0)]),
      tax_calculations:[taxRecord({grossSalary:350000})],
      powers_of_attorney:[{id:'power',number:'ДОВ-1',recipient:'Сотрудник',goods:'Товар',date:'2026-10-31',expiryDate:'2026-11-30',recipientType:'individual'}],
    };
    for(const [name,records] of Object.entries(collections)) await save(db,name,records);
    await rejected(db.query("INSERT INTO public.clients(user_id,type,name,bin_iin) VALUES ($1,'too',' ','123456789012')",[A]));
    await rejected(db.query("UPDATE public.clients SET bin_iin='bad' WHERE id=$1",[client]));
    // A non-resident may have no БИН/ИИН, only a country other than KZ and a foreign tax number.
    const nonresident=(bin,country,taxId='')=>db.query("INSERT INTO public.clients(user_id,type,name,bin_iin,country,foreign_tax_id) VALUES ($1,'other','ООО Радуга',$2,$3,$4) RETURNING country, other_type",[A,bin,country,taxId]);
    await rejected(nonresident('','KZ'));
    await rejected(nonresident('','ru'));
    await rejected(nonresident('','RU','x'.repeat(51)));
    await rejected(nonresident('123','RU'));
    await assert.rejects(nonresident('','RU','7701234567'),/clients_required_fields/,'type other still needs other_type');
    await db.query("INSERT INTO public.clients(user_id,type,name,bin_iin,country,foreign_tax_id) VALUES ($1,'ao','БелТрансМаш','','BY','859641357000254110')",[A]);
    await db.query("INSERT INTO public.clients(user_id,type,name,bin_iin,country) VALUES ($1,'too','Зарегистрированный в РК','123456789012','RU')",[A]);
    assert.equal((await db.query("SELECT country FROM public.clients WHERE id=$1",[client])).rows[0].country,'KZ','residents default to KZ');
    for(const amount of [0,-1,'NaN']) await rejected(db.query("INSERT INTO public.invoices(user_id,number,client,date,amount) VALUES ($1,'СЧ-X','Клиент','2026-10-31',$2)",[A,amount]));
    await rejected(db.query("UPDATE public.invoices SET due_date='2026-01-01' WHERE id=$1",[invoice]));
    await rejected(db.query("UPDATE public.invoices SET status='unknown' WHERE id=$1",[invoice]));
    await rejected(db.query("UPDATE public.chart_of_accounts SET parent_account_id=id WHERE id=$1",[account]));
    await login(db,B);
    for(const [name,records] of Object.entries(collections)) {
      assert.equal((await db.query('SELECT * FROM public.user_collections WHERE name=$1',[name])).rows.length,0,name+' read');
      await assert.rejects(save(db,name,records,1,A),e=>e.code==='42501',name+' update');
      await assert.rejects(save(db,name,[],1,A),e=>e.code==='42501',name+' delete');
    }
    for(const [table,id,column,value] of [
      ['clients',client,'name','Изменено'],['invoices',invoice,'amount',200],
      ['chart_of_accounts',account,'account_name','Изменено'],['expense_categories',category,'name','Изменено'],
      ['profiles',A,'full_name','Изменено']
    ]) {
      assert.equal((await db.query(`SELECT * FROM public.${table} WHERE id=$1`,[id])).rows.length,0,table+' read');
      assert.equal((await db.query(`UPDATE public.${table} SET ${column}=$1 WHERE id=$2 RETURNING id`,[value,id])).rows.length,0,table+' update');
      assert.equal((await db.query(`DELETE FROM public.${table} WHERE id=$1 RETURNING id`,[id])).rows.length,0,table+' delete');
    }
    assert.equal((await db.query('SELECT * FROM public.audit_trail')).rows.length,0);
    await rejected(db.query("INSERT INTO public.chart_of_accounts(user_id,account_code,account_name,account_type,parent_account_id) VALUES ($1,'2000','Чужой родитель','Assets',$2)",[B,account]));
    await assert.rejects(db.query("INSERT INTO public.invoices(user_id,number,client,date,amount) VALUES ($1,'X','Клиент','2026-10-31',100)",[A]),e=>e.code==='42501');
    const ownClient=(await db.query("INSERT INTO public.clients(user_id,type,name,bin_iin) VALUES ($1,'private','Клиент B','987654321012') RETURNING id",[B])).rows[0].id;
    await assert.rejects(db.query('UPDATE public.clients SET user_id=$1 WHERE id=$2',[A,ownClient]),e=>e.code==='42501');
    await login(db);
    for(const [name,records] of Object.entries(collections)) {
      assert.deepEqual((await db.query('SELECT records FROM public.user_collections WHERE name=$1',[name])).rows[0].records,records,name+' unchanged');
    }
    assert.equal((await db.query('SELECT name FROM public.clients WHERE id=$1',[client])).rows[0].name,'Клиент A');
    assert.equal(Number((await db.query('SELECT amount FROM public.invoices WHERE id=$1',[invoice])).rows[0].amount),100);
    await db.exec('RESET ROLE; SET ROLE anon');
    for(const table of ['clients','invoices','profiles','chart_of_accounts','expense_categories','user_collections','audit_trail']) {
      await assert.rejects(db.query(`SELECT * FROM public.${table}`),e=>e.code==='42501',table+' anonymous');
    }
  } finally {await db.close();}
});

test('financial migration preserves legacy data but new or edited tax records require inputs',async()=>{
  const db=await setup(true);
  try {
    await login(db);
    const old=taxRecord({grossSalary:350000});delete old.calculation_input;
    await save(db,'tax_calculations',[old]);
    const legacyPaid=recalculatePayrolls([payroll('legacy-paid-jan',0),payroll('legacy-paid-feb',1)]).map(row=>({...row,status:'Выплачено',taxes:0,netPayout:350000,employeeEntries:row.employeeEntries.map(entry=>({...entry,taxes:0,netSalary:350000}))}));
    await save(db,'payroll',legacyPaid);
    await db.query("INSERT INTO public.clients(user_id,type,name,bin_iin) VALUES ($1,'legacy','','bad')",[A]);
    await db.exec('RESET ROLE');
    await db.exec(fs.readFileSync(path.join(migrationDir,financialMigration),'utf8'));
    await login(db);
    assert.equal((await db.query('SELECT * FROM public.clients')).rows.length,1);
    await save(db,'tax_calculations',[old,taxRecord({grossSalary:85000},'new')],1);
    await rejected(save(db,'tax_calculations',[{...old,id:'new-without-input'}],2));
    await rejected(save(db,'tax_calculations',[{...old,calculation_period:'2026-11-01'}],2));
    assert.deepEqual((await db.query("SELECT records FROM public.user_collections WHERE name='tax_calculations'")).rows[0].records[0],old);
    const firstReopened=legacyPaid.map((row,i)=>i===0?{...row,status:'Ожидается'}:row);
    await save(db,'payroll',firstReopened,1);
    assert.deepEqual((await db.query("SELECT records FROM public.user_collections WHERE name='payroll'")).rows[0].records,firstReopened,'the other paid snapshot stays unchanged');
    await rejected(save(db,'payroll',firstReopened,2));
    // Reopening the second cannot smuggle in edits to the already open record.
    const bothReopened=legacyPaid.map(row=>({...row,status:'Ожидается'}));
    const modifiedAlongside=structuredClone(bothReopened);
    modifiedAlongside[0].employeeEntries[0].position='Изменено';
    await rejected(save(db,'payroll',modifiedAlongside,2));
    await rejected(save(db,'payroll',[bothReopened[1]],2));
    await save(db,'payroll',bothReopened,2);
    assert.deepEqual((await db.query("SELECT records FROM public.user_collections WHERE name='payroll'")).rows[0].records,bothReopened,'both reopen actions preserve historical sums');
    await rejected(save(db,'payroll',bothReopened,3));
    await save(db,'payroll',recalculatePayrolls(bothReopened),3);
  } finally {await db.close();}
});
