const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const crypto=require('node:crypto');
const {PGlite}=require('@electric-sql/pglite');
const {pathToFileURL}=require('node:url');
const ops=()=>import(pathToFileURL(path.join(__dirname,'../scripts/ops.mjs')));
function fixture(){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'accounting-ops-test-'));
  const payload=path.join(root,'storage');fs.mkdirSync(payload);fs.writeFileSync(path.join(payload,'keep.txt'),'do not remove');
  const password=path.join(root,'password');fs.writeFileSync(password,'test only');
  const config={instance:'fixture',stageDirectory:path.join(root,'stage'),stateDirectory:path.join(root,'state'),source:{host:'127.0.0.1',port:54322,database:'postgres',user:'supabase_admin',sslmode:'disable',passfile:password},includePaths:[payload],dbConfigContainer:'fixture-db',keepDaily:7,keepWeekly:4,keepMonthly:6,test:{confirmation:'ISOLATED_TEST_INSTANCE',host:'localhost',port:54323,database:'postgres',user:'supabase_admin',sslmode:'disable',passfile:password}};
  const env={RESTIC_REPOSITORY:'sftp:backup@remote.example.test:/accounting',RESTIC_PASSWORD_FILE:password};
  const counts=Object.fromEntries(['public.profiles','public.clients','public.invoices','public.expense_categories','public.chart_of_accounts','public.user_collections','public.audit_trail','auth.users'].map(name=>[name,'2']));
  return {root,config,env,counts,cleanup:()=>fs.rmSync(root,{recursive:true,force:true})};
}

test('ops guards reject unsafe restore targets, local repositories and inherited database credentials',async()=>{
  const {validateRestore,validateRemoteRepository,pgEnvironment}=await ops();const f=fixture();
  try{
    assert.throws(()=>validateRestore({...f.config,test:{...f.config.test,host:'production.example.test'}}),/isolated/);
    assert.throws(()=>validateRestore({...f.config,test:{...f.config.test,port:54322}}),/source/);
    assert.throws(()=>validateRestore({...f.config,test:{...f.config.test,confirmation:''}}),/isolated/);
    for(const repository of ['/backups','sftp:backup@localhost:/backups','rest:http://remote.test'])assert.throws(()=>validateRemoteRepository(repository));
    const env=pgEnvironment(f.config.source,{PGPASSWORD:'must disappear',PGHOSTADDR:'1.2.3.4',PGSERVICE:'production'});
    assert.equal(env.PGPASSWORD,undefined);assert.equal(env.PGHOSTADDR,undefined);assert.equal(env.PGSERVICE,undefined);assert.equal(env.PGPORT,'54322');
    assert.throws(()=>pgEnvironment({...f.config.source,host:'database.example.test',sslmode:'disable'}),/verify-full/);
  }finally{f.cleanup();}
});

test('backup streams the archive hash, uses one database snapshot and publishes success only after remote verification',async t=>{
  const {backup,backupFreshness}=await ops();const f=fixture();const calls=[];let closed=0,manifest;
  try{
    const dump=Buffer.alloc(1024*1024+17,0xa7),readFileSync=fs.readFileSync.bind(fs);
    t.mock.method(fs,'readFileSync',(file,...args)=>{
      assert.ok(typeof file!=='string'||!file.endsWith('database.dump'),'Never load the complete database dump into memory.');
      return readFileSync(file,...args);
    });
    f.config.excludePaths=[path.join(f.root,'storage','live-database')];
    const result=await backup(f.config,{env:f.env,snapshot:async()=>({snapshot:'00000001-00000002-1',counts:f.counts,version:'170006',close:async()=>{closed++;}}),run:(binary,args)=>{
      calls.push([binary,...args]);
      if(binary==='pg_dump')fs.writeFileSync(args[args.indexOf('--file')+1],dump);
      if(binary==='restic'&&args[0]==='backup'){
        const stage=args[args.indexOf('--')+1];manifest=JSON.parse(fs.readFileSync(path.join(stage,'manifest.json'),'utf8'));
        assert.equal(closed,1);return '{"message_type":"summary","snapshot_id":"12345678abcdef00"}\n';
      }
      return '';
    }});
    assert.equal(result.snapshot,'12345678abcdef00');assert.deepEqual(manifest.counts,f.counts);
    assert.equal(manifest.sha256,crypto.createHash('sha256').update(dump).digest('hex'));
    assert.ok(calls.find(call=>call[0]==='pg_dump').includes('--snapshot'));
    assert.ok(calls.find(call=>call[0]==='docker').includes('fixture-db:/etc/postgresql-custom'));
    assert.ok(calls.find(call=>call[0]==='docker').includes('-a'));
    assert.ok(calls.findIndex(call=>call[1]==='check')<calls.findIndex(call=>call[1]==='forget'));
    assert.ok(calls.find(call=>call[1]==='forget').includes('host,tags'));
    assert.ok(calls.find(call=>call[1]==='backup').includes(f.config.excludePaths[0]));
    assert.equal(backupFreshness(f.config).fresh,true);
    assert.deepEqual(fs.readdirSync(f.config.stageDirectory),[]);
    assert.equal(fs.readFileSync(path.join(f.root,'storage/keep.txt'),'utf8'),'do not remove');
    assert.equal(closed,1);
  }finally{t.mock.restoreAll();f.cleanup();}
});

