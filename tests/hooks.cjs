const {test} = require('node:test');
const assert = require('node:assert/strict');
const React=require('react');
const {create,act}=require('react-test-renderer');
const {QueryClient,QueryClientProvider}=require('@tanstack/react-query');
const {mocks}=require('./load.cjs');
const {collectionKey}=require('../src/lib/queryKeys.ts');
let user={id:'alice'}, isDemo=false, reads=0, writes=0, rpcError=null, collectionData=null;
const toasts=[];
const supabase={
 from(){reads++;const filters={};const builder={select(){return this;},eq(key,value){filters[key]=value;return this;},abortSignal(){return this;},maybeSingle:async()=>({data:collectionData,error:null}),order:async()=>({data:[{id:filters.user_id}],error:null})};return builder;},
 rpc:async(name,args)=>{writes++;assert.equal(args.p_user_id,user.id);return {data:args.p_revision+1,error:rpcError};},
 auth:{getSession:async()=>({data:{session:{user}}})}
};
mocks.set('@/integrations/supabase/client',{supabase});
mocks.set('@/contexts/auth',{useAuth:()=>({user})});
mocks.set('@/contexts/demo',{useDemoMode:()=>({isDemo})});
mocks.set('sonner',{toast:{error:x=>toasts.push(x),info:x=>toasts.push(x)}});
mocks.set('@/hooks/use-toast',{toast:x=>toasts.push(x)});
const {useCollection}=require('../src/hooks/useCollection.ts');
const {useInvoices}=require('../src/hooks/useInvoicesLogic.ts');
async function renderHook(hook,client){let result,renderer;const Probe=()=>{result=hook();return null;};const render=()=>React.createElement(QueryClientProvider,{client},React.createElement(Probe));await act(async()=>{renderer=create(render());await new Promise(r=>setTimeout(r,10));});return {get result(){return result;},async refresh(){await act(async()=>{renderer.update(render());await new Promise(r=>setTimeout(r,10));});},async close(){await act(()=>renderer.unmount());client.clear();}};}
test('collection writes confirm server success, keep data on failure, block demos',async()=>{
  user={id:'alice'};isDemo=false;writes=0;
  const client=new QueryClient({defaultOptions:{queries:{retry:false,gcTime:0}}});
  const hook=await renderHook(()=>useCollection('sales',[{id:'demo'}]),client);
  try{
    await hook.refresh();assert.deepEqual(hook.result[0],[]);
    rpcError={message:'offline'};
    await act(async()=>assert.equal(await hook.result[1]([{id:'unsaved'}]),false));
    assert.deepEqual(hook.result[0],[]);
    rpcError=null;await hook.refresh();
    await act(async()=>assert.equal(await hook.result[1]([{id:'saved'}]),true));
    await hook.refresh();assert.deepEqual(hook.result[0],[{id:'saved'}]);
    assert.equal(client.getQueryData(collectionKey('sales','alice',false)).revision,1);
    isDemo=true;await hook.refresh();const before=writes;
    await act(async()=>assert.equal(await hook.result[1]([{id:'never'}]),false));assert.equal(writes,before);
  }finally{await hook.close();}
});
test('demo invoices never read real records and account changes cannot reuse another cache',async()=>{
  user={id:'alice'};isDemo=true;reads=0;
  const client=new QueryClient({defaultOptions:{queries:{retry:false,gcTime:0}}});
  const hook=await renderHook(useInvoices,client);
  try{
    await hook.refresh();assert.equal(reads,0);assert.ok(hook.result.data.every(row=>row.id.startsWith('demo-')));
    isDemo=false;await hook.refresh();await hook.refresh();assert.equal(hook.result.data[0].id,'alice');
    user={id:'bob'};await hook.refresh();await hook.refresh();assert.equal(hook.result.data[0].id,'bob');
  }finally{await hook.close();}
});
test('collection conflict refreshes current data without retrying or committing the stale write',async()=>{
  for(const code of ['PT409','40001']){
    user={id:'alice'};isDemo=false;writes=0;rpcError=null;toasts.length=0;
    collectionData={records:[{id:'original'}],revision:1};
    const client=new QueryClient({defaultOptions:{queries:{retry:false,gcTime:0}}});
    const hook=await renderHook(()=>useCollection('sales'),client);
    try{
      await hook.refresh();
      assert.deepEqual(hook.result[0],[{id:'original'}]);
      collectionData={records:[{id:'another tab'}],revision:2};
      rpcError={code,message:'Данные изменились в другой вкладке. Обновите страницу и повторите изменение.'};
      await act(async()=>assert.equal(await hook.result[1]([{id:'stale edit'}]),false));
      await hook.refresh();
      assert.equal(writes,1,'a conflict must not automatically replay the rejected write');
      assert.deepEqual(hook.result[0],[{id:'another tab'}]);
      assert.equal(client.getQueryData(collectionKey('sales','alice',false)).revision,2);
      assert.ok(toasts.some(message=>message.includes('Изменения не сохранены: Данные изменились')));
      rpcError=null;
      await act(async()=>assert.equal(await hook.result[1](records=>[...records,{id:'explicit retry'}]),true));
      assert.equal(writes,2);
      assert.deepEqual(client.getQueryData(collectionKey('sales','alice',false)),{records:[{id:'another tab'},{id:'explicit retry'}],revision:3});
    }finally{await hook.close();collectionData=null;rpcError=null;}
  }
});
