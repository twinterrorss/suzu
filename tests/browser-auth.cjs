const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const {APP_URL,browserOptions,installMockNetwork,seedSession}=require('./browser-support.cjs');

(async()=>{
  const browser=await chromium.launch(browserOptions);
  const context=await browser.newContext();
  const page=await context.newPage();
  const errors=[],unexpected=[],calls={signup:0,signin:0,verify:0,resend:0,recovery:0};
  page.on('pageerror',error=>errors.push(error.message));
  let email='';
  const user={id:'00000000-0000-4000-8000-000000000009',email:'auth@example.test',aud:'authenticated',role:'authenticated',app_metadata:{provider:'email'},user_metadata:{},created_at:new Date().toISOString()};
  const respond=(route,data,status=200)=>route.fulfill({status,contentType:'application/json',headers:{'x-supabase-api-version':'2024-01-01','access-control-expose-headers':'X-Supabase-Api-Version'},body:JSON.stringify(data)});
  await installMockNetwork(context,async route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.pathname==='/auth/v1/signup'){
      calls.signup++;
      const body=request.postDataJSON();email=body.email;
      assert.equal(email,user.email);assert.equal(body.password.length>=8,true);
      return respond(route,{...user,email_confirmed_at:null,identities:[]});
    }
    if(url.pathname==='/auth/v1/verify'){
      calls.verify++;
      const body=request.postDataJSON();assert.equal(body.email,user.email);
      if(body.token!=='654321')return respond(route,{code:'otp_expired',msg:'expired',message:'expired'},403);
      return respond(route,{user:{...user,email_confirmed_at:new Date().toISOString()}});
    }
    if(url.pathname==='/auth/v1/resend'){calls.resend++;return respond(route,{});}
    if(url.pathname==='/auth/v1/recover'){calls.recovery++;return respond(route,{});}
    if(url.pathname==='/auth/v1/token'&&url.searchParams.get('grant_type')==='password'){
      calls.signin++;assert.equal(request.postDataJSON().email,user.email);
      return respond(route,{code:'email_not_confirmed',message:'Email not confirmed'},400);
    }
    unexpected.push(request.method()+' '+url.pathname);
    return respond(route,{message:'Unexpected fixture request'},500);
  });
  try{
    await page.goto(APP_URL+'/signup');
    await page.getByLabel('Полное имя',{exact:true}).fill('Тестовый пользователь');
    await page.getByLabel('Название организации',{exact:true}).fill('Тестовая организация');
    await page.getByLabel('Электронная почта',{exact:true}).fill(user.email);
    await page.getByLabel('Пароль',{exact:true}).fill('Test-password-123');
    await page.getByLabel('Подтвердите пароль',{exact:true}).fill('Test-password-123');
    await page.getByRole('button',{name:'Зарегистрироваться',exact:true}).click();
    await page.waitForURL('**/verify-email');
    await page.getByRole('heading',{name:'Подтвердите вашу почту'}).waitFor();
    assert.equal(calls.signup,1);
    assert.equal(await page.getByLabel('Электронная почта',{exact:true}).inputValue(),user.email);
    assert.equal(await page.getByRole('button',{name:/Отправить повторно через/}).isDisabled(),true);
    await page.reload();
    await page.getByRole('heading',{name:'Подтвердите вашу почту'}).waitFor();
    assert.equal(await page.getByLabel('Электронная почта',{exact:true}).inputValue(),user.email);
    await page.getByLabel('Код подтверждения').fill('111111');
    await page.getByRole('button',{name:'Подтвердить',exact:true}).click();
    await page.getByRole('alert').filter({hasText:'Не удалось подтвердить код'}).waitFor();
    assert.equal(calls.verify,1);
    assert.ok(page.url().endsWith('/verify-email'));
    await page.getByLabel('Код подтверждения').fill('654321');
    await page.getByRole('button',{name:'Подтвердить',exact:true}).click();
    await page.waitForURL('**/signin');
    assert.equal(await page.evaluate(()=>sessionStorage.getItem('accounting-app.pending-verification')),null);
    // An unconfirmed account can reach resend again from sign-in, without knowing the URL.
    // The URL changes before the lazy sign-in page replaces the verification page, which has its own
    // email field: wait for the password field so the email lands on the sign-in form.
    await page.getByLabel('Пароль',{exact:true}).waitFor();
    await page.getByLabel('Электронная почта',{exact:true}).fill(user.email);
    await page.getByLabel('Пароль',{exact:true}).fill('Test-password-123');
    await page.getByRole('button',{name:'Войти',exact:true}).click();
    await page.waitForURL('**/verify-email');
    assert.equal(calls.signin,1);
    assert.equal(await page.getByLabel('Электронная почта',{exact:true}).inputValue(),user.email);
    assert.equal(await page.getByRole('button',{name:'Отправить повторно',exact:true}).isEnabled(),true);
    // Visiting verification directly without an authenticated session still permits resend.
    await page.goto(APP_URL+'/verify-email');
    await page.getByLabel('Электронная почта',{exact:true}).fill(user.email);
    await page.getByRole('button',{name:'Отправить повторно',exact:true}).click();
    await page.getByRole('status').filter({hasText:'письмо отправлено'}).waitFor();
    assert.equal(calls.resend,1);
    assert.equal(await page.getByRole('button',{name:/Отправить повторно через/}).isDisabled(),true);
    // An expired callback must show an explanation and a new-link form, never a password form.
    await page.goto(APP_URL+'/reset-password#error=access_denied&error_code=otp_expired&error_description=SECRET_SHOULD_NOT_RENDER');
    await page.getByRole('alert').filter({hasText:'Ссылка восстановления недействительна'}).waitFor();
    assert.equal(await page.getByLabel('Новый пароль',{exact:true}).count(),0);
    assert.equal((await page.locator('body').innerText()).includes('SECRET_SHOULD_NOT_RENDER'),false);
    await page.getByLabel('Email',{exact:true}).fill(user.email);
    await page.getByRole('button',{name:'Отправить письмо',exact:true}).click();
    await page.getByRole('status').filter({hasText:'Если аккаунт существует'}).waitFor();
    assert.equal(calls.recovery,1);
    assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
    const recoveryContext=await browser.newContext(),recoveryPage=await recoveryContext.newPage();
    let passwordWrites=0;
    const confirmedUser={...user,email_confirmed_at:new Date().toISOString()};
    await installMockNetwork(recoveryContext,async route=>{
      const request=route.request(),url=new URL(request.url());
      if(url.pathname==='/auth/v1/user'){
        if(request.method()==='PUT'){passwordWrites++;assert.equal(request.postDataJSON().password,'New-password-456');}
        return respond(route,confirmedUser);
      }
      if(url.pathname==='/rest/v1/profiles')return respond(route,{id:user.id,full_name:'Тест',organization_name:'Тест'});
      if(url.pathname==='/rest/v1/user_collections')return respond(route,null);
      unexpected.push(request.method()+' '+url.pathname);
      return respond(route,{message:'Unexpected fixture request'},500);
    });
    const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
    const accessToken=encode({alg:'HS256',typ:'JWT'})+'.'+encode({sub:user.id,exp:Math.floor(Date.now()/1000)+3600,amr:[{method:'recovery',timestamp:Math.floor(Date.now()/1000)}]})+'.fixture';
    await recoveryPage.goto(APP_URL+'/reset-password#'+new URLSearchParams({access_token:accessToken,refresh_token:'fixture-refresh',expires_in:'3600',token_type:'bearer',type:'recovery'}));
    await recoveryPage.getByLabel('Новый пароль',{exact:true}).waitFor();
    // The SDK consumes the link, but the current recovery session must survive a reload.
    assert.equal(new URL(recoveryPage.url()).hash,'');
    await recoveryPage.reload();
    await recoveryPage.getByLabel('Новый пароль',{exact:true}).fill('New-password-456');
    await recoveryPage.getByLabel('Повторите пароль',{exact:true}).fill('Wrong-password-456');
    await recoveryPage.getByRole('button',{name:'Сохранить пароль',exact:true}).click();
    await recoveryPage.getByRole('alert').filter({hasText:'Пароли не совпадают'}).waitFor();
    assert.equal(passwordWrites,0);
    await recoveryPage.getByLabel('Повторите пароль',{exact:true}).fill('New-password-456');
    await recoveryPage.getByRole('button',{name:'Сохранить пароль',exact:true}).click();
    await recoveryPage.waitForURL('**/dashboard');
    assert.equal(passwordWrites,1);
    assert.deepEqual(unexpected,[]);
    await recoveryContext.close();
    // A normal stored login must not be mistaken for a password recovery session.
    const normalContext=await browser.newContext(),normalPage=await normalContext.newPage();
    await seedSession(normalContext);
    await installMockNetwork(normalContext,async route=>{
      if(new URL(route.request().url()).pathname==='/rest/v1/profiles')return respond(route,null);
      unexpected.push(route.request().method()+' '+new URL(route.request().url()).pathname);
      return respond(route,{message:'Unexpected fixture request'},500);
    });
    await normalPage.goto(APP_URL+'/reset-password');
    await normalPage.getByRole('button',{name:'Отправить письмо',exact:true}).waitFor();
    assert.equal(await normalPage.getByLabel('Новый пароль',{exact:true}).count(),0);
    assert.deepEqual(unexpected,[]);
    await normalContext.close();
    console.log('PASS auth: signup without session, reload, bad/good OTP, unconfirmed sign-in, resend cooldown, expired and valid password recovery with reload');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
