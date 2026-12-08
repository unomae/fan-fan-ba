'use strict';

// UI 文案規則（design.md 1.5 節）：畫面文字不使用「·」「・」作為分隔符，改用逗號、頓號或排版。
// 歷史上曾四度回修（32b02b0、6c50692、34df8e1、52a4e9f），改以靜態測試全專案守門；
// JS 只掃字串／樣板字面值，自動略過註解與條列符號解析用正規表達式（content/utils.js 等）。

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const MIDDLE_DOT = /[·・]/;

const HTML_FILES = [
  'popup.html',
  'options.html',
  'welcome.html',
  'privacy-policy.html',
  'reader/pdf.html'
];

function collectRuntimeJsFiles() {
  const rootJs = [
    'background.js',
    'cloud-sync.js',
    'custom-actions.js',
    'models.js',
    'options.js',
    'popup.js',
    'shortcuts.js',
    'storage.js',
    'vocabulary-backup.js',
    'vocabulary-store.js',
    'welcome.js',
    'reader/pdf.js'
  ];
  const dirJs = ['content', 'options'].flatMap(dir =>
    fs.readdirSync(path.join(ROOT, dir))
      .filter(name => name.endsWith('.js'))
      .sort()
      .map(name => `${dir}/${name}`)
  );
  return [...rootJs, ...dirJs];
}

// 擷取 JS 原始碼中所有字串／樣板字面值（含 ${...} 內的字串），略過註解與正規表達式字面值。
function findMiddleDotsInJs(source) {
  const hits = [];
  let line = 1;
  let i = 0;
  let lastSigChar = '';
  const n = source.length;

  function canStartRegex(prev) {
    return !prev || '([{:;,=!?&|+-*~%^<>'.includes(prev);
  }

  function scanString(quote) {
    const startLine = line;
    let buf = '';
    i += 1;
    while (i < n) {
      const ch = source[i];
      if (ch === '\\') {
        if (source[i + 1] === '\n') line += 1;
        buf += source.slice(i, i + 2);
        i += 2;
        continue;
      }
      if (ch === quote) {
        i += 1;
        break;
      }
      if (ch === '\n') line += 1;
      buf += ch;
      i += 1;
    }
    if (MIDDLE_DOT.test(buf)) hits.push({ line: startLine, text: buf.trim() });
    lastSigChar = quote;
  }

  function scanTemplate() {
    let startLine = line;
    let buf = '';
    i += 1;
    while (i < n) {
      const ch = source[i];
      if (ch === '\\') {
        if (source[i + 1] === '\n') line += 1;
        buf += source.slice(i, i + 2);
        i += 2;
        continue;
      }
      if (ch === '`') {
        if (MIDDLE_DOT.test(buf)) hits.push({ line: startLine, text: buf.trim() });
        i += 1;
        lastSigChar = '`';
        return;
      }
      if (ch === '$' && source[i + 1] === '{') {
        if (MIDDLE_DOT.test(buf)) hits.push({ line: startLine, text: buf.trim() });
        buf = '';
        i += 2;
        scanCode(true);
        startLine = line;
        continue;
      }
      if (ch === '\n') line += 1;
      buf += ch;
      i += 1;
    }
  }

  function scanCode(stopOnCloseBrace) {
    let braceDepth = 0;
    while (i < n) {
      const ch = source[i];
      const next = source[i + 1];
      if (ch === '\n') {
        line += 1;
        i += 1;
        continue;
      }
      if (/\s/.test(ch)) {
        i += 1;
        continue;
      }
      if (ch === '/' && next === '/') {
        i += 2;
        while (i < n && source[i] !== '\n') i += 1;
        continue;
      }
      if (ch === '/' && next === '*') {
        i += 2;
        while (i < n && !(source[i] === '*' && source[i + 1] === '/')) {
          if (source[i] === '\n') line += 1;
          i += 1;
        }
        i += 2;
        continue;
      }
      if (ch === '\'' || ch === '"') {
        scanString(ch);
        continue;
      }
      if (ch === '`') {
        scanTemplate();
        continue;
      }
      if (ch === '/' && canStartRegex(lastSigChar)) {
        i += 1;
        let inClass = false;
        while (i < n) {
          const r = source[i];
          if (r === '\\') { i += 2; continue; }
          if (r === '[') inClass = true;
          else if (r === ']') inClass = false;
          else if (r === '/' && !inClass) { i += 1; break; }
          else if (r === '\n') { line += 1; i += 1; break; }
          i += 1;
        }
        while (i < n && /[a-z]/i.test(source[i])) i += 1;
        lastSigChar = '/';
        continue;
      }
      if (ch === '{') {
        braceDepth += 1;
        lastSigChar = ch;
        i += 1;
        continue;
      }
      if (ch === '}') {
        if (stopOnCloseBrace && braceDepth === 0) {
          i += 1;
          lastSigChar = '}';
          return;
        }
        if (braceDepth > 0) braceDepth -= 1;
        lastSigChar = ch;
        i += 1;
        continue;
      }
      lastSigChar = ch;
      i += 1;
    }
  }

  scanCode(false);
  return hits;
}

function findMiddleDotsInHtml(html) {
  const withoutComments = html.replace(/<!--[\s\S]*?-->/g, m => m.replace(/[^\n]/g, ''));
  return withoutComments
    .split('\n')
    .map((text, index) => ({ line: index + 1, text: text.trim() }))
    .filter(({ text }) => MIDDLE_DOT.test(text));
}

describe('UI 文案規則：禁用「·」「・」分隔（改用逗號、頓號或排版）', () => {
  test.each(HTML_FILES)('%s 不包含「·」「・」', relPath => {
    const html = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
    expect(findMiddleDotsInHtml(html)).toEqual([]);
  });

  test.each(collectRuntimeJsFiles())('%s 的字串／樣板字面值不包含「·」「・」', relPath => {
    const source = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
    expect(findMiddleDotsInJs(source)).toEqual([]);
  });
});
