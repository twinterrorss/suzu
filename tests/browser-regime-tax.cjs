const { APP_URL, browserOptions, installMockNetwork, seedSession } = require('./browser-support.cjs');
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const money=text=>text.replace(/[\s  ]/g,' ');
(async()=>{
 const browser=await chromium.launch(browserOptions);
 const context=await browser.newContext({viewport:{width:1440,height:1000}});
 const page=await context.newPage();
 const errors=[],unexpected=[];
 page.on('pageerror',error=>errors.push(error.message));
 const {user, session} = await seedSession(context);
 let profile={id:user.id,full_name:'Тест',organization_name:'Иванов',entity_type:'ip',tax_regime:'simplified',vat_payer:false};
 const collections={
   sales:[
     {id:'s1',invoiceNumber:'1',client:'А',date:'2026-03-10',amount:1000000,status:'оплачено',paymentMethod:'Банк'},
     {id:'s2',invoiceNumber:'2',client:'Б',date:'2026-08-01',amount:2000000,status:'оплачено',paymentMethod:'Банк'},
     {id:'s3',invoiceNumber:'3',client:'В',date:'15.09.2026',amount:500000,status:'ожидание',paymentMethod:'Наличные'},
     {id:'s4',invoiceNumber:'4',client:'Г',date:'2025-12-31',amount:9999999,status:'оплачено',paymentMethod:'Банк'},
   ],
   expenses:[{id:'e1',title:'Аренда',category:'Офис',date:'2026-05-01',amount:1200000,status:'оплачено'}],
   transactions:[],
 };
 const response=(route,data,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(data)});
 const blocked = await installMockNetwork(context,async route=>{
   const request=route.request(),url=new URL(request.url()),method=request.method();
   if(url.pathname==='/auth/v1/user')return response(route,user);
   if(url.pathname==='/auth/v1/token')return response(route,session);
   if(url.pathname==='/rest/v1/profiles'&&method==='GET')return response(route,[profile]);
   if(url.pathname==='/rest/v1/user_collections'&&method==='GET'){
     const name=url.searchParams.get('name')?.replace(/^eq\./,'');
     return name in collections?response(route,{records:collections[name],revision:1}):response(route,null);
   }
   if(url.pathname.startsWith('/rest/v1/'))return response(route,[]); // payroll widgets on the same page
   unexpected.push(method+' '+url.pathname);return response(route,{message:'Unexpected fixture request'},500);
 });
 const total=async()=>money(await page.getByTestId('regime-tax-total').innerText());
 try{
   await page.goto(APP_URL+'/kazakhstan-tax',{waitUntil:'domcontentloaded'});
   await page.getByText('ИП · СНР на основе упрощённой декларации').waitFor();
   const period=page.getByLabel('Налоговый период',{exact:true});
   await period.click();await page.getByRole('option',{name:'II полугодие 2026',exact:true}).click();
   await page.getByText('По данным учёта, продаж за период: 2').waitFor();
   assert.equal(await page.getByLabel('Доход за период, ₸').inputValue(),'2500000','unpaid sales are included, other halves excluded');
   assert.equal(await total(),'100 000,00 ₸');
   await page.getByText('до 15.02.2027').waitFor();
   await page.getByText('Форма отчётности: 910.00').waitFor();
   await period.click();await page.getByRole('option',{name:'I полугодие 2026',exact:true}).click();
   assert.equal(await page.getByLabel('Доход за период, ₸').inputValue(),'1000000','last year sales are excluded');
   assert.equal(await total(),'40 000,00 ₸');
   await page.getByLabel('Ставка, %').fill('3');
   assert.equal(await total(),'30 000,00 ₸');
   await page.getByText(/решение маслихата/).waitFor();
   await page.getByLabel('Ставка, %').fill('7');
   await page.getByText('Ставка по упрощённой декларации — от 2% до 6%').waitFor();
   assert.equal(await page.getByTestId('regime-tax-total').count(),0,'no total for an invalid rate');
   await page.getByLabel('Ставка, %').fill('4');
   await page.getByLabel('Доход за период, ₸').fill('1 000,5');
   assert.equal(await total(),'40,02 ₸');
   await page.getByLabel('Доход за период, ₸').fill('12,345');
   await page.getByText('Введите сумму в тенге, не более двух знаков после запятой').waitFor();
   await page.getByRole('button',{name:'вернуть',exact:true}).click();
   assert.equal(await total(),'40 000,00 ₸');

   // General regime for an LLP: expenses are deducted, CIT 20%.
   profile={...profile,entity_type:'too',tax_regime:'general',vat_payer:true};
   await page.reload({waitUntil:'domcontentloaded'});
   await page.getByText('ТОО · Общеустановленный режим').waitFor();
   assert.equal(await page.getByLabel('Расходы к вычету, ₸').inputValue(),'1200000');
   assert.equal(await total(),'460 000,00 ₸'); // (3 500 000 − 1 200 000) × 20%
   await page.getByText('Форма отчётности: 100.00').waitFor();

   // Without a regime the card points to the company settings tab.
   profile={...profile,tax_regime:null};
   await page.reload({waitUntil:'domcontentloaded'});
   await page.getByRole('link',{name:'Заполнить реквизиты',exact:true}).click();
   await page.waitForURL('**/settings?tab=company');
   await page.getByText('Реквизиты компании',{exact:true}).waitFor();
   assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);assert.deepEqual(blocked,[]);
   console.log('PASS regime tax: ledger totals by period, rate range, manual override and reset, CIT with expenses, settings link');
 }catch(error){console.error('Failed at',page.url());console.error(errors,unexpected);throw error;}finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
