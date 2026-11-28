'use strict';
/** 真实应用验证：需先关闭目标应用，脚本会临时以调试端口启动并在结束后关闭它 */
const { spawn, execSync } = require('child_process');
const http = require('http');
const path = require('path');
const os = require('os');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const CFG_PATH = path.join(ROOT, 'config.json');
if (!fs.existsSync(CFG_PATH)) {
  console.error('缺少 config.json，请先运行：npm run setup');
  process.exit(1);
}
const EXE = JSON.parse(fs.readFileSync(CFG_PATH, 'utf8')).appExe;
const PORT = 9224;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const get = (p) => new Promise((res, rej) => {
  const req = http.get({ host: '127.0.0.1', port: PORT, path: p, timeout: 2500 }, (r) => {
    let d = ''; r.on('data', (c) => (d += c)); r.on('end', () => { try { res(JSON.parse(d)); } catch (e) { rej(e); } });
  });
  req.on('error', rej);
  req.on('timeout', () => req.destroy(new Error('timeout')));
});

function evaluate(wsUrl, expression) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const t = setTimeout(() => reject(new Error('timeout')), 15000);
    ws.addEventListener('open', () => ws.send(JSON.stringify({
      id: 1, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true }
    })));
    ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id === 1) { clearTimeout(t); ws.close(); resolve(m.result && m.result.result ? m.result.result.value : undefined); }
    });
    ws.addEventListener('error', () => { clearTimeout(t); reject(new Error('ws error')); });
  });
}

const SCAN = `(() => {
  const SKIP = ['pre','code','kbd','samp','script','style','[contenteditable]','.monaco-editor','.cm-editor','.cm-content','.prose','.markdown-body','[class*="markdown"]','[data-testid*="message"]','[data-testid*="diff"]','[class*="diff"]','[class*="terminal"]','[class*="xterm"]'];
  const TAGS = {SCRIPT:1,STYLE:1,CODE:1,PRE:1,KBD:1,SAMP:1,TEXTAREA:1,CANVAS:1,SVG:1};
  function skipped(el){let n=el,d=0;while(n&&n.nodeType===1&&d<14){if(TAGS[n.tagName])return true;for(const s of SKIP){try{if(n.matches(s))return true}catch{}}n=n.parentNode;d++}return false}
  const cn=[],en=[];
  const w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);let n,g=0;
  while((n=w.nextNode())&&g++<20000){
    const t=(n.nodeValue||'').trim();
    if(t.length<2||t.length>300)continue;
    const p=n.parentElement;if(!p)continue;
    const r=p.getBoundingClientRect();if(r.width<1||r.height<1)continue;
    if(skipped(p))continue;
    if(/[\\u4e00-\\u9fff]/.test(t)) cn.push(t);
    else if(/[A-Za-z]/.test(t)) en.push(t);
  }
  return JSON.stringify({cn:[...new Set(cn)],en:[...new Set(en)],engine: window.__ZH_I18N__? window.__ZH_I18N__.stats(): 'not-injected'});
})()`;

(async () => {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.NODE_OPTIONS;
  delete env.ELECTRON_NO_ATTACH_CONSOLE;

  // 目标应用有全局单实例锁，必须确保它未在运行
  try {
    const name = path.basename(EXE);
    const out = execSync(`tasklist /FI "IMAGENAME eq ${name}"`, { encoding: 'utf8' });
    if (out.includes(name)) {
      console.error('目标应用正在运行，请先完全退出后再执行本验证。');
      process.exit(1);
    }
  } catch {}

  const child = spawn(EXE, [`--remote-debugging-port=${PORT}`, '--remote-allow-origins=*'], {
    stdio: 'ignore', detached: true, env
  });
  child.unref();
  console.log('已启动验证实例（独立配置目录）');

  let pages = null;
  for (let i = 0; i < 60; i++) {
    try {
      const list = await get('/json/list');
      const p = (list || []).filter((t) => t.type === 'page' && t.webSocketDebuggerUrl && !String(t.url).startsWith('data:') && !String(t.url).startsWith('devtools://'));
      if (p.length) { pages = p; break; }
    } catch {}
    await sleep(1000);
  }
  if (!pages) { console.error('未出现页面'); process.exit(1); }

  // 用本插件的注入器连接同一端口
  const inj = spawn(process.execPath, [path.join(__dirname, '..', 'runtime', 'injector.js')], {
    env: { ...process.env, ZH_PORT: String(PORT) }, stdio: 'ignore'
  });

  await sleep(12000);

  const r = JSON.parse(await evaluate(pages[0].webSocketDebuggerUrl, SCAN));
  console.log('\n=== 验证结果 ===');
  console.log('中文片段:', r.cn.length, '| 英文片段:', r.en.length);
  const ratio = r.cn.length / Math.max(1, r.cn.length + r.en.length);
  console.log('中文占比:', (ratio * 100).toFixed(1) + '%');
  console.log('中文样例:', JSON.stringify(r.cn.slice(0, 12)));
  console.log('英文残留:', JSON.stringify(r.en.slice(0, 15)));
  console.log('引擎:', JSON.stringify(r.engine));

  // 只结束本次启动的实例，不影响用户正在使用的窗口
  try { execSync(`taskkill /PID ${child.pid} /T /F`, { stdio: 'ignore' }); } catch {}
  inj.kill();
  process.exit(r.cn.length > 0 ? 0 : 2);
})().catch((e) => { console.error(e.message); process.exit(1); });
