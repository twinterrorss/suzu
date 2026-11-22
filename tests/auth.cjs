const {test}=require('node:test');
const assert=require('node:assert/strict');
require('./load.cjs');
const flow=require('../src/lib/authFlow.ts');
const memory=()=>{const values=new Map();return {getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key),values};};

test('pending verification is an expiring tab hint and tolerates blocked storage',()=>{
  const storage=memory(),now=100000;
  flow.rememberPendingVerification(storage,' reader@example.test ',now);
  const saved=flow.readPendingVerification(storage,now);
  assert.equal(saved.email,'reader@example.test');
  assert.equal(saved.resendAt,now+60000);
  assert.deepEqual(Object.keys(saved).sort(),['email','expiresAt','resendAt']);
  assert.equal(flow.readPendingVerification(storage,now+30*60000),null);
  assert.equal(storage.values.size,0);
  storage.setItem('accounting-app.pending-verification','not json');
  assert.equal(flow.readPendingVerification(storage,now),null);
  const blocked={getItem(){throw new Error('blocked');},setItem(){throw new Error('blocked');},removeItem(){throw new Error('blocked');}};
  assert.doesNotThrow(()=>flow.rememberPendingVerification(blocked,'reader@example.test',now));
  assert.equal(flow.readPendingVerification(blocked,now),null);
  assert.doesNotThrow(()=>flow.clearPendingVerification(blocked));
  assert.equal(flow.readPendingVerification(null),null);
});

test('auth validation shares password rules and keeps provider secrets out of messages',()=>{
  assert.ok(flow.passwordIssue('1234567','1234567'));
  assert.ok(flow.passwordIssue('12345678','mismatch'));
  assert.equal(flow.passwordIssue('strong-test-password','strong-test-password'),null);
  for(const code of ['123456','0123456789'])assert.equal(flow.validVerificationCode(code),true);
  for(const code of ['','12345','12345678901','abcdef','123 456'])assert.equal(flow.validVerificationCode(code),false);
  assert.equal(flow.validEmail('reader@example.test'),true);
  assert.equal(flow.validEmail('reader'),false);
  assert.equal(flow.hasAuthCallbackError('https://example.test/reset-password#error_code=otp_expired'),true);
  assert.equal(flow.hasAuthCallbackError('https://example.test/verify-email?error=access_denied'),true);
  assert.equal(flow.hasAuthCallbackError('https://example.test/reset-password'),false);
  for(const operation of ['verification','resend','signup','recovery']){
    const message=flow.authErrorText({message:'private token XYZ, user email',code:'unknown'},operation);
    assert.equal(message.includes('XYZ'),false);
    assert.equal(message.includes('user email'),false);
  }
  assert.match(flow.authErrorText({status:429},'resend'),/Слишком много/);
});

test('recovery form follows the current unexpired session AMR, not a standalone local flag',()=>{
  const now=1700000000000,user={id:'recovery-user'};
  const session=claims=>({user,access_token:'header.'+Buffer.from(JSON.stringify(claims)).toString('base64url')+'.signature'});
  const claims={sub:user.id,exp:now/1000+3600,amr:[{method:'recovery',timestamp:now/1000}]};
  assert.equal(flow.isPasswordRecoverySession(session(claims),now),true);
  assert.equal(flow.isPasswordRecoverySession(session({...claims,amr:[{method:'password'}]}),now),false);
  assert.equal(flow.isPasswordRecoverySession(session({...claims,sub:'another-user'}),now),false);
  assert.equal(flow.isPasswordRecoverySession(session({...claims,exp:now/1000}),now),false);
  assert.equal(flow.isPasswordRecoverySession(session({...claims,amr:[null,{},'recovery']}),now),false);
  assert.equal(flow.isPasswordRecoverySession({...session(claims),access_token:'malformed'},now),false);
  assert.equal(flow.isPasswordRecoverySession(null,now),false);
});

test('render failure shows a recovery screen without rendering exception details',()=>{
  const React=require('react'),{create,act}=require('react-test-renderer');
  const Boundary=require('../src/components/AppErrorBoundary.tsx').default;
  const warnings=[],originalWarn=console.warn,originalError=console.error;
  console.warn=value=>warnings.push(value);console.error=()=>{};
  let renderer;
  try{
    const Crash=()=>{throw new Error('private-account-secret');};
    act(()=>{renderer=create(React.createElement(Boundary,null,React.createElement(Crash)));});
    const output=JSON.stringify(renderer.toJSON());
    assert.match(output,/Перезагрузить страницу/);
    assert.equal(output.includes('private-account-secret'),false);
    assert.deepEqual(warnings,['APP_RENDER_ERROR']);
  }finally{if(renderer)act(()=>renderer.unmount());console.warn=originalWarn;console.error=originalError;}
});
