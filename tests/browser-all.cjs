const { spawn } = require('node:child_process');
const path = require('node:path');
const APP_URL = process.env.APP_URL || 'http://127.0.0.1:8081';
const url = new URL(APP_URL);
const root = path.join(__dirname, '..');
const existing = process.argv.includes('--existing');
let server;

function run(file) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(__dirname, file)], { cwd: root, env: { ...process.env, APP_URL }, stdio: 'inherit', windowsHide: true });
    child.on('error', reject);
    child.on('exit', code => code === 0 ? resolve() : reject(new Error(file + ' failed: ' + code)));
  });
}

(async () => {
  if (!existing) {
    if (!['127.0.0.1', 'localhost'].includes(url.hostname) || url.protocol !== 'http:') throw new Error('Preview tests must use a localhost HTTP address');
    const net = require('node:net');
    await new Promise((resolve, reject) => {
      const probe = net.createServer();
      probe.once('error', () => reject(new Error('Preview port is occupied; use another APP_URL or --existing explicitly')));
      probe.listen(Number(url.port || 80), url.hostname, () => probe.close(resolve));
    });
    server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', url.hostname, '--port', url.port || '80', '--strictPort'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let failure;
    server.on('error', error => { failure = error; });
    server.stdout.on('data', () => {});
    server.stderr.on('data', chunk => process.stderr.write(chunk));
    const deadline = Date.now() + 20000;
    while (true) {
      if (failure) throw failure;
      if (server.exitCode !== null) throw new Error('Preview exited before becoming ready');
      try { if ((await fetch(APP_URL, { signal: AbortSignal.timeout(1000) })).ok) break; } catch {}
      if (Date.now() > deadline) throw new Error('Preview did not start');
      await new Promise(resolve => setTimeout(resolve, 200));
    }
  }
  for (const file of ['browser.cjs', 'browser-forms.cjs', 'browser-company.cjs', 'browser-regime-tax.cjs', 'browser-auth.cjs', 'browser-business.cjs', 'browser-inventory.cjs', 'browser-transactions-export.cjs', 'browser-help.cjs', 'browser-seo.cjs', 'browser-import.cjs', 'browser-import-dump.cjs', 'browser-analytics.cjs', 'browser-privacy.cjs', 'browser-messages.cjs']) await run(file);
})().catch(error => { console.error(error.message); process.exitCode = 1; }).finally(() => { server?.kill(); });
