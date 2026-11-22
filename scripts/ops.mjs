import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const TABLES = ['public.profiles','public.clients','public.invoices','public.expense_categories','public.chart_of_accounts','public.user_collections','public.audit_trail','auth.users'];
const APP_TABLES = TABLES.filter(table => table.startsWith('public.'));
export const COUNTS_SQL = `SELECT json_build_object(${TABLES.map(table => `'${table}',(SELECT count(*)::text FROM ${table})`).join(',')});`;
const RLS_SQL = `SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname IN (${APP_TABLES.map(table=>`'${table.split('.')[1]}'`).join(',')}) AND c.relrowsecurity;`;
const LOOPBACK = new Set(['127.0.0.1','localhost','::1']);
const fail = message => { throw new Error(message); };
async function hashFile(file) {
  const hash=crypto.createHash('sha256');
  for await(const chunk of fs.createReadStream(file))hash.update(chunk);
  return hash.digest('hex');
}
const json = file => JSON.parse(fs.readFileSync(file,'utf8'));
const privateJson = (file,value) => fs.writeFileSync(file,JSON.stringify(value,null,2)+'\n',{mode:0o600});

export function pgEnvironment(connection, base = process.env) {
  if (!connection || !connection.host || !connection.database || !connection.user || !path.isAbsolute(connection.passfile ?? '')) fail('Set PostgreSQL host, database, user and an absolute passfile path.');
  const port = Number(connection.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) fail('Invalid PostgreSQL port.');
  if (!LOOPBACK.has(connection.host) && connection.sslmode !== 'verify-full') fail('Remote PostgreSQL requires sslmode=verify-full.');
  const env = {...base, PGHOST:connection.host,PGPORT:String(port),PGDATABASE:connection.database,PGUSER:connection.user,PGPASSFILE:connection.passfile,PGSSLMODE:connection.sslmode ?? 'verify-full',PGCONNECT_TIMEOUT:'10'};
  // Do not inherit a different connection/password/service from an interactive shell.
  delete env.DATABASE_URL; delete env.PGPASSWORD; delete env.PGSERVICE; delete env.PGSERVICEFILE; delete env.PGOPTIONS; delete env.PGHOSTADDR;
  return env;
}

export function validateRemoteRepository(repository) {
  if (typeof repository !== 'string' || !/^(sftp:|s3:https:\/\/|rest:https:\/\/|b2:|azure:|gs:)/.test(repository)) fail('RESTIC_REPOSITORY must be a separate remote repository. Local paths and HTTP are refused.');
  if (/(?:\/\/|@|:)(?:localhost|127\.\d+\.\d+\.\d+|\[?::1\]?)(?=[:/]|$)/i.test(repository)) fail('A loopback backup repository is not off-server storage.');
}

export function validateRestore(config) {
  const test = config.test;
  if (test?.confirmation !== 'ISOLATED_TEST_INSTANCE' || !LOOPBACK.has(test?.host)) fail('Restore is allowed only on an explicitly designated isolated localhost test instance.');
  const sameHost = test.host === config.source?.host || (LOOPBACK.has(test.host) && LOOPBACK.has(config.source?.host));
  if (sameHost && Number(test.port) === Number(config.source?.port)) fail('Restore target must not be the source PostgreSQL instance.');
  return pgEnvironment(test);
}

