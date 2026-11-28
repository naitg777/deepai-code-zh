'use strict';
/** 停止注入器：按 logs/injector.pid 精确终止进程 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const PID_FILE = path.join(ROOT, 'logs', 'injector.pid');

function isAlive(pid) {
  try { process.kill(pid, 0); return true; } catch { return false; }
}

if (!fs.existsSync(PID_FILE)) {
  console.log('未发现正在运行的汉化注入器。');
  process.exit(0);
}

const pid = parseInt(fs.readFileSync(PID_FILE, 'utf8').trim(), 10);
if (!pid || Number.isNaN(pid)) {
  console.log('PID 文件内容无效，已清理。');
  try { fs.unlinkSync(PID_FILE); } catch {}
  process.exit(0);
}

if (!isAlive(pid)) {
  console.log('注入器已不在运行，已清理残留的 PID 文件。');
  try { fs.unlinkSync(PID_FILE); } catch {}
  process.exit(0);
}

try {
  execFileSync('taskkill', ['/PID', String(pid), '/F'], { stdio: 'ignore' });
  console.log(`已停止汉化注入器（PID ${pid}）。应用保持运行，重新启动应用后即恢复英文界面。`);
} catch (e) {
  console.log('停止失败：' + e.message);
}

try { fs.unlinkSync(PID_FILE); } catch {}
