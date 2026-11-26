const { APP_URL, browserOptions, installMockNetwork, seedSession } = require('./browser-support.cjs');
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch(browserOptions);
 const context=await browser.newContext({viewport:{width:1440,height:1000}});
 const page=await context.newPage();
 const errors=[],unexpected=[],writes=[];
 page.on('pageerror',error=>errors.push(error.message));
 const {user, session} = await seedSession(context);
 let profile={id:user.id,full_name:'Тестовый пользователь',organization_name:'Тестовая компания',vat_payer:false};
 const response=(route,data,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(data)});
 const blocked = await installMockNetwork(context,async route=>{
   const request=route.request(),url=new URL(request.url()),method=request.method();
   if(url.pathname==='/auth/v1/user')return response(route,user);
   if(url.pathname==='/auth/v1/token')return response(route,session);
   if(url.pathname==='/rest/v1/profiles'){
     if(method==='GET')return response(route,[profile]);
     if(method==='POST'){const payload=request.postDataJSON();writes.push(payload);profile={...profile,...(Array.isArray(payload)?payload[0]:payload)};return response(route,null,201);}
   }
   unexpected.push(method+' '+url.pathname);return response(route,{message:'Unexpected fixture request'},500);
 });
 try{
   await page.goto(APP_URL+'/settings',{waitUntil:'domcontentloaded'});
   await page.getByRole('tab',{name:'Компания',exact:true}).click();
   assert.equal(await page.getByLabel('Название организации',{exact:true}).inputValue(),'Тестовая компания');
   await page.getByLabel('Организационно-правовая форма',{exact:true}).click();
   await page.getByRole('option',{name:'ТОО',exact:true}).click();
   // The select commits after its closing animation, so wait for the value instead of reading it once.
   await page.waitForFunction(()=>document.getElementById('kbe')?.value==='17',null,{timeout:5000}).catch(()=>{throw new Error('resident legal entity КБе is not suggested');});
   // IP-only regimes are not offered to an LLP.
   await page.getByLabel('Налоговый режим',{exact:true}).click();
   assert.equal(await page.getByRole('option',{name:/мобильного приложения/}).count(),0);
   await page.getByRole('option',{name:'СНР на основе упрощённой декларации',exact:true}).click();
   assert.equal(await page.getByRole('switch',{name:'Плательщик НДС'}).isDisabled(),true,'simplified regime excludes VAT');
   await page.getByLabel('Налоговый режим',{exact:true}).click();
   await page.getByRole('option',{name:'Общеустановленный режим',exact:true}).click();
   await page.getByLabel('БИН',{exact:true}).fill('971240001316');
   await page.getByLabel('ИИК (IBAN)',{exact:true}).fill('kz86 125K ZT50 0410 0100');
   await page.getByRole('button',{name:'Сохранить реквизиты',exact:true}).click();
   await page.getByText('БИН/ИИН должен состоять из 12 цифр с верной контрольной цифрой',{exact:true}).waitFor();
   assert.equal(writes.length,0,'invalid requisites are not sent');
   await page.getByLabel('БИН',{exact:true}).fill('971240001315');
   await page.getByRole('switch',{name:'Плательщик НДС'}).click();
   await page.getByLabel('Дата постановки на учёт по НДС',{exact:true}).fill('2026-02-01');
   await page.getByLabel('БИК',{exact:true}).fill('hsbkkzkx');
   await page.getByRole('button',{name:'Сохранить реквизиты',exact:true}).click();
   await page.getByText('Реквизиты компании сохранены',{exact:true}).waitFor();
   assert.equal(writes.length,1);
   const saved=Array.isArray(writes[0])?writes[0][0]:writes[0];
   assert.deepEqual({entity_type:saved.entity_type,bin_iin:saved.bin_iin,tax_regime:saved.tax_regime,vat_payer:saved.vat_payer,vat_registration_date:saved.vat_registration_date,kbe:saved.kbe,bik:saved.bik,iban:saved.iban,organization_name:saved.organization_name},
     {entity_type:'too',bin_iin:'971240001315',tax_regime:'general',vat_payer:true,vat_registration_date:'2026-02-01',kbe:'17',bik:'HSBKKZKX',iban:'KZ86125KZT5004100100',organization_name:'Тестовая компания'});
   // The profile tab must not overwrite the organization name any more.
   await page.getByRole('tab',{name:'Профиль',exact:true}).click();
   await page.getByRole('button',{name:'Сохранить изменения',exact:true}).click();
   await page.getByText('Профиль сохранён',{exact:true}).waitFor();
   const profileWrite=Array.isArray(writes[1])?writes[1][0]:writes[1];
   assert.equal('organization_name' in profileWrite,false);
   assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);assert.deepEqual(blocked,[]);
   console.log('PASS company requisites: regime filtering, checksum errors block save, normalized upsert, profile tab keeps requisites');
 }catch(error){console.error('Failed at',page.url());console.error(errors,unexpected);throw error;}finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
