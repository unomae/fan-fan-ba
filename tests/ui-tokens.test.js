'use strict';

const fs = require('fs');
const path = require('path');

// 全頁面色彩守門：所有載入 ui-tokens.css 的擴充頁面（welcome / popup / options / PDF reader）
// 一律使用 ui-tokens.css 的 token，不寫死色碼、不另寫深色覆寫、不引用未定義的 token。
const ROOT = path.join(__dirname, '..');
const tokensCss = fs.readFileSync(path.join(ROOT, 'ui-tokens.css'), 'utf8');
const COLOR_LITERAL = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\(/;
const DARK_MEDIA = /@media[^{]*prefers-color-scheme\s*:\s*dark/i;

const PAGES = [
  { name: 'welcome.html', htmlPath: 'welcome.html', tokensHref: 'ui-tokens.css' },
  { name: 'popup.html', htmlPath: 'popup.html', tokensHref: 'ui-tokens.css' },
  { name: 'options.html', htmlPath: 'options.html', tokensHref: 'ui-tokens.css' },
  { name: 'reader/pdf.html', htmlPath: 'reader/pdf.html', tokensHref: '../ui-tokens.css', cssPath: 'reader/pdf.css' }
];

function extractCss(page) {
  if (page.cssPath) {
    return fs.readFileSync(path.join(ROOT, page.cssPath), 'utf8');
  }
  const html = fs.readFileSync(path.join(ROOT, page.htmlPath), 'utf8');
  return [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)].map(m => m[1]).join('\n');
}

describe.each(PAGES)('全頁面色彩 token：$name', page => {
  const html = fs.readFileSync(path.join(ROOT, page.htmlPath), 'utf8');
  const cssNoComments = extractCss(page).replace(/\/\*[\s\S]*?\*\//g, '');

  it('在自己的樣式之前載入 ui-tokens.css', () => {
    const tokenLink = html.indexOf(`<link rel="stylesheet" href="${page.tokensHref}">`);
    expect(tokenLink).toBeGreaterThan(-1);
    const ownStylePos = page.cssPath
      ? html.indexOf(`<link rel="stylesheet" href="${path.basename(page.cssPath)}">`)
      : html.indexOf('<style>');
    expect(ownStylePos).toBeGreaterThan(tokenLink);
  });

  it('樣式裡不寫死色碼（改用 ui-tokens.css 的 token）', () => {
    const offending = cssNoComments
      .split('\n')
      .map((line, index) => ({ line: index + 1, text: line.trim() }))
      .filter(({ text }) => COLOR_LITERAL.test(text));
    expect(offending).toEqual([]);
  });

  it('頁面元素不用 inline style 設顏色', () => {
    const inline = [...html.matchAll(/style="([^"]*)"/g)]
      .map(m => m[1])
      .filter(s => /color|background/i.test(s));
    expect(inline).toEqual([]);
  });

  it('用到的每個 CSS 變數都在 ui-tokens.css 有定義', () => {
    const used = [...new Set([...cssNoComments.matchAll(/var\(\s*(--[\w-]+)/g)].map(m => m[1]))];
    const undefinedTokens = used.filter(name => !new RegExp(`${name}\\s*:`).test(tokensCss));
    expect(used.length).toBeGreaterThan(0);
    expect(undefinedTokens).toEqual([]);
  });

  it('頁面樣式不另寫 prefers-color-scheme: dark（深色色值集中由 ui-tokens.css 管理）', () => {
    expect(DARK_MEDIA.test(cssNoComments)).toBe(false);
  });
});
