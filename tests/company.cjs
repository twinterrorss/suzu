const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {PGlite} = require('@electric-sql/pglite');
const {root} = require('./load.cjs');
const C = require('../src/lib/companyRequisites.ts');

const A='00000000-0000-4000-8000-000000000001', B='00000000-0000-4000-8000-000000000002';
// Real published identifiers: BIN of a Kazakh bank and the ISO 13616 registry example for KZ.
const VALID_BIN='971240001315', VALID_IBAN='KZ86125KZT5004100100';

async function setup() {
  const db=new PGlite();
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
    CREATE TABLE auth.users(id uuid PRIMARY KEY,raw_user_meta_data jsonb DEFAULT '{}');
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    GRANT USAGE ON SCHEMA auth,public TO authenticated,anon;`);
  const dir=path.join(root,'supabase/migrations');
  for(const file of fs.readdirSync(dir).filter(f=>f.endsWith('.sql')).sort()) await db.exec(fs.readFileSync(path.join(dir,file),'utf8'));
  await db.query('INSERT INTO auth.users(id) VALUES ($1),($2)',[A,B]);
  await db.query('INSERT INTO public.profiles(id) VALUES ($1),($2) ON CONFLICT DO NOTHING',[A,B]);
  await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)",[A]);
  await db.exec('SET ROLE authenticated');
  return db;
}

test('BIN/IIN and IBAN checksums agree between TypeScript and PostgreSQL',async()=>{
  assert.equal(C.isValidBinIin(VALID_BIN),true);
  assert.equal(C.isValidKzIban(VALID_IBAN),true);
  const db=await setup();
  try {
    // Every control digit for a spread of prefixes, including ones that hit the second weight set.
    const bins=[];
    for(let i=0;i<300;i++) {
      const prefix=String((i*7919+12345)*104729).padStart(11,'0').slice(-11);
      for(let d=0;d<10;d++) bins.push(prefix+d);
    }
    bins.push('', '12345678901', '1234567890123', '12345678901a', VALID_BIN);
    const sqlBins=(await db.query('SELECT public.is_valid_bin_iin(v) AS ok FROM unnest($1::text[]) v',[bins])).rows;
    let valid=0;
    bins.forEach((bin,i)=>{assert.equal(sqlBins[i].ok,C.isValidBinIin(bin),bin); if(sqlBins[i].ok) valid++;});
    assert.ok(valid>=250 && valid<=301,'about one valid control digit per prefix: '+valid);

    const ibans=[VALID_IBAN,'KZ87125KZT5004100100','KZ86125KZT5004100101','kz86125KZT5004100100','KZ86125KZT500410010','DE89370400440532013000'];
    for(let i=0;i<200;i++) {
      const digits=String(i*982451653).padStart(15,'0').slice(-15);
      const body=digits.slice(0,3)+'K'+digits.slice(3); // bank code + letter, 16 characters
      for(let check=0;check<100;check+=7) ibans.push('KZ'+String(check).padStart(2,'0')+body);
    }
    const sqlIbans=(await db.query('SELECT public.is_valid_kz_iban(v) AS ok FROM unnest($1::text[]) v',[ibans])).rows;
    ibans.forEach((iban,i)=>assert.equal(sqlIbans[i].ok,C.isValidKzIban(iban),iban));
    assert.deepEqual(sqlIbans.slice(0,6).map(r=>r.ok),[true,false,false,false,false,false]);
  } finally {await db.close();}
});

test('client validation of company requisites',()=>{
  const ok=C.normalizeRequisites({...C.EMPTY_REQUISITES,organization_name:'  Ромашка ',entity_type:'too',bin_iin:'9712 4000 1315',
    tax_regime:'general',vat_payer:true,vat_registration_date:'2026-02-01',oked:'62010',kbe:'17',bik:'hsbkkzkx',iban:'kz86 125K ZT50 0410 0100'});
  assert.equal(ok.organization_name,'Ромашка'); assert.equal(ok.bin_iin,VALID_BIN); assert.equal(ok.bik,'HSBKKZKX'); assert.equal(ok.iban,VALID_IBAN);
  assert.deepEqual(C.validateRequisites(ok),{});
  assert.deepEqual(C.validateRequisites(C.normalizeRequisites(C.EMPTY_REQUISITES)),{});
  const errors=C.validateRequisites({...ok,entity_type:'too',tax_regime:'mobile_app',bin_iin:'971240001316',oked:'6201',kbe:'31',bik:'HSBKRUMM',iban:'KZ87125KZT5004100100',vat_registration_date:'2026-02-30'});
  assert.deepEqual(Object.keys(errors).sort(),['bik','bin_iin','iban','kbe','oked','tax_regime','vat_payer','vat_registration_date']);
  assert.deepEqual(C.validateRequisites({...ok,entity_type:'ip',tax_regime:'farm'}),{}); // farm regime keeps VAT
  assert.match(C.validateRequisites({...ok,tax_regime:'simplified'}).vat_payer,/снимают с учёта по НДС/);
  assert.deepEqual(C.validateRequisites({...ok,tax_regime:'simplified',vat_payer:false,vat_registration_date:null}),{});
  // A VAT date without VAT status is dropped, not saved.
  assert.equal(C.normalizeRequisites({...ok,vat_payer:false}).vat_registration_date,null);
  assert.equal(C.defaultKbe('ip'),'19'); assert.equal(C.defaultKbe('too'),'17');
  assert.equal(C.vatThreshold(2026),43250000);
  assert.equal(C.vatThreshold(2027),46930000);
  assert.equal(C.VAT_RATE,16);
  assert.deepEqual(C.requisitesLines({...ok,entity_type:'too'}).slice(0,2),[['Организация','ТОО Ромашка'],['БИН',VALID_BIN]]);
  assert.deepEqual(C.requisitesLines({...ok,entity_type:'ip'})[1],['ИИН',VALID_BIN]);
  assert.deepEqual(C.requisitesLines(null),[]);
});

test('PostgreSQL rejects invalid requisites written past the UI and isolates owners',async()=>{
  const db=await setup();
  try {
    const update=(fields,id=A)=>db.query(`UPDATE public.profiles SET ${Object.keys(fields).map((k,i)=>`${k}=$${i+2}`).join(',')} WHERE id=$1 RETURNING id`,[id,...Object.values(fields)]);
    const rejected=fields=>assert.rejects(update(fields),e=>e.code==='23514',JSON.stringify(fields));
    const good={organization_name:'Ромашка',entity_type:'ip',bin_iin:VALID_BIN,tax_regime:'mobile_app',vat_payer:false,oked:'62010',kbe:'19',bik:'HSBKKZKX',iban:VALID_IBAN};
    assert.equal((await update(good)).rows.length,1);
    await rejected({bin_iin:'971240001316'});
    await rejected({bin_iin:'97124000131'});
    await rejected({entity_type:'too'});                   // mobile-app regime is IP-only
    await rejected({vat_payer:true});                      // not with the mobile-app regime
    await rejected({tax_regime:'simplified',vat_payer:true}); // simplified declaration deregisters VAT (art. 103)
    assert.equal((await update({tax_regime:'farm',vat_payer:true})).rows.length,1); // farm regime keeps VAT
    assert.equal((await update({tax_regime:'simplified',vat_payer:false})).rows.length,1);
    await rejected({tax_regime:'patent'});
    await rejected({entity_type:'llc'});
    await rejected({oked:'abcde'});
    await rejected({kbe:'31'});
    await rejected({bik:'hsbkkzkx'});
    await rejected({iban:'KZ87125KZT5004100100'});
    await rejected({legal_address:'x'.repeat(501)});
    await rejected({vat_registration_date:'2026-02-01'}); // date without VAT status
    assert.equal((await update({tax_regime:'general',vat_payer:true,vat_registration_date:'2026-02-01',entity_type:'too',kbe:'17'})).rows.length,1);
    // Row-level security: the other owner's profile is invisible and unchanged.
    assert.equal((await update({organization_name:'Чужая'},B)).rows.length,0);
    const row=(await db.query('SELECT entity_type,tax_regime,vat_payer,vat_registration_date FROM public.profiles')).rows;
    assert.equal(row.length,1);
    assert.equal(row[0].tax_regime,'general');
    // Changes are audited like other profile edits.
    assert.ok((await db.query("SELECT count(*)::int AS n FROM public.audit_trail WHERE table_name='profiles'")).rows[0].n>=2);
  } finally {await db.close();}
});
