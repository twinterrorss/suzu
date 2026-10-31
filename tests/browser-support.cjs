const fs = require('node:fs');
const path = require('node:path');
const APP_URL = process.env.APP_URL || 'http://127.0.0.1:8080';
const envFile = path.join(__dirname, '../.env');
const fileEnv = fs.existsSync(envFile) ? fs.readFileSync(envFile, 'utf8') : '';
const projectUrl = (process.env.VITE_SUPABASE_URL || fileEnv.match(/^VITE_SUPABASE_URL\s*=\s*["']?([^\s"']+)/m)?.[1] || 'http://127.0.0.1:54321').replace(/\/$/, '');
const browserOptions = {
  headless: true,
  ...(process.env.BROWSER_PATH ? { executablePath: process.env.BROWSER_PATH }
    : process.platform === 'win32' ? { executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' } : {}),
};

// No test is allowed to escape to a real API or external service, including a custom API domain.
async function installMockNetwork(context, handler) {
  const blocked = [];
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (route.request().url().startsWith(projectUrl + '/')) return handler(route);
    if (url.origin === new URL(APP_URL).origin) return route.continue();
    blocked.push(url.origin + url.pathname);
    return route.abort('blockedbyclient');
  });
  return blocked;
}

async function seedSession(context, overrides = {}) {
  const user = { id: '00000000-0000-4000-8000-000000000001', email: 'fixture@example.test', aud: 'authenticated', role: 'authenticated', email_confirmed_at: new Date().toISOString(), app_metadata: { provider: 'email' }, user_metadata: {}, created_at: new Date().toISOString(), ...overrides };
  const encode = data => Buffer.from(JSON.stringify(data)).toString('base64url');
  const session = { access_token: encode({ alg: 'HS256', typ: 'JWT' }) + '.' + encode({ sub: user.id, aud: 'authenticated', role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600 }) + '.test', refresh_token: 'test-refresh', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, user };
  await context.addInitScript(({ key, session }) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(session));
  }, { key: 'sb-' + new URL(projectUrl).hostname.split('.')[0] + '-auth-token', session });
  return { user, session };
}

module.exports = { APP_URL, projectUrl, browserOptions, installMockNetwork, seedSession };