test('failed remote backup leaves no false success, no retention deletion and no plaintext staging archive',async()=>{
  const {backup}=await ops();const f=fixture();const calls=[];let closed=false;
  try{
    await assert.rejects(backup(f.config,{env:f.env,snapshot:async()=>({snapshot:'1-2-3',counts:f.counts,version:'170006',close:async()=>{closed=true;}}),run:(binary,args)=>{
      calls.push([binary,...args]);if(binary==='pg_dump')fs.writeFileSync(args[args.indexOf('--file')+1],'fixture dump');
      if(binary==='restic')throw new Error('remote unavailable');return '';
    }}),/remote unavailable/);
    assert.equal(closed,true);assert.equal(fs.existsSync(path.join(f.config.stateDirectory,'last-success.json')),false);
    assert.equal(calls.some(call=>call.includes('forget')),false);assert.deepEqual(fs.readdirSync(f.config.stageDirectory),[]);
  }finally{f.cleanup();}
});

test('backup releases its lock when the staging directory cannot be created',async t=>{
  const {backup}=await ops();const f=fixture();
  try{
    t.mock.method(fs,'mkdtempSync',()=>{throw new Error('fixture disk full');});
    await assert.rejects(backup(f.config,{env:f.env,snapshot:async()=>{throw new Error('must not connect');}}),/disk full/);
    assert.equal(fs.existsSync(path.join(f.config.stateDirectory,'backup.lock')),false);
    assert.equal(fs.existsSync(path.join(f.config.stateDirectory,'last-success.json')),false);
  }finally{t.mock.restoreAll();f.cleanup();}
});

test('a failed archive read aborts upload and releases the snapshot, staging directory and lock',async()=>{
  const {backup}=await ops();const f=fixture();const calls=[];let archive,closed=false;
  try{
    await assert.rejects(backup(f.config,{env:f.env,snapshot:async()=>({snapshot:'1-2-3',counts:f.counts,version:'170006',close:async()=>{closed=true;}}),run:(binary,args)=>{
      calls.push(binary);
      if(binary==='pg_dump'){archive=args[args.indexOf('--file')+1];fs.writeFileSync(archive,'fixture dump');}
      if(binary==='docker')fs.unlinkSync(archive);
      return '';
    }}),{code:'ENOENT'});
    assert.equal(closed,true);assert.equal(calls.includes('restic'),false);
    assert.deepEqual(fs.readdirSync(f.config.stageDirectory),[]);
    assert.equal(fs.existsSync(path.join(f.config.stateDirectory,'backup.lock')),false);
    assert.equal(fs.existsSync(path.join(f.config.stateDirectory,'last-success.json')),false);
  }finally{f.cleanup();}
});

