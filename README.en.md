# deepai-code-zh

An **external UI localization layer** for Electron desktop apps. No installer modification, no repacking, no files written into the app directory — it keeps working after app updates.

Ships with a Simplified Chinese dictionary for **DeepAI Code** as a preset. The architecture works with any Electron app.

[中文](README.md) · [Notice](NOTICE.md) · [License](LICENSE)

---

## Why not patch `app.asar`

The common approach — unpack `app.asar`, replace strings, repack — has three problems:

| Problem | Consequence |
|---|---|
| Modifies the install directory | Every app update resets that directory; the patch disappears |
| Breaks package integrity | May trip integrity checks, or break features when strings are reused as identifiers |
| Not reversible | Recovery usually means reinstalling the app |

This project uses the **Chrome DevTools Protocol** instead: launch the app with a debug port, inject a translation engine into the renderer. App files stay untouched; deleting this folder uninstalls everything.

The trade-off: you must launch via the provided launcher, not the original shortcut.

---

## Quick start

### Requirements

- Windows 10/11
- [Node.js](https://nodejs.org) 18+ (needs the global `WebSocket`)

### Install

```bash
git clone https://github.com/<your-name>/deepai-code-zh.git
cd deepai-code-zh
npm run setup
```

`setup` auto-detects the installed target app and writes `config.json`. If detection fails:

```bash
npm run setup -- --app "C:\path\to\YourApp.exe"
```

### Run

1. **Fully quit** the target app (including the tray icon) — it holds a single-instance lock, so injection only works on a fresh launch.
2. Double-click `start-zh.bat`, or run `npm start`.
3. The UI renders in Chinese. The injector runs minimized in the background.

Stop with `stop-zh.bat`, or by closing the `Electron ZH Injector` console window.

---

## How it works

```
start-zh.bat
 └─ node runtime/injector.js --launch
      ├─ launches the app with --remote-debugging-port
      ├─ polls /json/list for page targets
      ├─ injects runtime/translator.js
      │    ├─ Page.addScriptToEvaluateOnNewDocument  ← applies to new documents
      │    └─ Runtime.evaluate                       ← applies immediately
      ├─ watches dict/*.json and hot-pushes changes
      └─ harvests untranslated strings every 30s → dict/missing.json
```

The engine uses a `MutationObserver`, so translations survive React re-renders. The key design decision is **exact matching only** — a string is replaced only when it fully matches a dictionary entry. Chat content, code blocks and user input are never touched.

### Never translated

`pre`, `code`, `kbd`, `samp`, `[contenteditable]`, `.monaco-editor`, `.cm-editor`, `.prose`, `[class*="markdown"]`, `[class*="diff"]`, `[class*="terminal"]`, `[class*="xterm"]`, and anything marked `data-zh-skip`.

Add `data-zh-skip` to an element to exclude it at runtime.

---

## Dictionary

| File | Purpose |
|---|---|
| `dict/ui.json` | Exact-match entries, `"English": "中文"` |
| `dict/patterns.json` | Regex rules for strings with variables |
| `dict/missing.json` | Auto-collected untranslated strings (gitignored) |

### Extending

Untranslated UI strings are collected into `dict/missing.json`, sorted by frequency:

```json
{ "Some untranslated label": 12 }
```

Translate them into `ui.json`. Changes are hot-reloaded — no restart required.

### Pattern rules

```json
{ "re": "^Remove (.+)$", "to": "移除 {0}" }
{ "re": "^Close (.+)$", "to": "关闭 {0}", "cjk": true }
```

`{0}`, `{1}` map to capture groups. `cjk: true` allows the rule to match strings containing CJK characters (e.g. `Close 中文标题`); it is off by default to avoid touching content.

### Building a dictionary for another app

```bash
node tools/extract-strings.js "<install>\resources\server.asar" tools/strings.json
```

Extracts candidate UI strings from the renderer bundle by JSX property position (`children:`, `title:`, `placeholder:`, …), ranked by frequency.

> Extracted output belongs to the third-party app — it is gitignored and should not be committed.

---

## Limitations

1. **Launcher required.** Inherent to the no-patch approach.
2. **Native menus not covered.** Title bars and OS context menus are drawn outside the renderer.
3. **Limited support for interpolated strings.** Templates with nested expressions cannot be reduced to rules; add exact entries for the rendered result instead.
4. **Verified on Windows only.** The core is platform-agnostic; the launchers are `.bat`.

---

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| Still English after launch | App was still running; the debug port did not take effect. Quit it fully and retry. |
| Launcher closes instantly | Ensure Node.js 18+ is installed; check `logs/injector.log`. |
| `bad option: --remote-debugging-port` | Environment contains `ELECTRON_RUN_AS_NODE=1`. The injector strips it automatically; remove it manually if launching by hand. |
| Some strings untranslated | Not in the dictionary — see `dict/missing.json`. |
| Layout breaks after injection | Add the offending selector to `SKIP_SEL` in `runtime/translator.js`. |

---

## Contributing

Contributions of translations, new app presets, and engine improvements are welcome. Please read [NOTICE.md](NOTICE.md) first and make sure:

- entries are short UI phrase translations, containing no source code or documentation;
- you do not commit bulk-extracted data from third-party apps;
- `npm test` passes.

---

## License

Source code is released under the [MIT License](LICENSE). The license covers this project's code only — not any third-party software, trademarks, or UI strings.
