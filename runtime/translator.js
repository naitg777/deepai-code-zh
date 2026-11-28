/**
 * 渲染层翻译引擎（注入到页面上下文执行）
 * 原则：只做「精确命中」替换，不做模糊匹配，
 * 以免误伤对话正文、代码块和用户输入。
 */
(function () {
  'use strict';
  if (window.__ZH_BOOT__) return;

  var SKIP_TAGS = {
    SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, CODE: 1, PRE: 1, KBD: 1, SAMP: 1,
    TEXTAREA: 1, IFRAME: 1, CANVAS: 1, SVG: 1, MATH: 1
  };

  var SKIP_SEL = [
    'pre', 'code', 'kbd', 'samp', 'script', 'style', 'noscript',
    '[contenteditable=""]', '[contenteditable="true"]', '[data-zh-skip]',
    '.monaco-editor', '.cm-editor', '.cm-content', '.cm-line',
    '.prose', '.markdown-body', '[class*="markdown"]', '[class*="ProseMirror"]',
    '[data-testid*="message"]', '[data-testid*="diff"]', '[class*="diff"]',
    '[class*="terminal"]', '[class*="xterm"]'
  ].join(',');

  var ATTRS = ['placeholder', 'title', 'aria-label', 'aria-description', 'alt', 'data-tooltip', 'label'];
  var ATTR_SEL = '[placeholder],[title],[aria-label],[aria-description],[alt],[data-tooltip],input[type="button"],input[type="submit"]';
  var UI_TAGS = { BUTTON: 1, A: 1, LABEL: 1, OPTION: 1, SUMMARY: 1, TH: 1, TD: 1, H1: 1, H2: 1, H3: 1, H4: 1, H5: 1, H6: 1, LEGEND: 1 };
  var UI_ROLES = { button: 1, menuitem: 1, tab: 1, option: 1, dialog: 1, tooltip: 1, link: 1, heading: 1, switch: 1, checkbox: 1 };
  var UI_CONTAINER = 'header,nav,aside,footer,[role="menu"],[role="dialog"],[role="toolbar"],[role="tablist"],[role="navigation"],[role="banner"]';

  var dict = new Map();
  var lowerDict = null;
  var patterns = [];
  var misses = new Map();
  var skipCache = new WeakMap();
  var pending = new Set();
  var pendingAttrs = [];
  var scheduled = false;
  var enabled = true;
  var stats = { text: 0, attr: 0 };

  function hasCJK(s) { return /[\u3400-\u9fff]/.test(s); }

  function isSkipped(el) {
    if (!el || el.nodeType !== 1) return false;
    var cached = skipCache.get(el);
    if (cached !== undefined) return cached;
    var node = el, depth = 0, result = false;
    while (node && node.nodeType === 1 && depth < 14) {
      if (SKIP_TAGS[node.tagName] || (node.matches && node.matches(SKIP_SEL))) { result = true; break; }
      node = node.parentNode; depth++;
    }
    skipCache.set(el, result);
    return result;
  }

  function isUiContext(el) {
    if (!el || el.nodeType !== 1) return false;
    if (UI_TAGS[el.tagName]) return true;
    var role = el.getAttribute && el.getAttribute('role');
    if (role && UI_ROLES[role]) return true;
    if (el.closest && el.closest(UI_CONTAINER)) return true;
    return false;
  }

  function recordMiss(text, el) {
    if (!text || hasCJK(text)) return;
    if (misses.size > 4000) return;
    if (!isUiContext(el)) return;
    misses.set(text, (misses.get(text) || 0) + 1);
  }

  function lookupExact(t) {
    var hit = dict.get(t);
    if (hit !== undefined) return hit;
    if (!lowerDict) {
      lowerDict = new Map();
      dict.forEach(function (v, k) {
        var lk = k.toLowerCase();
        if (!lowerDict.has(lk)) lowerDict.set(lk, v);
      });
    }
    var l = lowerDict.get(t.toLowerCase());
    return l === undefined ? null : l;
  }

  function runPatterns(t, onlyCJK) {
    for (var i = 0; i < patterns.length; i++) {
      var p = patterns[i];
      if (onlyCJK && !p.cjk) continue;
      if (!p.re.test(t)) continue;
      p.re.lastIndex = 0;
      var m = p.re.exec(t);
      if (!m) continue;
      var out = p.to;
      for (var g = 1; g < m.length; g++) {
        var grp = m[g] || '';
        var gt = grp.trim();
        var sub = gt ? dict.get(gt) : undefined;
        if (sub !== undefined) grp = grp.replace(gt, sub);
        out = out.split('{' + (g - 1) + '}').join(grp);
      }
      return out;
    }
    return null;
  }

  function lookup(text) {
    if (!text) return null;
    var t = text.trim();
    if (t.length < 2 || t.length > 400) return null;
    if (!/[A-Za-z]/.test(t)) return null;
    if (/^[\s\d.,:%$+\-*/()]+$/.test(t)) return null;

    if (hasCJK(t)) return runPatterns(t, true);

    var hit = lookupExact(t);
    if (hit !== null) return hit;
    return runPatterns(t, false);
  }

  function applyToString(s, el) {
    if (!s) return null;
    var t = s.trim();
    var hit = lookup(t);
    if (hit === null) { recordMiss(t, el); return null; }
    var idx = s.indexOf(t);
    if (idx < 0) return null;
    return s.slice(0, idx) + hit + s.slice(idx + t.length);
  }

  function doTextNode(node) {
    if (!node || node.nodeType !== 3) return;
    var parent = node.parentNode;
    if (!parent) return;
    if (isSkipped(parent)) return;
    var next = applyToString(node.nodeValue, parent);
    if (next !== null && next !== node.nodeValue) {
      node.nodeValue = next;
      stats.text++;
    }
  }

  function doAttr(el, name) {
    if (!el || el.nodeType !== 1) return;
    if (isSkipped(el)) return;
    var cur = el.getAttribute(name);
    if (!cur) return;
    var next = applyToString(cur, el);
    if (next !== null && next !== cur) {
      el.setAttribute(name, next);
      stats.attr++;
    }
  }

  function collectAttrs(root) {
    if (!root || root.nodeType !== 1) return;
    if (root.matches && root.matches(ATTR_SEL)) {
      for (var a = 0; a < ATTRS.length; a++) pendingAttrs.push([root, ATTRS[a]]);
      if (root.tagName === 'INPUT') pendingAttrs.push([root, 'value']);
    }
    if (root.querySelectorAll) {
      var els = root.querySelectorAll(ATTR_SEL);
      for (var i = 0; i < els.length && i < 1500; i++) {
        for (var b = 0; b < ATTRS.length; b++) pendingAttrs.push([els[i], ATTRS[b]]);
      }
    }
  }

  function walk(root) {
    if (!root) return;
    if (root.nodeType === 3) { pending.add(root); return; }
    if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;
    if (root.nodeType === 1 && isSkipped(root)) return;
    collectAttrs(root);

    var tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
      acceptNode: function (n) {
        if (n.nodeType === 1) {
          if (SKIP_TAGS[n.tagName]) return NodeFilter.FILTER_REJECT;
          if (n.matches && n.matches(SKIP_SEL)) return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_SKIP;
        }
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    var n, guard = 0;
    while ((n = tw.nextNode()) && guard++ < 3000) pending.add(n);
    if (pending.size || pendingAttrs.length) schedule();
  }

  function flush() {
    scheduled = false;
    if (!enabled) { pending.clear(); pendingAttrs.length = 0; return; }
    var count = 0;
    var done = [];
    var it = pending.values();
    for (var v = it.next(); !v.done && count < 400; v = it.next()) {
      doTextNode(v.value);
      done.push(v.value);
      count++;
    }
    for (var i = 0; i < done.length; i++) pending.delete(done[i]);
    var attrs = pendingAttrs;
    pendingAttrs = [];
    for (var k = 0; k < attrs.length; k++) doAttr(attrs[k][0], attrs[k][1]);
    if (pending.size) schedule();
  }

  function schedule() {
    if (scheduled) return;
    scheduled = true;
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(flush);
    else setTimeout(flush, 16);
  }

  function onMutations(muts) {
    if (!enabled) return;
    for (var i = 0; i < muts.length; i++) {
      var m = muts[i];
      if (m.type === 'characterData') {
        if (m.target.nodeType === 3) pending.add(m.target);
      } else if (m.type === 'childList') {
        for (var j = 0; j < m.addedNodes.length; j++) {
          var n = m.addedNodes[j];
          if (n.nodeType === 3) pending.add(n);
          else if (n.nodeType === 1) walk(n);
        }
      } else if (m.type === 'attributes') {
        pendingAttrs.push([m.target, m.attributeName]);
      }
    }
    schedule();
  }

  var observer = null;

  function boot(d, p) {
    dict = new Map(d || []);
    lowerDict = null;
    patterns = (p || []).map(function (x) { return { re: new RegExp(x.re), to: x.to, cjk: !!x.cjk }; });
    if (!observer) {
      observer = new MutationObserver(onMutations);
      observer.observe(document.documentElement, {
        childList: true, subtree: true, characterData: true,
        attributes: true, attributeFilter: ATTRS.concat(['value'])
      });
      document.addEventListener('DOMContentLoaded', function () { walk(document.body || document.documentElement); });
      if (document.readyState !== 'loading') walk(document.body || document.documentElement);
      if (document.title) {
        var tt = applyToString(document.title, document.documentElement);
        if (tt) document.title = tt;
      }
    } else {
      walk(document.body || document.documentElement);
    }
  }

  window.__ZH_BOOT__ = boot;

  window.__ZH_I18N__ = {
    update: function (d, p) { boot(d, p); },
    setEnabled: function (v) { enabled = !!v; if (enabled) walk(document.body || document.documentElement); },
    stats: function () { return { translatedText: stats.text, translatedAttr: stats.attr, misses: misses.size }; },
    dumpMisses: function () {
      var out = [];
      misses.forEach(function (c, t) { out.push({ text: t, count: c }); });
      return out.sort(function (a, b) { return b.count - a.count; });
    },
    clearMisses: function () { misses.clear(); }
  };
})();
