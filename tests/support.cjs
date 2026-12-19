// Messages between users and administrators: who may read and write which conversation.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {PGlite} = require('@electric-sql/pglite');
const {root} = require('./load.cjs');
const S = require('../src/utils/support.ts');
const A='00000000-0000-4000-8000-000000000001', B='00000000-0000-4000-8000-000000000002', ADMIN='00000000-0000-4000-8000-0000000000aa';

async function setup() {
  const db=new PGlite();
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
    CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,raw_user_meta_data jsonb DEFAULT '{}');
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    GRANT USAGE ON SCHEMA auth,public TO authenticated,anon;`);
  const dir=path.join(root,'supabase/migrations');
  for(const file of fs.readdirSync(dir).filter(f=>f.endsWith('.sql')).sort()) {
    try { await db.exec(fs.readFileSync(path.join(dir,file),'utf8')); } catch(error) { throw new Error(file+': '+error.message); }
  }
  await db.query("INSERT INTO auth.users(id,email) VALUES ($1,'a@example.test'),($2,'b_100%@example.test'),($3,'admin@example.test')",[A,B,ADMIN]);
  await db.query("INSERT INTO public.profiles(id,full_name,organization_name) VALUES ($1,'Айгерим','ТОО «Альфа»') ON CONFLICT(id) DO UPDATE SET full_name=EXCLUDED.full_name,organization_name=EXCLUDED.organization_name",[A]);
  await db.query('INSERT INTO public.app_admins(user_id) VALUES ($1)',[ADMIN]);
  return db;
}
async function login(db,id) {
  await db.exec('RESET ROLE');
  await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)",[id]);
  await db.exec('SET ROLE authenticated');
}
const send=(db,body,to=null)=>db.query('SELECT * FROM public.send_support_message($1,$2)',[body,to]).then(r=>r.rows[0]);
const unread=db=>db.query('SELECT public.support_unread_count() AS n').then(r=>r.rows[0].n);
const rows=db=>db.query('SELECT user_id,from_admin,body FROM public.support_messages ORDER BY id').then(r=>r.rows);

test('support: users see only their conversation, administrators see and answer all', async()=>{
  const db=await setup();
  try {
    await login(db,A);
    assert.equal((await db.query('SELECT public.is_app_admin() AS a')).rows[0].a,false);
    const first=await send(db,'  Здравствуйте, не сохраняется ЭСФ  ');
    assert.equal(first.body,'Здравствуйте, не сохраняется ЭСФ');
    assert.equal(first.from_admin,false);
    // A user cannot write as an administrator, into another conversation or directly into the table.
    await assert.rejects(send(db,'Подделка',B),e=>e.code==='42501');
    await assert.rejects(db.query("INSERT INTO public.support_messages(user_id,from_admin,body) VALUES ($1,true,'x')",[A]),e=>e.code==='42501');
    await assert.rejects(db.query('UPDATE public.support_messages SET body=$1',['x']),e=>e.code==='42501');
    await assert.rejects(db.query('SELECT * FROM public.app_admins'),e=>e.code==='42501');
    await assert.rejects(db.query("INSERT INTO public.app_admins(user_id) VALUES ($1)",[A]),e=>e.code==='42501');
    await assert.rejects(db.query('SELECT * FROM public.admin_support_conversations()'),e=>e.code==='42501');
    await assert.rejects(db.query("SELECT * FROM public.admin_find_users('example')"),e=>e.code==='42501');
    await assert.rejects(db.query('SELECT public.mark_support_read($1)',[B]),e=>e.code==='42501');
    for(const body of ['','   ','x'.repeat(4001)]) await assert.rejects(send(db,body),e=>e.code==='23514');

    await login(db,B);
    await send(db,'Вопрос от Б');
    assert.deepEqual((await rows(db)).map(r=>r.body),['Вопрос от Б'],'B sees only own conversation');
    assert.equal(await unread(db),0);

    await login(db,ADMIN);
    assert.equal((await db.query('SELECT public.is_app_admin() AS a')).rows[0].a,true);
    assert.equal(await unread(db),2);
    const conversations=(await db.query('SELECT * FROM public.admin_support_conversations()')).rows;
    assert.deepEqual(conversations.map(c=>[c.user_id,c.unread,c.last_body]),[[B,1,'Вопрос от Б'],[A,1,'Здравствуйте, не сохраняется ЭСФ']]);
    assert.deepEqual([conversations[1].email,conversations[1].full_name,conversations[1].organization_name],['a@example.test','Айгерим','ТОО «Альфа»']);
    assert.equal((await rows(db)).length,2,'administrator reads every conversation');
    assert.equal((await db.query('SELECT public.mark_support_read($1) AS n',[A])).rows[0].n,1);
    assert.equal(await unread(db),1);
    const reply=await send(db,'Проверьте дату оборота',A);
    assert.equal(reply.from_admin,true);
    assert.equal(reply.user_id,A);
    await assert.rejects(send(db,'Никому','00000000-0000-4000-8000-0000000000ff'),e=>e.code==='23503');
    // Writing first: find a user by name or organization.
    const found=(await db.query("SELECT * FROM public.admin_find_users('альфа')")).rows;
    assert.deepEqual(found.map(u=>u.email),['a@example.test']);
    // LIKE wildcards in the query are literal.
    assert.deepEqual((await db.query("SELECT * FROM public.admin_find_users('_100%')")).rows.map(u=>u.email),['b_100%@example.test']);
    assert.deepEqual((await db.query("SELECT * FROM public.admin_find_users('%')")).rows,[]);
    assert.deepEqual((await db.query("SELECT * FROM public.admin_find_users('x')")).rows,[]);

    await login(db,A);
    assert.equal(await unread(db),1);
    assert.deepEqual((await rows(db)).map(r=>[r.from_admin,r.body]),[[false,'Здравствуйте, не сохраняется ЭСФ'],[true,'Проверьте дату оборота']]);
    assert.equal((await db.query('SELECT public.mark_support_read() AS n')).rows[0].n,1);
    assert.equal(await unread(db),0);
    const read=(await db.query('SELECT read_at FROM public.support_messages WHERE from_admin')).rows[0].read_at;
    assert.ok(read instanceof Date);

    // A daily limit for users; administrators are not limited.
    for(let i=0;i<49;i++) await send(db,'Сообщение '+i);
    await assert.rejects(send(db,'Пятьдесят первое'),e=>e.code==='54000');
    await login(db,ADMIN);
    for(let i=0;i<55;i++) await send(db,'Ответ '+i,A);

    await db.exec('RESET ROLE; SET ROLE anon');
    await assert.rejects(db.query('SELECT * FROM public.support_messages'),e=>e.code==='42501');
    await assert.rejects(send(db,'Аноним'),e=>e.code==='42501');
  } finally { await db.close(); }
});

test('support: grouping and labels in the browser', ()=>{
  assert.equal(S.MAX_MESSAGE_CHARS,4000);
  const at=(iso,id,fromAdmin=false)=>({id,user_id:A,from_admin:fromAdmin,author_id:null,body:'x',created_at:iso,read_at:null});
  const days=S.groupByDay([at('2026-12-09T10:00:00+05:00',1),at('2026-12-09T11:00:00+05:00',2),at('2026-12-10T09:00:00+05:00',3,true)]);
  assert.deepEqual(days.map(d=>d.messages.map(m=>m.id)),[[1,2],[3]]);
  assert.equal(S.conversationName({email:'a@example.test',full_name:'Айгерим',organization_name:'ТОО «Альфа»'}),'Айгерим · ТОО «Альфа»');
  assert.equal(S.conversationName({email:'a@example.test',full_name:null,organization_name:''}),'a@example.test');
  assert.equal(S.conversationName({email:null,full_name:null,organization_name:null}),'Удалённый пользователь');
});

test('support: Telegram notice reads the message with the user token and sends it once', async()=>{
  const http=require('node:http');
  const {pathToFileURL}=require('node:url');
  const {createProxy}=await import(pathToFileURL(path.join(root,'scripts/esf-proxy.mjs')).href);
  const ORIGIN='https://suzu.kz';
  let clock=Date.parse('2026-12-11T10:00:00Z');
  const sent=[], reads=[], logs=[];
  let telegramDown=false;
  const message={id:7,user_id:'user-1',from_admin:false,body:'Не сохраняется ЭСФ',created_at:'2026-12-11T09:58:00Z'};
  const fetchImpl=async(url,init={})=>{
    if(url.endsWith('/auth/v1/user')) return init.headers.Authorization==='Bearer good'?{status:200,json:async()=>({id:'user-1',email:'a@example.test'})}
      :init.headers.Authorization==='Bearer admin'?{status:200,json:async()=>({id:'admin-1',email:'admin@example.test'})}:{status:401,json:async()=>({})};
    if(url.startsWith('http://supabase/rest/v1/support_messages')){ reads.push(init.headers.Authorization);
      const id=Number(/id=eq\.(\d+)/.exec(url)[1]);
      return {status:200,json:async()=>id===7?[message]:id===8?[{...message,id:8,from_admin:true}]:id===9?[{...message,id:9,created_at:'2026-12-11T09:00:00Z'}]:[]}; }
    if(url.startsWith('http://supabase/rest/v1/profiles')) return {status:200,json:async()=>[{full_name:'Айгерим',organization_name:'ТОО «Альфа»'}]};
    if(url.startsWith('https://telegram.test/botBOT/sendMessage')){ if(telegramDown) return {ok:false,status:502}; sent.push(JSON.parse(init.body)); return {ok:true,status:200}; }
    throw new Error('unexpected '+url);
  };
  const start=async support=>{
    const handle=createProxy({allowedOrigin:ORIGIN,supabaseUrl:'http://supabase',anonKey:'anon',fetch:fetchImpl,log:e=>logs.push(e),now:()=>clock,support});
    const server=http.createServer((req,res)=>{handle(req,res);});
    await new Promise(r=>server.listen(0,'127.0.0.1',r));
    const base=`http://127.0.0.1:${server.address().port}`;
    return {server,call:(body,token='good')=>fetch(base+'/support/notify',{method:'POST',body:JSON.stringify(body),headers:{Authorization:'Bearer '+token,Origin:ORIGIN,'Content-Type':'application/json'}})};
  };
  const off=await start({});
  try { assert.equal((await off.call({id:7})).status,204); assert.equal(reads.length,0,'not configured: nothing is read'); }
  finally { await new Promise(r=>off.server.close(r)); }
  const p=await start({botToken:'BOT',chatId:'42',telegramUrl:'https://telegram.test',appUrl:'https://suzu.kz/'});
  try {
    const pre=await fetch(`http://127.0.0.1:${p.server.address().port}/support/notify`,{method:'OPTIONS',headers:{Origin:ORIGIN}});
    assert.equal(pre.status,204);
    assert.equal((await p.call({id:7},'bad')).status,401);
    assert.equal((await p.call({id:'7'})).status,400);
    telegramDown=true;
    assert.equal((await p.call({id:7})).status,502);
    telegramDown=false;
    assert.equal((await p.call({id:7})).status,204,'a failed notice can be retried');
    assert.equal((await p.call({id:7})).status,204);
    assert.equal(sent.length,1,'sent once');
    assert.equal(sent[0].chat_id,'42');
    assert.equal(sent[0].text,'Новое сообщение в поддержке Suzu\nОт: Айгерим · ТОО «Альфа» (a@example.test)\n\nНе сохраняется ЭСФ\n\nОтветить: https://suzu.kz/support?user=user-1');
    assert.ok(reads.every(auth=>auth==='Bearer good'),'read with the user token');
    // Administrator replies, old messages, other people's and missing messages are not announced.
    assert.equal((await p.call({id:8})).status,404);
    assert.equal((await p.call({id:9})).status,410);
    assert.equal((await p.call({id:7},'admin')).status,204,'already announced');
    assert.equal((await p.call({id:10},'admin')).status,404);
    assert.equal(sent.length,1);
    assert.equal(JSON.stringify(logs).includes('ЭСФ'),false,'logs carry no text');
    assert.deepEqual(logs.map(l=>l.result).filter(Boolean),['not_configured','bad_request','telegram_failed','sent','duplicate','not_found','stale','duplicate','not_found']);
  } finally { await new Promise(r=>p.server.close(r)); }
});
