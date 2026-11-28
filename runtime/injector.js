'use strict';
/**
 * 汉化注入守护进程（外挂模式，不修改应用安装包）
 *   1) 以调试端口启动目标应用（可选）
 *   2) 通过 CDP 向每个页面注入翻译引擎
 *   3) 监听词库变化并热更新
 *   4) 周期性回收「未命中」文案，供词库扩充
 */
const fs = require('fs');
const path = require('path');
const http = require('http');
const { spawn, execSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const CFG_PATH = path.join(ROOT, 'config.json');
if (!fs.existsSync(CFG_PATH)) {
  console.error('[错误] 缺少 config.json。请先运行：npm run setup');
  process.exit(1);
}
const CFG = JSON.parse(fs.readFileSync(CFG_PATH, 'utf8'));
if (!CFG.appExe) {
  console.error('[错误] config.json 中 appExe 为空。请运行：npm run setup -- --app "<应用路径>"');
  process.exit(1);
}
const PORT = Number(process.env.ZH_PORT || CFG.debugPort || 9222);
const LOG_DIR = path.join(ROOT, 'logs');
const DICT_DIR = process.env.ZH_DICT || path.join(ROOT, 'dict');
const MISS_FILE = path.join(DICT_DIR, 'missing.json');

fs.mkdirSync(LOG_DIR, { recursive: true });

function log(...args) {
  const line = `[${new Date().toISOString().slice(11, 19)}] ${args.join(' ')}`;
  console.log(line);
  try { fs.appendFileSync(path.join(LOG_DIR, 'injector.log'), line + '\n'); } catch {}
}

function loadDict() {
  const ui = JSON.parse(fs.readFileSync(path.join(DICT_DIR, 'ui.json'), 'utf8'));
  const patPath = path.join(DICT_DIR, 'patterns.json');
  const pat = fs.existsSync(patPath) ? JSON.parse(fs.readFileSync(patPath, 'utf8')) : [];
  return { ui, pat };
}

function buildSource() {
  const translator = fs.readFileSync(path.join(__dirname, 'translator.js'), 'utf8');
  const { ui, pat } = loadDict();
  return (
    translator +
    `\n;try{window.__ZH_BOOT__(${JSON.stringify(Object.entries(ui))}, ${JSON.stringify(pat)});}catch(e){console.error('[zh] boot failed',e);}`
  );
}

function httpGet(p) {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port: PORT, path: p, timeout: 1500 }, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => { try { resolve(JSON.parse(data)); } catch (e) { reject(e); } });
    });
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('timeout')));
  });
}

class Session {
  constructor(target) {
    this.target = target;
    this.id = 0;
    this.pending = new Map();
    this.ws = null;
    this.closed = false;
  }

  connect() {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.target.webSocketDebuggerUrl);
      this.ws = ws;
      const timer = setTimeout(() => reject(new Error('ws connect timeout')), 5000);
      ws.addEventListener('open', () => { clearTimeout(timer); resolve(); });
      ws.addEventListener('error', () => { clearTimeout(timer); reject(new Error('ws error')); });
      ws.addEventListener('close', () => { this.closed = true; });
      ws.addEventListener('message', (ev) => {
        let msg;
        try { msg = JSON.parse(ev.data); } catch { return; }
        if (msg.id && this.pending.has(msg.id)) {
          const { resolve: r, reject: j } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.error) j(new Error(JSON.stringify(msg.error)));
          else r(msg.result);
        }
      });
    });
  }

  send(method, params) {
    if (!this.ws || this.closed) return Promise.reject(new Error('session closed'));
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      try { this.ws.send(JSON.stringify({ id, method, params: params || {} })); }
      catch (e) { this.pending.delete(id); reject(e); }
      setTimeout(() => {
        if (this.pending.has(id)) { this.pending.delete(id); reject(new Error('cdp timeout: ' + method)); }
      }, 8000);
    });
  }

  async evaluate(expression, returnByValue) {
    const res = await this.send('Runtime.evaluate', {
      expression, returnByValue: !!returnByValue, awaitPromise: false, allowUnsafeEvalBlockedByCSP: true
    });
    return res && res.result ? res.result.value : undefined;
  }

  async inject(source) {
    await this.send('Page.enable');
    await this.send('Page.addScriptToEvaluateOnNewDocument', { source });
    await this.evaluate(source);
  }

  close() { try { this.ws && this.ws.close(); } catch {} this.closed = true; }
}

const sessions = new Map();
let source = buildSource();

