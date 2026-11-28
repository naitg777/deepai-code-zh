'use strict';
/** 用无头 Chrome 验证引擎 + 真实词库 */
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const http = require('http');

const PORT = 9335;
const ROOT = path.resolve(__dirname, '..');
const PROFILE = path.join(require('os').tmpdir(), 'zh-t-' + Date.now());
const dict = JSON.parse(fs.readFileSync(path.join(ROOT, 'dict', 'ui.json'), 'utf8'));

function findBrowser() {
  const cands = [
    process.env.PROGRAMFILES && path.join(process.env.PROGRAMFILES, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    process.env['PROGRAMFILES(X86)'] && path.join(process.env['PROGRAMFILES(X86)'], 'Google', 'Chrome', 'Application', 'chrome.exe'),
    process.env['PROGRAMFILES(X86)'] && path.join(process.env['PROGRAMFILES(X86)'], 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    process.env.PROGRAMFILES && path.join(process.env.PROGRAMFILES, 'Microsoft', 'Edge', 'Application', 'msedge.exe')
  ].filter(Boolean);
  for (const c of cands) if (fs.existsSync(c)) return c;
  throw new Error('未找到 Chrome 或 Edge，无法运行单元测试');
}
const CHROME = findBrowser();

const SAMPLES = ['Cancel', 'Appearance', 'Notifications', 'Workspace', 'New tab',
  'Changes', 'Terminal', 'Plan', 'Refresh', 'Delete', 'Approve', 'Search files', 'Add to chat', 'Merge'];

const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Settings</title></head><body>
<header>${SAMPLES.map((s, i) => `<button id="b${i}">${s}</button>`).join('')}
<button id="dyn">Remove report.pdf</button>
<input id="ph" placeholder="Search or enter URL"></header>
<pre><code id="code">Settings Cancel</code></pre>
<p id="prose">Settings is a word inside prose that must not be touched.</p></body></html>`;

const pagePath = path.join(__dirname, 'page.html');
fs.writeFileSync(pagePath, html);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const get = (p) => new Promise((res, rej) => {
  http.get({ host: '127.0.0.1', port: PORT, path: p }, (r) => {
    let d = ''; r.on('data', (c) => (d += c)); r.on('end', () => { try { res(JSON.parse(d)); } catch (e) { rej(e); } });
  }).on('error', rej);
});

(async () => {
  const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, '--remote-allow-origins=*',
    '--disable-gpu', '--no-first-run', `--user-data-dir=${PROFILE}`, 'file:///' + pagePath.replace(/\\/g, '/')], { stdio: 'ignore' });

  for (let i = 0; i < 40; i++) { try { await get('/json/version'); break; } catch { await sleep(300); } }

  const inj = spawn(process.execPath, [path.join(ROOT, 'runtime', 'injector.js')], {
    env: { ...process.env, ZH_PORT: String(PORT) }, stdio: 'ignore'
  });
  await sleep(4500);

  const targets = await get('/json/list');
  const page = targets.find((t) => t.type === 'page');
  const result = await new Promise((resolve, reject) => {
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    ws.addEventListener('open', () => ws.send(JSON.stringify({
      id: 1, method: 'Runtime.evaluate', params: {
        returnByValue: true,
        expression: `JSON.stringify({
          b: ${JSON.stringify(SAMPLES)}.map((_, i) => document.getElementById('b'+i).textContent),
          dyn: document.getElementById('dyn').textContent,
          ph: document.getElementById('ph').placeholder,
          code: document.getElementById('code').textContent,
          prose: document.getElementById('prose').textContent.slice(0,30),
          title: document.title
        })`
      }
    })));
    ws.addEventListener('message', (ev) => { const m = JSON.parse(ev.data); if (m.id === 1) resolve(JSON.parse(m.result.result.value)); });
    setTimeout(() => reject(new Error('timeout')), 8000);
  });

  chrome.kill(); inj.kill();

  let pass = 0, total = 0;
  console.log('=== 断言 ===');
  SAMPLES.forEach((s, i) => {
    total++;
    const ok = result.b[i] === dict[s];
    if (ok) pass++;
    if (!ok) console.log(`FAIL  ${s} → ${result.b[i]} (期望 ${dict[s]})`);
  });
  total += 4;
  if (result.dyn === '移除 report.pdf') pass++; else console.log('FAIL  模板 Remove X →', result.dyn);
  if (result.ph === dict['Search or enter URL']) pass++; else console.log('FAIL  placeholder →', result.ph);
  if (result.code === 'Settings Cancel') pass++; else console.log('FAIL  代码块被改动 →', result.code);
  if (result.prose.startsWith('Settings is')) pass++; else console.log('FAIL  正文被改动 →', result.prose);

  console.log(`通过 ${pass}/${total}`);
  console.log('正文保护:', result.prose.startsWith('Settings is') ? 'OK' : '异常');
  process.exit(pass === total ? 0 : 1);
})().catch((e) => { console.error(e.message); process.exit(1); });
