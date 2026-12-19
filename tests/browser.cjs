const { APP_URL, browserOptions, installMockNetwork } = require('./browser-support.cjs');
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
(async()=>{
 const browser=await chromium.launch(browserOptions);
 const context=await browser.newContext({viewport:{width:1440,height:1000}});
 const page=await context.newPage();
 const errors=[],apiRequests=[],badResponses=[];
 page.on('pageerror',error=>{errors.push(error.message);console.error('BROWSER ERROR',error.message);});
 page.on('response',response=>{if(response.url().startsWith(APP_URL)&&response.status()>=400)badResponses.push(response.status()+' '+response.url());});
 const blocked = await installMockNetwork(context,route=>{apiRequests.push(route.request().url());return route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'No live backend in browser smoke test'})});});
 const routes=['dashboard','sales','expenses','transactions','invoices','clients','reports','employees','payroll','taxes','kazakhstan-tax','chart-of-accounts','settings','categories','tmz','inventory','power-of-attorney','declarations','contracts','esf','goszakup'];
 try{
   await page.goto(APP_URL, {waitUntil:'domcontentloaded'});
   await page.getByRole('heading', {name:'Бесплатная бухгалтерская программа',exact:true}).waitFor();
   assert.match(await page.title(), /Suzu/);
   await page.setViewportSize({width:390,height:844});
   assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'Landing fits mobile width');
   fs.mkdirSync(path.join(__dirname,'../.local'),{recursive:true});
   await page.screenshot({path:path.join(__dirname,'../.local/landing-mobile.png'),fullPage:true});
   await page.setViewportSize({width:1440,height:1000});
   await page.screenshot({path:path.join(__dirname,'../.local/landing-desktop.png'),fullPage:true});
   for(const route of routes){
     await page.goto(APP_URL+'/'+route+'?demo=1',{waitUntil:'domcontentloaded'});
     await page.locator('main').waitFor();
     await page.waitForTimeout(120);
     assert.ok((await page.locator('main').innerText()).length>20,route);
     console.log('PASS demo /'+route);
   }
   assert.deepEqual(apiRequests,[],'Demo must never access backend');
   await page.goto(APP_URL+'/dashboard?demo=1');await page.locator('main').waitFor();
   await page.getByRole('button',{name:'Свернуть меню',exact:true}).click();
   await page.waitForTimeout(350);
   assert.ok((await page.locator('main').boundingBox()).x<100,'Collapsed sidebar should free space');
   await page.setViewportSize({width:390,height:844});
   await page.getByRole('button',{name:'Меню',exact:true}).click();
   fs.mkdirSync(path.join(__dirname,'../.local'),{recursive:true});
   await page.screenshot({path:path.join(__dirname,'../.local/mobile-review.png')});
   await page.goto(APP_URL+'/power-of-attorney?demo=1');
   const createDocument=page.getByRole('button',{name:'Создать доверенность',exact:true});
   await createDocument.waitFor();
   assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'Power of attorney fits mobile width');
   const createBounds=await createDocument.boundingBox();
   assert.ok(createBounds.x>=0&&createBounds.x+createBounds.width<=390, 'Create document button stays within viewport');
   await createDocument.click();
   await page.getByRole('dialog').waitFor();
   await page.screenshot({path:path.join(__dirname,'../.local/power-of-attorney-mobile.png')});
   await page.goto(APP_URL+'/settings');await page.locator('main').waitFor();
   await page.getByRole('button',{name:'Выйти из деморежима',exact:true}).click();
   await page.waitForURL('**/signin');
   await page.goto(APP_URL+'/dashboard');await page.waitForURL('**/signin');
   await page.goto(APP_URL+'/reset-password');
   await page.getByRole('heading',{name:/парол/i}).waitFor();
   assert.deepEqual(errors,[],'Browser runtime errors');assert.deepEqual(badResponses,[],'Failed local assets');assert.deepEqual(blocked,[],'Unexpected external network');
   console.log('PASS responsive navigation, demo exit, private route guard, password reset');
 }catch(error){console.error('Failed at',page.url());if(await page.locator('body').count())console.error((await page.locator('body').innerText()).slice(0,1600));throw error;}finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
