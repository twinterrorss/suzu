const { APP_URL, browserOptions, installMockNetwork, seedSession } = require('./browser-support.cjs');
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch(browserOptions);
 const context=await browser.newContext({viewport:{width:1440,height:1000}});
 const page=await context.newPage();
 const errors=[],unexpected=[];
 page.on('pageerror',error=>errors.push(error.message));
 const {user, session} = await seedSession(context);
 let clients=[],writes=0,failWrite=false;
 const response=(route,data,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(data)});
 const blocked = await installMockNetwork(context,async route=>{
   const request=route.request(),url=new URL(request.url()),method=request.method();
   if(url.pathname==='/auth/v1/user')return response(route,user);
   if(url.pathname==='/auth/v1/token')return response(route,session);
   if(url.pathname==='/rest/v1/profiles')return response(route,[{id:user.id,full_name:'Тестовый пользователь',organization_name:'Тестовая компания'}]);
   if(url.pathname==='/rest/v1/clients'){
     if(method==='GET')return response(route,clients);
     writes++;
     if(failWrite)return response(route,{message:'Тест: запись недоступна',code:'42501'},403);
     const id=url.searchParams.get('id')?.replace(/^eq\./,'');
     const payload=request.postDataJSON();
     if(method==='POST'){const row={...(Array.isArray(payload)?payload[0]:payload),id:crypto.randomUUID(),created_at:new Date().toISOString()};clients.push(row);return response(route,{id:row.id},201);}
     if(method==='PATCH'){clients=clients.map(row=>row.id===id?{...row,...payload}:row);return response(route,{id});}
     if(method==='DELETE'){clients=clients.filter(row=>row.id!==id);return response(route,{id});}
   }
   unexpected.push(method+' '+url.pathname);return response(route,{message:'Unexpected fixture request'},500);
 });
 try{
   await page.goto(APP_URL+'/clients',{waitUntil:'domcontentloaded'});
   await page.getByRole('button',{name:'Добавить клиента',exact:true}).click();
   const dialog=page.getByRole('dialog');
   await dialog.getByLabel('Название / ФИО',{exact:true}).fill('Первый клиент');
   await dialog.getByLabel('БИН / ИИН',{exact:true}).fill('123456789012');
   await dialog.getByRole('button',{name:'Добавить',exact:true}).click();
   await dialog.waitFor({state:'hidden'});
   await page.getByRole('cell',{name:'Первый клиент',exact:true}).waitFor();
   assert.equal(clients.length,1);
   const row=page.getByRole('row').filter({hasText:'Первый клиент'});
   await row.hover();await row.getByRole('button',{name:'Действия',exact:true}).click();
   await page.getByRole('menuitem',{name:'Редактировать',exact:true}).click();
   assert.equal(await dialog.getByLabel('Название / ФИО',{exact:true}).inputValue(),'Первый клиент');
   await dialog.getByLabel('Название / ФИО',{exact:true}).fill('Изменённый клиент');
   failWrite=true;
   await dialog.getByRole('button',{name:'Сохранить',exact:true}).click();
   await page.getByText('Тест: запись недоступна',{exact:true}).waitFor();
   assert.equal(await dialog.isVisible(),true);assert.equal(clients[0].name,'Первый клиент');
   failWrite=false;
   await dialog.getByRole('button',{name:'Сохранить',exact:true}).click();
   await dialog.waitFor({state:'hidden'});
   await page.getByRole('cell',{name:'Изменённый клиент',exact:true}).waitFor();
   await page.reload({waitUntil:'domcontentloaded'});
   const edited=page.getByRole('row').filter({hasText:'Изменённый клиент'});
   await edited.waitFor();await edited.hover();await edited.getByRole('button',{name:'Действия',exact:true}).click();
   await page.getByRole('menuitem',{name:'Удалить',exact:true}).click();
   await page.getByRole('dialog').getByRole('button',{name:'Удалить',exact:true}).click();
   await page.getByText('Записи не найдены.',{exact:true}).waitFor();
   assert.equal(clients.length,0);assert.equal(writes,4);
   // A non-resident: no БИН/ИИН, a country code and a tax number there.
   await page.getByRole('button',{name:'Добавить клиента',exact:true}).click();
   await dialog.getByLabel('Название / ФИО',{exact:true}).fill('БелТрансМаш');
   await dialog.getByRole('checkbox',{name:'Нерезидент Казахстана'}).check();
   await dialog.getByLabel('Код страны',{exact:true}).fill('KZ');
   await dialog.getByRole('button',{name:'Добавить',exact:true}).click();
   await page.getByText('Код страны нерезидента — две латинские буквы, например RU',{exact:true}).waitFor();
   await dialog.getByLabel('Код страны',{exact:true}).fill('by');
   await dialog.getByLabel('Налоговый номер в стране регистрации',{exact:true}).fill('859641357000254110');
   await dialog.getByRole('button',{name:'Добавить',exact:true}).click();
   await dialog.waitFor({state:'hidden'});
   await page.getByRole('cell',{name:'нерезидент · BY · 859641357000254110',exact:true}).waitFor();
   assert.deepEqual([clients[0].bin_iin,clients[0].country,clients[0].foreign_tax_id],['','BY','859641357000254110']);
   assert.equal(writes,5);assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);assert.deepEqual(blocked,[]);
   console.log('PASS clients: create, prefilled edit, failed save retains form, successful update, reload, delete, non-resident');
 }catch(error){console.error('Failed at',page.url());console.error(errors,unexpected);throw error;}finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
