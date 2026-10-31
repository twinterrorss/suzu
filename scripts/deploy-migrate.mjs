import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { pgEnvironment } from './ops.mjs';

export function migrationSql(directory) {
  const files=fs.readdirSync(directory).filter(name=>/^\d{14}[-_].*\.sql$/.test(name)).sort();
  if(!files.length)throw new Error('No migration files found.');
  const quote=value=>`'${value.replaceAll("'","''")}'`;
  const migrations=files.map(name=>{
    const content=fs.readFileSync(path.join(directory,name));
    return {name,hash:crypto.createHash('sha256').update(content).digest('hex'),encoded:content.toString('base64')};
  });
  // One transaction and one lock: a failed migration records nothing and rolls back.
  return `BEGIN;
SELECT pg_advisory_xact_lock(712031,20261031);
CREATE SCHEMA IF NOT EXISTS accounting_ops;
REVOKE ALL ON SCHEMA accounting_ops FROM PUBLIC;
CREATE TABLE IF NOT EXISTS accounting_ops.migrations(name text PRIMARY KEY, sha256 text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now());
REVOKE ALL ON accounting_ops.migrations FROM PUBLIC;
DO $adopt$ BEGIN
  IF NOT EXISTS(SELECT 1 FROM accounting_ops.migrations) AND to_regclass('public.user_collections') IS NOT NULL THEN
    RAISE EXCEPTION 'Existing untracked database: reconcile migration history manually before using this runner';
  END IF;
END $adopt$;
${migrations.map(m=>`DO $migration$ DECLARE old_hash text; BEGIN
  SELECT sha256 INTO old_hash FROM accounting_ops.migrations WHERE name=${quote(m.name)};
  IF FOUND THEN
    IF old_hash<>${quote(m.hash)} THEN RAISE EXCEPTION 'Previously applied migration was modified: %',${quote(m.name)}; END IF;
  ELSE
    EXECUTE convert_from(decode(${quote(m.encoded)},'base64'),'UTF8');
    INSERT INTO accounting_ops.migrations(name,sha256) VALUES (${quote(m.name)},${quote(m.hash)});
  END IF;
END $migration$;`).join('\n')}
COMMIT;\n`;
}

function cli(){
  const [configFile,directory='supabase/migrations']=process.argv.slice(2);
  if(!configFile)throw new Error('Usage: node scripts/deploy-migrate.mjs OPS_CONFIG [migrations_directory]');
  const config=JSON.parse(fs.readFileSync(configFile,'utf8'));
  const result=spawnSync('psql',['-X','--set','ON_ERROR_STOP=1'],{env:pgEnvironment(config.source),input:migrationSql(directory),encoding:'utf8',windowsHide:true,timeout:120000});
  if(result.error||result.status!==0)throw new Error('Migration failed; the transaction was rolled back. Check protected database logs and migration history.');
  console.log('Migration transaction completed. Existing file checksums matched.');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){try{cli();}catch(error){console.error(error.message);process.exitCode=1;}}