function openDiagnosticLog(file,binary) {
  if(file===undefined)return undefined;
  let fd;
  try{
    if(typeof file!=='string'||!path.isAbsolute(file)||fs.realpathSync(file)!==path.resolve(file))throw new Error();
    const directory=fs.statSync(path.dirname(file)),uid=process.getuid?.();
    if(uid===undefined||!directory.isDirectory()||directory.uid!==uid||(directory.mode&0o777)!==0o700)throw new Error();
    fd=fs.openSync(file,fs.constants.O_WRONLY|fs.constants.O_APPEND|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
    const stat=fs.fstatSync(fd);
    if(!stat.isFile()||stat.uid!==uid||(stat.mode&0o777)!==0o600||stat.nlink!==1)throw new Error();
    fs.writeSync(fd,`\n[${new Date().toISOString()}] ${binary} stderr\n`);
    return fd;
  }catch{
    if(fd!==undefined)fs.closeSync(fd);
    fail('diagnosticLogPath must be an absolute, existing mode-0600 regular file in an owned mode-0700 directory, without symlinks or hard links.');
  }
}

const diagnosticHint = file => file===undefined?'Configure a protected diagnosticLogPath to retain command stderr.':'Inspect the configured protected diagnostic log.';

function execute(binary,args,{env=process.env,input,timeout=60*60*1000,diagnosticLogPath}={}) {
  const logFd=openDiagnosticLog(diagnosticLogPath,binary);
  try{
    // PostgreSQL/restic stderr can contain records, URLs or credentials: never echo it.
    const result=spawnSync(binary,args,{env,input,encoding:'utf8',windowsHide:true,timeout,maxBuffer:16*1024*1024,stdio:['pipe','pipe',logFd??'pipe']});
    if(result.error || result.status!==0) fail(`${binary} failed (exit ${result.status ?? 'unavailable'}). ${diagnosticHint(diagnosticLogPath)} No credentials are printed here.`);
    return result.stdout ?? '';
  }finally{if(logFd!==undefined)fs.closeSync(logFd);}
}

function snapshotSession(env,diagnosticLogPath) {
  return new Promise((resolve,reject)=>{
    const logFd=openDiagnosticLog(diagnosticLogPath,'psql');let child;
    try{child=spawn('psql',['-X','-qAt','--set','ON_ERROR_STOP=1'],{env,windowsHide:true,stdio:['pipe','pipe',logFd??'pipe']});}
    finally{if(logFd!==undefined)fs.closeSync(logFd);}
    let buffer='',settled=false; const lines=[];
    const timer=setTimeout(()=>{child.kill();if(!settled)reject(new Error(`PostgreSQL snapshot timed out. ${diagnosticHint(diagnosticLogPath)}`));},30000);
    child.stderr?.resume();
    child.on('error',()=>{clearTimeout(timer);if(!settled)reject(new Error(`Cannot start psql. ${diagnosticHint(diagnosticLogPath)}`));});
    child.on('exit',code=>{clearTimeout(timer);if(!settled)reject(new Error(`Snapshot session ended early (${code}). ${diagnosticHint(diagnosticLogPath)}`));});
    child.stdout.on('data',chunk=>{
      buffer+=chunk.toString();
      while(buffer.includes('\n')){const index=buffer.indexOf('\n');const line=buffer.slice(0,index).trim();buffer=buffer.slice(index+1);if(line)lines.push(line);}
      if(lines.length>=3&&!settled){
        try{
          const [snapshot,countsText,version]=lines;
          if(!/^[0-9A-Fa-f-]+$/.test(snapshot))throw new Error('Invalid exported snapshot.');
          const counts=JSON.parse(countsText); settled=true;clearTimeout(timer);
          resolve({snapshot,counts,version,close:()=>new Promise(done=>{if(child.exitCode!==null)return done();child.once('exit',done);child.stdin.end('ROLLBACK;\n');})});
        }catch(error){clearTimeout(timer);child.kill();reject(error);}
      }
    });
    child.stdin.write(`BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;\nSELECT pg_export_snapshot();\n${COUNTS_SQL}\nSHOW server_version_num;\n`);
  });
}

function retention(config) {
  return ['keepDaily','keepWeekly','keepMonthly'].map(key=>{
    if(!Number.isInteger(config[key])||config[key]<1)fail(`Set a positive integer ${key}.`);
    return config[key];
  });
}

function cleanupStage(stage,parent) {
  const resolved=path.resolve(stage),root=path.resolve(parent);
  if(path.dirname(resolved)!==root||!path.basename(resolved).startsWith('accounting-backup-'))fail('Refusing unsafe staging cleanup.');
  fs.rmSync(resolved,{recursive:true,force:true});
}

export async function backup(config,dependencies={}) {
  const run=dependencies.run ?? ((binary,args,options)=>execute(binary,args,{...options,diagnosticLogPath:config.diagnosticLogPath})),openSnapshot=dependencies.snapshot ?? snapshotSession,environment=dependencies.env ?? process.env;
  const env=pgEnvironment(config.source,environment);
  validateRemoteRepository(environment.RESTIC_REPOSITORY);
  if(!environment.RESTIC_PASSWORD_FILE||!fs.existsSync(environment.RESTIC_PASSWORD_FILE))fail('RESTIC_PASSWORD_FILE must point at an existing protected file.');
  if(!/^[a-zA-Z0-9_-]+$/.test(config.instance ?? ''))fail('Invalid backup instance name.');
  for(const key of ['stageDirectory','stateDirectory'])if(!path.isAbsolute(config[key]??''))fail(`${key} must be absolute.`);
  if(!Array.isArray(config.includePaths)||config.includePaths.length===0)fail('Explicit storage/config backup paths are required.');
  for(const entry of config.includePaths)if(!path.isAbsolute(entry)||!fs.existsSync(entry))fail('A configured storage/config backup path is missing.');
  if(config.excludePaths!==undefined&&(!Array.isArray(config.excludePaths)||config.excludePaths.some(entry=>typeof entry!=='string'||!path.isAbsolute(entry))))fail('Excluded backup paths must be explicit absolute paths.');
  if(!/^[a-zA-Z0-9_.-]+$/.test(config.dbConfigContainer??''))fail('Set the Supabase database container to back up its encryption configuration.');
  const [daily,weekly,monthly]=retention(config);
  fs.mkdirSync(config.stageDirectory,{recursive:true,mode:0o700});fs.mkdirSync(config.stateDirectory,{recursive:true,mode:0o700});
  const lock=path.join(config.stateDirectory,'backup.lock');let lockFd;
  try{lockFd=fs.openSync(lock,'wx',0o600);}catch{fail('A backup lock exists. Check for a running backup before removing a stale lock.');}
  let stage,session;
  try{
    stage=fs.mkdtempSync(path.join(config.stageDirectory,'accounting-backup-'));
    const archive=path.join(stage,'database.dump');
    session=await openSnapshot(env,config.diagnosticLogPath);
    run('pg_dump',['--format=custom','--file',archive,'--snapshot',session.snapshot],{env});
    fs.chmodSync(archive,0o600);
    run('pg_restore',['--list',archive],{env});
    const roles=run('pg_dumpall',['--globals-only','--no-role-passwords'],{env});
    fs.writeFileSync(path.join(stage,'roles.sql'),roles,{mode:0o600});
    // Includes pgsodium_root.key when present; this key is not in a logical dump.
    run('docker',['cp','-a',`${config.dbConfigContainer}:/etc/postgresql-custom`,path.join(stage,'db-config')],{env:environment});
    const manifest={format:1,createdAt:new Date().toISOString(),instance:config.instance,postgresVersion:session.version,sha256:await hashFile(archive),counts:session.counts};
    privateJson(path.join(stage,'manifest.json'),manifest);
    await session.close();session=undefined;
    const exclusions=(config.excludePaths??[]).flatMap(entry=>['--exclude',entry]);
    const result=run('restic',['backup','--json','--tag','accounting-app','--host',config.instance,...exclusions,'--',stage,...config.includePaths],{env:environment});
    const summary=result.split(/\r?\n/).filter(Boolean).map(line=>JSON.parse(line)).find(row=>row.message_type==='summary'&&row.snapshot_id);
    if(!summary||!/^[0-9a-f]{8,64}$/.test(summary.snapshot_id))fail('Backup did not return a valid remote snapshot ID.');
    run('restic',['check'],{env:environment});
    run('restic',['forget','--tag','accounting-app','--host',config.instance,'--group-by','host,tags','--keep-daily',String(daily),'--keep-weekly',String(weekly),'--keep-monthly',String(monthly),'--prune'],{env:environment});
    const state={completedAt:new Date().toISOString(),snapshot:summary.snapshot_id};
    privateJson(path.join(config.stateDirectory,'last-success.json'),state);
    return state;
  }finally{
    try{
      if(session)await session.close();
    }finally{
      try{
        if(stage)cleanupStage(stage,config.stageDirectory);
      }finally{
        try{fs.closeSync(lockFd);}finally{fs.unlinkSync(lock);}
      }
    }
  }
}

export async function restoreDrill(config,archive,manifestFile,dependencies={}) {
  const env=validateRestore(config),run=dependencies.run??((binary,args,options)=>execute(binary,args,{...options,diagnosticLogPath:config.diagnosticLogPath}));
  const manifest=json(manifestFile);
  if(manifest.format!==1||manifest.sha256!==await hashFile(archive))fail('Backup manifest or checksum does not match. Restore refused.');
  for(const table of TABLES)if(!/^\d+$/.test(String(manifest.counts?.[table]??'')))fail('Manifest lacks the expected table counts.');
  const version=run('psql',['-XqAt','--set','ON_ERROR_STOP=1','-c','SHOW server_version_num;'],{env}).trim();
  if(Math.floor(Number(version)/10000)!==Math.floor(Number(manifest.postgresVersion)/10000))fail('Test PostgreSQL must match the source major version and Supabase image/extensions.');
  const database=`accounting_restore_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  // Never accept an existing destination database name and never automatically drop it.
  run('createdb',['--maintenance-db',config.test.database,'--template','template0',database],{env});
  const testEnv={...env,PGDATABASE:database};
  try{
    run('pg_restore',['--exit-on-error','--clean','--if-exists','--dbname',database,path.resolve(archive)],{env:testEnv});
    const counts=JSON.parse(run('psql',['-XqAt','--set','ON_ERROR_STOP=1','-c',COUNTS_SQL],{env:testEnv}));
    for(const table of TABLES)if(String(counts[table])!==String(manifest.counts[table]))fail(`Restored count mismatch for ${table}.`);
    const rls=Number(run('psql',['-XqAt','--set','ON_ERROR_STOP=1','-c',RLS_SQL],{env:testEnv}).trim());
    if(rls!==APP_TABLES.length)fail('Not all restored application tables have RLS enabled.');
    return {database,verifiedTables:TABLES.length,rlsTables:rls,status:'database-checks-passed',remaining:'Test login, user isolation and business operations against a separate restored Supabase stack. Storage and secret configuration require the documented separate restore.'};
  }catch(error){throw new Error(`Restore drill failed. Disposable database ${database} was retained for inspection. ${error.message}`);}
}

export async function healthCheck(config,fetcher=fetch) {
  const results={};
  for(const [name,url,headers] of [
    ['frontend',config.appUrl&&new URL('/healthz',config.appUrl).href,{}],
    ['auth',config.apiUrl&&new URL('/auth/v1/health',config.apiUrl).href,{apikey:config.publicKey}],
    // The self-hosted gateway restricts OpenAPI (/rest/v1/) to admin keys.
    // An empty profile query checks the application schema without reading rows.
    ['databaseApi',config.apiUrl&&new URL('/rest/v1/profiles?select=id&limit=0',config.apiUrl).href,{apikey:config.publicKey}]
  ]){
    if(!url||new URL(url).protocol!=='https:')fail('Health checks require explicit HTTPS app/API URLs.');
    const response=await fetcher(url,{headers,signal:AbortSignal.timeout(10000),redirect:'error'});
    results[name]=response.ok;
  }
  if(Object.values(results).some(ok=>!ok))fail('An application, Auth or database health check failed.');
  return results;
}

export function backupFreshness(config,maxHours=30) {
  const state=json(path.join(config.stateDirectory,'last-success.json'));
  const age=Date.now()-Date.parse(state.completedAt);
  if(!Number.isFinite(age)||age<0||age>maxHours*3600000)fail('No sufficiently recent successful remote backup.');
  return {fresh:true,completedAt:state.completedAt};
}

async function cli() {
  const [command,configPath,...args]=process.argv.slice(2);
  if(!configPath)fail('Usage: node scripts/ops.mjs backup|restore-drill|backup-freshness CONFIG [archive manifest]');
  const config=json(configPath);
  const result=command==='backup'?await backup(config):command==='restore-drill'?await restoreDrill(config,args[0],args[1]):command==='backup-freshness'?backupFreshness(config):command==='health'?await healthCheck(config):fail('Unknown ops command.');
  console.log(JSON.stringify(result));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href)cli().catch(error=>{console.error(error.message);process.exitCode=1;});