test('command and snapshot stderr are retained only in an explicitly configured protected log',async()=>{
  const {backup}=await ops();const f=fixture();
  try{
    const bin=path.join(f.root,'bin'),log=path.join(f.root,'diagnostics.log'),secret='fixture-secret-do-not-print';
    fs.mkdirSync(bin);
    const command=`#!${process.execPath}\nprocess.stderr.write(${JSON.stringify(secret+'\n')}); process.exit(17);\n`;
    for(const name of ['pg_dump','psql'])fs.writeFileSync(path.join(bin,name),command,{mode:0o700});
    const env={...f.env,PATH:bin};
    const snapshot=async()=>({snapshot:'1-2-3',counts:f.counts,version:'170006',close:async()=>{}});
    const sanitized=pattern=>error=>{assert.match(error.message,pattern);assert.equal(error.message.includes(secret),false);return true;};
    await assert.rejects(backup(f.config,{env,snapshot}),sanitized(/Configure a protected diagnosticLogPath/));
    assert.equal(fs.existsSync(log),false);
    fs.writeFileSync(log,'existing diagnostics\n',{mode:0o600});f.config.diagnosticLogPath=log;
    await assert.rejects(backup(f.config,{env,snapshot}),sanitized(/pg_dump failed.*protected diagnostic log/));
    await assert.rejects(backup(f.config,{env}),sanitized(/Snapshot session ended early.*protected diagnostic log/));
    const diagnostics=fs.readFileSync(log,'utf8');
    assert.ok(diagnostics.startsWith('existing diagnostics\n'));
    assert.equal(diagnostics.split(secret).length-1,2);
    assert.match(diagnostics,/pg_dump stderr/);assert.match(diagnostics,/psql stderr/);
    assert.equal(fs.statSync(log).mode&0o777,0o600);
  }finally{f.cleanup();}
});

test('diagnostics refuse unprotected files and directories, symlinks, hard links and relative paths',async()=>{
  const {backup}=await ops();const f=fixture();
  try{
    const file=path.join(f.root,'log'),link=path.join(f.root,'symlink'),hard=path.join(f.root,'hardlink'),publicDirectory=path.join(f.root,'public');
    fs.writeFileSync(file,'unchanged',{mode:0o600});fs.symlinkSync(file,link);fs.linkSync(file,hard);
    fs.mkdirSync(publicDirectory,{mode:0o755});const publicLog=path.join(publicDirectory,'log');fs.writeFileSync(publicLog,'unchanged',{mode:0o600});
    const snapshot=async()=>({snapshot:'1-2-3',counts:f.counts,version:'170006',close:async()=>{}});
    for(const diagnosticLogPath of ['relative.log',path.join(f.root,'missing'),link,hard,publicLog,f.root]){
      await assert.rejects(backup({...f.config,diagnosticLogPath},{env:f.env,snapshot}),/diagnosticLogPath must be/);
    }
    fs.unlinkSync(hard);fs.chmodSync(file,0o640);
    await assert.rejects(backup({...f.config,diagnosticLogPath:file},{env:f.env,snapshot}),/diagnosticLogPath must be/);
    assert.equal(fs.readFileSync(file,'utf8'),'unchanged');assert.equal(fs.readFileSync(publicLog,'utf8'),'unchanged');
  }finally{f.cleanup();}
});

test('restore streams and verifies archive before creating a unique test database and compares restored counts and RLS',async t=>{
  const {restoreDrill,COUNTS_SQL}=await ops();const f=fixture();const calls=[];
  try{
    const archive=path.join(f.root,'database.dump'),manifest=path.join(f.root,'manifest.json');fs.writeFileSync(archive,'archive');
    const readFileSync=fs.readFileSync.bind(fs);
    t.mock.method(fs,'readFileSync',(file,...args)=>{
      assert.notEqual(file,archive,'Never load the complete database dump into memory.');
      return readFileSync(file,...args);
    });
    const data={format:1,postgresVersion:'170006',counts:f.counts,sha256:'wrong'};fs.writeFileSync(manifest,JSON.stringify(data));
    const run=(binary,args,options)=>{calls.push({binary,args,env:options.env});if(args.includes('SHOW server_version_num;'))return '170006';if(args.includes(COUNTS_SQL))return JSON.stringify(f.counts);if(args.some(arg=>arg.includes('pg_class')))return '7';return '';};
    await assert.rejects(restoreDrill(f.config,archive,manifest,{run}),/checksum/);assert.equal(calls.length,0);
    data.sha256=crypto.createHash('sha256').update('archive').digest('hex');fs.writeFileSync(manifest,JSON.stringify(data));
    const report=await restoreDrill(f.config,archive,manifest,{run});assert.match(report.database,/^accounting_restore_\d+_[a-f0-9]{8}$/);
    assert.equal(report.verifiedTables,8);assert.equal(report.rlsTables,7);
    assert.equal(calls.find(call=>call.binary==='pg_restore').env.PGDATABASE,report.database);
    assert.equal(calls.some(call=>call.binary==='dropdb'),false);
    assert.ok(calls.every(call=>call.env.PGPORT==='54323'));
  }finally{t.mock.restoreAll();f.cleanup();}
});

