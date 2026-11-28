'use strict';
/**
 * 从前端产物中抽取候选界面文案（按 JSX 属性位过滤，信噪比高）
 * 用法: node extract-strings.js <server.asar> <out.json>
 */
const fs = require('fs');
const path = require('path');
const asar = require('./asar');

const ASAR = process.argv[2];
const OUT = process.argv[3] || 'strings.json';
const CLIENT_DIR = 'apps/server/dist/client/assets';

const STOP = new Set([
  'div', 'span', 'button', 'a', 'p', 'ul', 'li', 'svg', 'path', 'input', 'label',
  'true', 'false', 'null', 'undefined', 'function', 'object', 'string', 'number',
  'GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'HEAD', 'OPTIONS'
]);

const CODE_MARKS = [
  '=>', 'function', 'return ', 'const ', 'let ', 'var ', 'import ', 'export ',
  'undefined', 'NaN', 'Symbol(', 'Object.', 'Array.', 'JSON.', 'console.',
  'rgba(', 'var(--', 'className', 'http://', 'https://', 'data:', 'blob:', 'file://',
  '.js', '.css', '.json', '.ts', '.tsx', 'px-', 'text-', 'bg-', 'w-', 'h-'
];

const UI_SLOTS = /(?:children|title|label|description|detail|placeholder|"aria-label"|aria-label|alt|message|heading|subtitle|tooltip|summary|emptyText|helperText|caption|confirmText|cancelText|buttonText|errorText)\s*:\s*$/;

const HARD_NOISE = [
  /^M[\d.\-]/, /oklch\(/, /rgba?\(/, /hsla?\(/, /^#[0-9a-f]{3,8}$/i,
  /^\$\{/, /^\d+(\.\d+)?(px|rem|em|%)?$/, /^[a-z][a-zA-Z0-9]*$/, /^--/, /^var\(/
];

function looksLikeUi(s) {
  if (!s) return false;
  if (s.length < 2 || s.length > 400) return false;
  if (/[\n\r\t]/.test(s)) return false;
  if (!/[A-Za-z]/.test(s)) return false;
  const t = s.trim();
  if (!t || STOP.has(t)) return false;
  if (/^[a-z0-9][a-z0-9\-_.:/]*$/.test(t)) return false;
  if (/^[A-Z0-9_]+$/.test(t)) return false;
  for (const m of CODE_MARKS) if (t.includes(m)) return false;
  if (/^[./#@]/.test(t)) return false;
  if (/^[a-z]+(-[a-z]+)+$/.test(t)) return false;
  const hasSpace = /\s/.test(t);
  const startsUpper = /^[A-Z]/.test(t);
  const endsPunct = /[?!.:…]$/.test(t);
  if (!hasSpace && !startsUpper && !endsPunct) return false;
  if (!hasSpace && /^[a-z]+[A-Z]/.test(t)) return false;
  return true;
}

function scanChunk(src) {
  const hits = new Map();
  const re = /([`'"])((?:\\.|(?!\1)[^\\])*)\1/g;
  let m;
  while ((m = re.exec(src)) !== null) {
    const raw = m[2];
    if (!raw) continue;
    const ctxStart = Math.max(0, m.index - 48);
    const ctx = src.slice(ctxStart, m.index);
    if (!UI_SLOTS.test(ctx)) continue;

    const hasExpr = raw.includes('${');
    const text = raw.replace(/\\n/g, '\n').replace(/\\'/g, "'").replace(/\\"/g, '"');
    if (HARD_NOISE.some((r) => r.test(text))) continue;
    if (!looksLikeUi(text) && !/^[A-Z][a-zA-Z]{2,}$/.test(text)) continue;

    if (!hits.has(text)) hits.set(text, { text, count: 0, ctx: ctx.slice(-28).replace(/\s+/g, ''), expr: hasExpr });
    hits.get(text).count++;
  }
  return hits;
}

function main() {
  const db = asar.open(ASAR);
  const files = db.list(CLIENT_DIR, (n) => n.endsWith('.js'));
  console.log('扫描分片:', files.length);

  const all = new Map();
  let scanned = 0;
  for (const f of files) {
    const buf = db.read(f.path);
    if (!buf) continue;
    scanned++;
    for (const [k, v] of scanChunk(buf.toString('utf8'))) {
      const cur = all.get(k);
      if (cur) { cur.count += v.count; if (!cur.ctx) cur.ctx = v.ctx; }
      else all.set(k, { ...v, file: f.name });
    }
    if (scanned % 500 === 0) process.stdout.write(`  ${scanned}/${files.length}\n`);
  }
  db.close();

  const arr = [...all.values()].sort((a, b) => b.count - a.count);
  fs.writeFileSync(OUT, JSON.stringify(arr, null, 1));
  const stat = arr.filter((x) => !x.expr);
  fs.writeFileSync(path.join(path.dirname(OUT), 'static.txt'), stat.map((x) => x.text).join('\n'));
  console.log('候选文案:', arr.length, '| 静态:', stat.length, '| 动态:', arr.length - stat.length);
}

main();
