'use strict';
// 极简 asar 读取器：只读打开，不解包到磁盘。
const fs = require('fs');

function open(asarPath) {
  const fd = fs.openSync(asarPath, 'r');
  const head = Buffer.alloc(16);
  fs.readSync(fd, head, 0, 16, 0);
  const headerSize = head.readUInt32LE(12);
  const raw = Buffer.alloc(headerSize);
  fs.readSync(fd, raw, 0, headerSize, 16);
  const header = JSON.parse(raw.toString('utf8'));
  const baseOffset = 16 + headerSize;

  function resolve(p) {
    const parts = p.split('/').filter(Boolean);
    let node = header;
    for (const part of parts) {
      if (!node.files || !node.files[part]) return null;
      node = node.files[part];
    }
    return node;
  }

  function read(p) {
    const node = resolve(p);
    if (!node || node.files) return null;
    const buf = Buffer.alloc(node.size);
    fs.readSync(fd, buf, 0, node.size, baseOffset + parseInt(node.offset, 10));
    return buf;
  }

  function list(dir, filter) {
    const node = resolve(dir);
    const out = [];
    if (!node || !node.files) return out;
    for (const [name, child] of Object.entries(node.files)) {
      if (child.files) continue;
      if (filter && !filter(name)) continue;
      out.push({ name, size: child.size || 0, path: dir + '/' + name });
    }
    return out;
  }

  function close() { fs.closeSync(fd); }

  return { read, list, close, header };
}

module.exports = { open };
