const {test}=require('node:test');
const assert=require('node:assert/strict');
const {mocks}=require('./load.cjs');
let handler;
const env={SUPABASE_URL:'https://backend.test',SUPABASE_ANON_KEY:'test-public',HUGGING_FACE_ACCESS_TOKEN:'test-secret'};
mocks.set('https://deno.land/std@0.168.0/http/server.ts',{serve:fn=>{handler=fn;}});
mocks.set('https://esm.sh/@huggingface/inference@4.13.28',{InferenceClient:class{async textToImage(){return new Blob([new Uint8Array(400000)],{type:'image/png'});}}});
global.Deno={env:{get:key=>env[key]}};
require('../supabase/functions/generate-logo/index.ts');
test('image function requires a user and safely encodes large image responses',async()=>{
 const fetchBefore=global.fetch;
 global.fetch=async()=>new Response('{}',{status:200});
 try{
   const request=(body,auth=true)=>new Request('https://function.test',{method:'POST',headers:auth?{Authorization:'Bearer test'}:{},body:JSON.stringify(body)});
   assert.equal((await handler(request({prompt:'logo'},false))).status,401);
   assert.equal((await handler(request({prompt:''}))).status,400);
   const response=await handler(request({prompt:'logo'}));
   assert.equal(response.status,200);assert.ok((await response.json()).image.startsWith('data:image/png;base64,'));
   env.HUGGING_FACE_ACCESS_TOKEN='';assert.equal((await handler(request({prompt:'logo'}))).status,503);
 }finally{global.fetch=fetchBefore;delete global.Deno;}
});