test('migration runner is transactional, records checksums, skips applied scripts and refuses edited history',async()=>{
  const {migrationSql}=await import(pathToFileURL(path.join(__dirname,'../scripts/deploy-migrate.mjs')));const f=fixture();const db=new PGlite();
  try{
    const directory=path.join(f.root,'migrations');fs.mkdirSync(directory);
    fs.writeFileSync(path.join(directory,'20260101000000_one.sql'),'CREATE TABLE public.fixture(id int PRIMARY KEY); INSERT INTO public.fixture VALUES(1);');
    const sql=migrationSql(directory);
    await db.exec(sql);await db.exec(sql);
    assert.equal((await db.query('SELECT count(*)::int AS count FROM public.fixture')).rows[0].count,1);
    fs.writeFileSync(path.join(directory,'20260102000000_two.sql'),'INSERT INTO public.fixture VALUES(2); SELECT * FROM missing_relation;');
    await assert.rejects(db.exec(migrationSql(directory)));await db.exec('ROLLBACK;');
    assert.equal((await db.query('SELECT count(*)::int AS count FROM public.fixture')).rows[0].count,1);
    fs.writeFileSync(path.join(directory,'20260101000000_one.sql'),'SELECT 1;');
    await assert.rejects(db.exec(migrationSql(directory)),/modified/);await db.exec('ROLLBACK;');
  }finally{await db.close();f.cleanup();}
});

test('deployment runner applies every real application migration in one transaction and safely repeats',async()=>{
  const {migrationSql}=await import(pathToFileURL(path.join(__dirname,'../scripts/deploy-migrate.mjs')));
  const directory=path.join(__dirname,'../supabase/migrations');const db=new PGlite();
  try{
    await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
      CREATE TABLE auth.users(id uuid PRIMARY KEY,raw_user_meta_data jsonb DEFAULT '{}');
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      GRANT USAGE ON SCHEMA auth,public TO authenticated,anon;`);
    const sql=migrationSql(directory);await db.exec(sql);
    const expected=fs.readdirSync(directory).filter(name=>/^\d{14}[-_].*\.sql$/.test(name)).length;
    assert.equal((await db.query('SELECT count(*)::int AS count FROM accounting_ops.migrations')).rows[0].count,expected);
    const owner='00000000-0000-4000-8000-000000000031';
    await db.query('INSERT INTO auth.users(id) VALUES ($1)',[owner]);
    await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)",[owner]);
    await db.exec('SET ROLE authenticated');
    const sale={id:'deploy-fixture',amount:100,invoiceNumber:'TEST-1',client:'Тестовый клиент',date:'31.10.2026',status:'ожидание',paymentMethod:'Банк'};
    await db.query("SELECT public.save_user_collection($1,'sales',$2::jsonb,0)",[owner,JSON.stringify([sale])]);
    await db.exec('RESET ROLE');
    const before=(await db.query("SELECT records,revision FROM public.user_collections WHERE user_id=$1 AND name='sales'",[owner])).rows[0];
    await db.exec(sql);
    const after=(await db.query("SELECT records,revision FROM public.user_collections WHERE user_id=$1 AND name='sales'",[owner])).rows[0];
    assert.deepEqual(after,before);
    assert.equal((await db.query('SELECT count(*)::int AS count FROM accounting_ops.migrations')).rows[0].count,expected);
  }finally{await db.close();}
});

test('health checker rejects failures and stale backup timestamps',async()=>{
  const {healthCheck,backupFreshness}=await ops();const f=fixture();
  try{
    const config={appUrl:'https://app.example.test',apiUrl:'https://api.example.test',publicKey:'public-fixture'};
    const urls=[];const result=await healthCheck(config,async(url,options)=>{urls.push(url);assert.equal(options.redirect,'error');return {ok:true};});
    assert.equal(result.databaseApi,true);assert.equal(urls.length,3);
    assert.equal(new URL(urls[2]).pathname,'/rest/v1/profiles');
    assert.equal(new URL(urls[2]).search,'?select=id&limit=0');
    await assert.rejects(healthCheck(config,async()=>({ok:false})),/failed/);
    await assert.rejects(healthCheck({...config,appUrl:'http://app.example.test'},async()=>({ok:true})),/HTTPS/);
    fs.mkdirSync(f.config.stateDirectory);fs.writeFileSync(path.join(f.config.stateDirectory,'last-success.json'),JSON.stringify({completedAt:'2000-01-01T00:00:00Z'}));
    assert.throws(()=>backupFreshness(f.config),/recent/);
  }finally{f.cleanup();}
});
