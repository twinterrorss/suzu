const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {PGlite} = require('@electric-sql/pglite');
const {root} = require('./load.cjs');
const A='00000000-0000-4000-8000-000000000001',B='00000000-0000-4000-8000-000000000002';
const sale = (id, amount=100) => ({id, amount, invoiceNumber:'ИНВ-1', client:'Тестовый клиент', date:'29.10.2026', status:'ожидание', paymentMethod:'Банк'});
test('SQL migrations, owner isolation, audit RPC, optimistic revisions and upgrade',async()=>{
  const db=new PGlite();
  try{
    await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
      CREATE TABLE auth.users(id uuid PRIMARY KEY,raw_user_meta_data jsonb DEFAULT '{}');
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      GRANT USAGE ON SCHEMA auth,public TO authenticated,anon;`);
    const dir=path.join(root,'supabase/migrations');
    const files=fs.readdirSync(dir).filter(f=>f.endsWith('.sql')).sort();
    for(const file of files){try{await db.exec(fs.readFileSync(path.join(dir,file),'utf8'));}catch(error){throw new Error(file+': '+error.message);}}
    await db.query('INSERT INTO auth.users(id) VALUES ($1),($2)',[A,B]);
    const login=async id=>{await db.exec('RESET ROLE');await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)",[id]);await db.exec('SET ROLE authenticated');};
    const save=(owner,records,rev)=>db.query('SELECT public.save_user_collection($1,\'sales\',$2::jsonb,$3) AS revision',[owner,JSON.stringify(records),rev]);
    await login(A);
    assert.equal((await save(A,[sale('a')],0)).rows[0].revision,1);
    await db.query("INSERT INTO public.chart_of_accounts(user_id,account_code,account_name,account_type) VALUES ($1,'1000','Касса','Assets')",[A]);
    assert.equal((await db.query('SELECT * FROM public.get_chart_of_accounts($1)',[A])).rows.length,1);
    assert.equal((await db.query('SELECT * FROM public.get_audit_trail($1)',[A])).rows.length,2);
    await assert.rejects(save(A,[sale('stale')],0),error=>error.code==='PT409');
    assert.deepEqual((await db.query('SELECT records,revision FROM public.user_collections')).rows[0],{records:[sale('a')],revision:1});
    assert.equal((await db.query('SELECT * FROM public.get_audit_trail($1)',[A])).rows.length,2);
    assert.equal((await save(A,[sale('updated')],1)).rows[0].revision,2);
    await assert.rejects(save(A,[sale('stale update')],1),error=>error.code==='PT409');
    assert.deepEqual((await db.query('SELECT records,revision FROM public.user_collections')).rows[0],{records:[sale('updated')],revision:2});
    assert.equal((await db.query('SELECT * FROM public.get_audit_trail($1)',[A])).rows.length,3);
    await login(B);
    assert.equal((await db.query('SELECT * FROM public.user_collections')).rows.length,0);
    assert.equal((await db.query('SELECT * FROM public.get_chart_of_accounts($1)',[A])).rows.length,0);
    assert.equal((await db.query('SELECT * FROM public.get_audit_trail($1)',[A])).rows.length,0);
    await assert.rejects(save(A,[{id:'spoofed'}],0),error=>error.code==='42501');
    await assert.rejects(db.query("INSERT INTO public.user_collections(user_id,name) VALUES ($1,'expenses')",[B]),error=>error.code==='42501');
    await assert.rejects(db.query("INSERT INTO public.clients(user_id,type,name,bin_iin) VALUES ($1,'too','Victim','123456789012')",[A]),error=>error.code==='42501');
    await save(B,[sale('b')],0);
    await login(A);
    assert.deepEqual((await db.query('SELECT records FROM public.user_collections')).rows[0].records,[sale('updated')]);
    await db.exec('RESET ROLE');
    // Existing installs may have the old incompatible TEXT return signature.
    await db.exec('DROP FUNCTION public.get_audit_trail(uuid,text,text); CREATE FUNCTION public.get_audit_trail(uuid,text,text) RETURNS TABLE(changed_by text) LANGUAGE sql AS $$ SELECT \'legacy\'::text $$;');
    await db.exec(fs.readFileSync(path.join(dir,'20261011000000_complete_and_secure_storage.sql'),'utf8'));
    await db.exec(fs.readFileSync(path.join(dir,'20261029000000_validate_collection_records.sql'),'utf8'));
    await db.exec(fs.readFileSync(path.join(dir,'20261103000000_collection_conflict_http_status.sql'),'utf8'));
    await login(A);
    assert.ok((await db.query('SELECT * FROM public.get_audit_trail($1)',[A])).rows.length>=3);
    await assert.rejects(save(A,[sale('stale after upgrade')],1),error=>error.code==='PT409');
    await db.exec('RESET ROLE; SET ROLE anon');
    await assert.rejects(save(A,[],0),error=>error.code==='42501');
  }finally{await db.close();}
});

test('direct RPC rejects invalid records without changing saved data, revision or audit',async()=>{
  const db=new PGlite();
  try{
    await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
      CREATE TABLE auth.users(id uuid PRIMARY KEY,raw_user_meta_data jsonb DEFAULT '{}');
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      GRANT USAGE ON SCHEMA auth,public TO authenticated,anon;`);
    const dir=path.join(root,'supabase/migrations');
    const files=fs.readdirSync(dir).filter(f=>f.endsWith('.sql')).sort();
    const validationFile='20261029000000_validate_collection_records.sql';
    for(const file of files.filter(f=>f<validationFile)) await db.exec(fs.readFileSync(path.join(dir,file),'utf8'));
    await db.query('INSERT INTO auth.users(id) VALUES ($1),($2)',[A,B]);
    await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)",[A]);
    await db.exec('SET ROLE authenticated');
    const save=(name,records,revision=0)=>db.query('SELECT public.save_user_collection($1,$2,$3::jsonb,$4) AS revision',[A,name,JSON.stringify(records),revision]);
    // Upgrade must preserve existing data, including legacy records needing correction.
    const legacy=[{id:'legacy',amount:-1}];
    await save('sales',legacy);
    await db.exec('RESET ROLE');
    for(const file of files.filter(f=>f>=validationFile)) await db.exec(fs.readFileSync(path.join(dir,file),'utf8'));
    await db.exec('SET ROLE authenticated');
    assert.deepEqual((await db.query("SELECT records FROM public.user_collections WHERE name='sales'")).rows[0].records,legacy);
    assert.equal((await save('sales',[sale('valid')],1)).rows[0].revision,2);
    const before=(await db.query("SELECT records,revision FROM public.user_collections WHERE name='sales'")).rows[0];
    const auditBefore=(await db.query('SELECT count(*) FROM public.audit_trail')).rows[0].count;
    const rejects=records=>assert.rejects(save('sales',records,2),error=>error.code==='23514');
    for(const amount of [-1,0,null,'100',1e20]) await rejects([{...sale('invalid'),amount}]);
    for(const patch of [{amount:undefined},{id:''},{id:null},{id:123},{client:'  '},{status:'anything'},{paymentMethod:null},{date:'31.02.2026'},{date:'2026-02-29'},{date:'garbage'}]){
      await rejects([{...sale('invalid'),...patch}]);
    }
    await rejects([sale('duplicate'),sale('duplicate')]);
    await rejects([null]);
    await rejects(['text']);
    await rejects([sale('valid'),{id:'broken'}]);
    assert.deepEqual((await db.query("SELECT records,revision FROM public.user_collections WHERE name='sales'")).rows[0],before);
    assert.equal((await db.query('SELECT count(*) FROM public.audit_trail')).rows[0].count,auditBefore);
    assert.equal((await save('sales',[{...sale('valid',0.01),date:'2024-02-29'}],2)).rows[0].revision,3);
    await assert.rejects(save('sales',[sale('stale')],2),error=>error.code==='PT409');

    const expense={id:'expense',title:'Аренда',category:'Офис',date:'29.10.2026',amount:100,status:'оплачено'};
    const transaction={id:'tx',description:'Поступление',category:'Продажи',date:'2026-10-29',amount:100,type:'income',paymentMethod:'Банковский перевод'};
    const employee={id:'employee',name:'Сотрудник',salary:0,hireDate:'2026-10-29',position:'',employmentType:'',avatarText:'С'};
    const inventory={id:'stock',code:'A1',name:'Товар',category:'Товары',quantity:0,price:12.5,value:0,color:'',status:'Нет в наличии'};
    const {calculateKazakhstanTaxes}=require('../src/utils/kazakhstanTaxCalculations.ts');
    const {recalculatePayrolls}=require('../src/utils/payroll.ts');
    const tax={...calculateKazakhstanTaxes({grossSalary:350000}),calculation_input:{grossSalary:350000},id:'tax',calculation_period:'2026-10',created_at:'2026-10-29T00:00:00.000Z',updated_at:'2026-10-29T00:00:00.000Z'};
    const [payroll]=recalculatePayrolls([{id:'payroll',period:'Октябрь 2026',status:'Ожидается',employeeEntries:[{id:'employee',name:'Сотрудник',position:'',grossSalary:350000,taxes:0,netSalary:0}]}]);
    const power={id:'power',number:'ДОВ-1',recipient:'Сотрудник',goods:'Товар',date:'29.10.2026',expiryDate:'29.11.2026',recipientType:'individual'};
    for(const [name,record] of Object.entries({expenses:expense,transactions:transaction,employees:employee,inventory,payroll,tax_calculations:tax,powers_of_attorney:power})){
      assert.equal((await save(name,[record])).rows[0].revision,1);
    }
    for(const [name,record] of [
      ['expenses',{...expense,amount:-5}],['transactions',{...transaction,type:'invalid'}],
      ['employees',{...employee,salary:-1}],['inventory',{...inventory,value:100}],
      ['payroll',{...payroll,employees:99}],['payroll',{...payroll,employeeEntries:[{...payroll.employeeEntries[0],netSalary:1}]}],
      ['tax_calculations',{...tax,totalDeductions:0}],['powers_of_attorney',{...power,expiryDate:'2026-99-01'}]
    ]) await assert.rejects(save(name,[record],1),error=>error.code==='23514');
    // Validator internals cannot be called directly by public API roles.
    await assert.rejects(db.query("SELECT public.validate_collection_records('sales','[]')"),error=>error.code==='42501');
    assert.equal((await save('sales',[],3)).rows[0].revision,4);
  }finally{await db.close();}
});
