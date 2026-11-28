# deepai-code-zh

为 Electron 桌面应用提供**外挂式界面汉化**的工具。不修改安装包、不重打包、不写入应用目录，应用更新后依然可用。

内置 **DeepAI Code** 简体中文词典作为预设，架构本身适用于任意 Electron 应用。

[English](README.en.md) · [免责声明](NOTICE.md) · [许可](LICENSE)

---

## 为什么用外挂而不是改包

Electron 应用常见的汉化做法是解包 `app.asar`、替换字符串、重新打包。这种做法有三个问题：

| 问题 | 后果 |
|---|---|
| 改动安装目录 | 应用每次更新都会重置安装目录，汉化随之消失 |
| 破坏包完整性 | 可能触发校验失败，或因字符串被代码复用而导致功能异常 |
| 不可逆 | 出问题需要重新安装整个应用 |

本项目改用 **Chrome DevTools Protocol**：以调试端口启动应用，向渲染层注入一个翻译引擎。应用文件保持原样，删除本目录即完全卸载。

代价是必须通过启动器启动，不能直接双击原图标。

---

## 快速开始

### 环境要求

- Windows 10/11
- [Node.js](https://nodejs.org) 18 或更高（需支持全局 `WebSocket`）

### 安装

```bash
git clone https://github.com/<your-name>/deepai-code-zh.git
cd deepai-code-zh
npm run setup
```

`setup` 会自动探测已安装的目标应用并生成 `config.json`。若探测失败，手动指定：

```bash
npm run setup -- --app "C:\完整路径\YourApp.exe"
```

### 使用

1. **完全退出**目标应用（含托盘图标）——应用有单实例锁，运行中无法注入。
2. 双击 `start-zh.bat`，或执行 `npm start`。
3. 界面即为中文。注入器在后台最小化窗口运行。

停止：双击 `stop-zh.bat`，或关闭标题为 `Electron ZH Injector` 的窗口。

---

## 工作原理

```
start-zh.bat
 └─ node runtime/injector.js --launch
      ├─ 带 --remote-debugging-port 启动目标应用
      ├─ 轮询 /json/list 发现页面目标
      ├─ 注入 runtime/translator.js
      │    ├─ Page.addScriptToEvaluateOnNewDocument  ← 新页面自动生效
      │    └─ Runtime.evaluate                       ← 当前页面立即生效
      ├─ 监听 dict/*.json 变化并热推送
      └─ 每 30 秒回收未命中文案 → dict/missing.json
```

翻译引擎基于 `MutationObserver`，React 重渲染后会自动补译。核心设计是**只做精确匹配**——只有完整命中词典的字符串才会被替换，因此对话正文、代码块、用户输入不会被误伤。

### 翻译保护范围

以下区域永不翻译（`runtime/translator.js` 的 `SKIP_SEL`）：

- `pre` / `code` / `kbd` / `samp` — 代码块
- `[contenteditable]` — 富文本编辑器
- `.monaco-editor` / `.cm-editor` — 代码编辑器
- `.prose` / `[class*="markdown"]` — 对话正文
- `[class*="diff"]` / `[class*="terminal"]` / `[class*="xterm"]` — 差异视图与终端
- `[data-zh-skip]` — 手动标记

需要临时排除某个元素，给它加上 `data-zh-skip` 属性。

---

## 词典

| 文件 | 作用 |
|---|---|
| `dict/ui.json` | 精确词库，`"English": "中文"` |
| `dict/patterns.json` | 动态模板规则 |
| `dict/missing.json` | 运行时收集的未翻译文案（自动生成，不入库） |

### 扩充词库

插件运行时会自动把界面上出现、但词库中没有的文案写入 `dict/missing.json`，按出现次数排序：

```json
{
  "Some untranslated label": 12,
  "Another one": 3
}
```

翻译后并入 `ui.json`，**保存即热更新，无需重启应用**。

### 模板规则

带变量的文案用正则规则处理，`{0}`、`{1}` 对应捕获组：

```json
{ "re": "^Remove (.+)$", "to": "移除 {0}" }
{ "re": "^Close (.+)$", "to": "关闭 {0}", "cjk": true }
```

`cjk: true` 表示允许匹配含中文的字符串（如 `Close 某中文标题`）。默认禁止，防止误伤内容。

### 为其他应用建立词库

```bash
node tools/extract-strings.js "<安装目录>\resources\server.asar" tools/strings.json
```

从渲染层产物中按 JSX 属性位（`children:` / `title:` / `placeholder:` 等）抽取候选文案，输出含频次的 `strings.json` 与纯列表 `static.txt`。按频次从高到低翻译即可。

> 抽取结果来自第三方应用，请勿直接提交到公开仓库（`.gitignore` 已排除）。

---

## 已知限制

1. **必须经启动器启动**。这是不改包方案的固有约束。
2. **原生菜单不覆盖**。窗口标题栏、系统右键菜单由操作系统绘制，不在渲染层。
3. **动态拼接文案覆盖有限**。含多个嵌套表达式的模板无法还原为规则，需按实际渲染结果补精确词条。
4. **仅验证于 Windows**。核心逻辑不依赖平台，但启动脚本为 `.bat`。

---

## 目录结构

```
deepai-code-zh/
├─ start-zh.bat          启动器
├─ stop-zh.bat           停止注入器
├─ config.example.json   配置模板
├─ scripts/
│  └─ setup.js           探测应用并生成 config.json
├─ runtime/
│  ├─ injector.js        CDP 注入守护进程
│  ├─ translator.js      渲染层翻译引擎
│  └─ stop.js            按 PID 停止
├─ dict/
│  ├─ ui.json            精确词库
│  └─ patterns.json      模板规则
├─ tools/
│  ├─ asar.js            asar 只读解析
│  └─ extract-strings.js 界面文案抽取
├─ tests/
│  ├─ unit.js            引擎 + 词库验证（无头浏览器）
│  └─ verify.js          真实应用验证
└─ logs/                 运行日志（不入库）
```

---

## 排错

| 现象 | 原因与处理 |
|---|---|
| 启动后仍是英文 | 应用未完全退出，单实例锁使调试端口未生效。全部退出后重试。 |
| 启动器闪退 | 确认已安装 Node.js 18+；查看 `logs/injector.log`。 |
| `bad option: --remote-debugging-port` | 环境含 `ELECTRON_RUN_AS_NODE=1`，注入器已自动清除；手动启动时需自行删除该变量。 |
| 部分文案不翻译 | 词库未覆盖，查看 `dict/missing.json` 补译。 |
| 注入后界面错乱 | 在 `runtime/translator.js` 的 `SKIP_SEL` 中补充需要排除的选择器。 |

---

## 参与贡献

欢迎提交词条补译、新增应用预设、或改进翻译引擎。提交前请先阅读 [NOTICE.md](NOTICE.md)，并确保：

- 词条为界面短语的译法，不包含任何源代码或文档片段；
- 不提交从第三方应用中批量抽取的原始数据；
- 运行 `npm test` 通过。

---

## 许可

代码以 [MIT](LICENSE) 许可发布。该许可仅覆盖本项目源代码，不涉及任何第三方软件、商标或从其界面提取的文案。