async function tick() {
  let targets;
  try { targets = await httpGet('/json/list'); } catch { return; }
  const pages = (targets || []).filter(
    (t) => t.type === 'page' && t.webSocketDebuggerUrl && !String(t.url).startsWith('devtools://')
  );

  for (const t of pages) {
    if (sessions.has(t.id)) continue;
    const s = new Session(t);
    try {
      await s.connect();
      await s.inject(source);
      sessions.set(t.id, s);
      log(`已注入: ${t.title || '(无标题)'}  ${String(t.url).slice(0, 60)}`);
    } catch (e) {
      s.close();
      log(`注入失败 ${t.id}: ${e.message}`);
    }
  }

  for (const [id, s] of sessions) {
    if (s.closed) { sessions.delete(id); log(`会话断开: ${id}`); }
  }
}

let reloadTimer = null;
function watchDict() {
  for (const f of ['ui.json', 'patterns.json']) {
    const p = path.join(DICT_DIR, f);
    if (!fs.existsSync(p)) continue;
    fs.watch(p, { persistent: false }, () => {
      clearTimeout(reloadTimer);
      reloadTimer = setTimeout(async () => {
        try {
          source = buildSource();
          for (const s of sessions.values()) await s.evaluate(source);
          log(`词库已重载并推送 (${sessions.size} 个页面)`);
        } catch (e) { log('词库重载失败: ' + e.message); }
      }, 400);
    });
  }
}

function mergeMisses(items) {
  let cur = {};
  if (fs.existsSync(MISS_FILE)) {
    try { cur = JSON.parse(fs.readFileSync(MISS_FILE, 'utf8')); } catch { cur = {}; }
  }
  const known = loadDict().ui;
  let added = 0;
  for (const it of items) {
    if (known[it.text]) continue;
    if (!cur[it.text]) { cur[it.text] = 0; added++; }
    cur[it.text] += it.count;
  }
  if (added) fs.writeFileSync(MISS_FILE, JSON.stringify(cur, null, 1));
  return added;
}

async function harvest() {
  if (!sessions.size) return;
  let total = 0;
  for (const s of sessions.values()) {
    try {
      const items = await s.evaluate('window.__ZH_I18N__ ? window.__ZH_I18N__.dumpMisses() : []', true);
      if (Array.isArray(items) && items.length) total += mergeMisses(items);
      await s.evaluate('window.__ZH_I18N__ && window.__ZH_I18N__.clearMisses()');
    } catch {}
  }
  if (total) log(`回收未翻译文案 ${total} 条 → dict/missing.json`);
}

function isRunning() {
  try {
    const name = path.basename(CFG.appExe);
    const out = execSync(`tasklist /FI "IMAGENAME eq ${name}"`, { encoding: 'utf8' });
    return out.includes(name);
  } catch { return false; }
}

function launch() {
  if (!fs.existsSync(CFG.appExe)) { log('找不到目标程序: ' + CFG.appExe); process.exit(1); }
  if (isRunning()) {
    log('目标应用已在运行。请先完全退出该应用，再用本启动器启动，否则调试端口不会生效。');
    process.exit(2);
  }
  // 关键：清除可能继承的 Electron/Node 注入变量，否则应用会被当作 Node 运行
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.NODE_OPTIONS;
  delete env.ELECTRON_NO_ATTACH_CONSOLE;

  const child = spawn(CFG.appExe, [`--remote-debugging-port=${PORT}`, '--remote-allow-origins=*'], {
    detached: true, stdio: 'ignore', env
  });
  child.unref();
  log('已启动目标应用，调试端口 ' + PORT);
}

(async function main() {
  if (process.argv.includes('--launch')) launch();

  try { fs.writeFileSync(path.join(LOG_DIR, 'injector.pid'), String(process.pid)); } catch {}

  log(`注入器启动，端口 ${PORT}，词库 ${Object.keys(loadDict().ui).length} 条`);
  watchDict();

  for (let i = 0; i < 60; i++) {
    try { await httpGet('/json/version'); log('调试端口已就绪'); break; } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }

  setInterval(() => { tick().catch(() => {}); }, 1500);
  setInterval(() => { harvest().catch(() => {}); }, 30000);
  tick().catch(() => {});
})();

function cleanup() {
  for (const s of sessions.values()) s.close();
  try { fs.unlinkSync(path.join(LOG_DIR, 'injector.pid')); } catch {}
}
process.on('SIGINT', () => { cleanup(); process.exit(0); });
process.on('exit', cleanup);
