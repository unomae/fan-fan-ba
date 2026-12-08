'use strict';

// 打包白名單（scripts/package-extension.js）與執行期實際引用對賬：
// 防止 manifest / HTML <script> / <link> / @font-face / background importScripts / getURL
// 引用到漏列白名單或被 PRUNE 刪掉的檔案（例如 3ff4e74 popup 載入被 PRUNE 的字型），
// 也防止 INCLUDE_FILES 殘留零引用孤兒檔（a835982）。

const fs = require('fs');
const path = require('path');
const pkg = require('../scripts/package-extension');

const ROOT = path.join(__dirname, '..');

function resolveRelativeAsset(fromFile, rawRef) {
  const ref = String(rawRef || '').trim().split(/[?#]/, 1)[0];
  if (!ref || /^(https?:|data:|chrome:|chrome-extension:|mailto:|#)/i.test(ref)) return null;
  const dir = path.posix.dirname(fromFile);
  return path.posix.normalize(dir === '.' ? ref : path.posix.join(dir, ref));
}

function collectHtmlAssetRefs(htmlRelPath, htmlText) {
  const refs = [];
  const patterns = [
    /<script[^>]+src="([^"]+)"/gi,
    /<link[^>]+href="([^"]+)"/gi,
    /<img[^>]+src="([^"]+)"/gi,
    /url\(\s*['"]?([^'")]+)['"]?\s*\)/gi
  ];
  for (const re of patterns) {
    for (const match of htmlText.matchAll(re)) {
      const resolved = resolveRelativeAsset(htmlRelPath, match[1]);
      if (resolved) refs.push({ from: htmlRelPath, target: resolved });
    }
  }
  return refs;
}

function collectCssAssetRefs(cssRelPath, cssText) {
  const clean = cssText.replace(/\/\*[\s\S]*?\*\//g, '');
  const refs = [];
  for (const match of clean.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/gi)) {
    const resolved = resolveRelativeAsset(cssRelPath, match[1]);
    if (resolved) refs.push({ from: cssRelPath, target: resolved });
  }
  return refs;
}

function collectManifestRefs(manifest) {
  const refs = [];
  const add = (from, target) => {
    if (target) refs.push({ from, target });
  };
  add('manifest.json:background.service_worker', manifest.background?.service_worker);
  add('manifest.json:options_ui.page', manifest.options_ui?.page);
  add('manifest.json:action.default_popup', manifest.action?.default_popup);
  for (const icon of Object.values(manifest.icons || {})) add('manifest.json:icons', icon);
  for (const icon of Object.values(manifest.action?.default_icon || {})) add('manifest.json:action.default_icon', icon);
  for (const entry of manifest.content_scripts || []) {
    for (const js of entry.js || []) add('manifest.json:content_scripts.js', js);
    for (const css of entry.css || []) add('manifest.json:content_scripts.css', css);
  }
  for (const entry of manifest.web_accessible_resources || []) {
    for (const res of entry.resources || []) add('manifest.json:web_accessible_resources', res);
  }
  return refs;
}

function collectBackgroundImportScripts(bgText) {
  const refs = [];
  for (const match of bgText.matchAll(/importScripts\(([^)]+)\)/g)) {
    for (const arg of match[1].matchAll(/['"]([^'"]+)['"]/g)) {
      refs.push({ from: 'background.js:importScripts', target: arg[1] });
    }
  }
  return refs;
}

function collectGetUrlRefs(jsRelPath, jsText) {
  const refs = [];
  for (const match of jsText.matchAll(/chrome\.runtime\.getURL\(\s*['"]([^'"]+)['"]\s*\)/g)) {
    const target = match[1].split(/[?#]/, 1)[0];
    if (target) refs.push({ from: `${jsRelPath}:getURL`, target });
  }
  return refs;
}

describe('打包白名單 ⟺ 執行期引用對賬（scripts/package-extension.js）', () => {
  const packaged = pkg.resolvePackagedFiles();
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));

  it('INCLUDE_FILES 中的每個檔案都存在於工作區，且不與 PRUNE 衝突', () => {
    const missingOnDisk = pkg.INCLUDE_FILES.filter(f => !fs.existsSync(path.join(ROOT, f)));
    const selfPruned = pkg.INCLUDE_FILES.filter(f => pkg.PRUNE.includes(f));
    expect(missingOnDisk).toEqual([]);
    expect(selfPruned).toEqual([]);
  });

  it('manifest.json 引用的所有檔案都會進打包（未漏列、未被 PRUNE）', () => {
    const missing = collectManifestRefs(manifest).filter(r => !packaged.has(r.target));
    expect(missing).toEqual([]);
  });

  it('所有打包 HTML／CSS 引用的本機腳本、樣式、圖片與字型都會進打包', () => {
    const htmlFiles = [...packaged].filter(f => f.endsWith('.html'));
    const cssFiles = [...packaged].filter(f => f.endsWith('.css'));
    const refs = [
      ...htmlFiles.flatMap(f => collectHtmlAssetRefs(f, fs.readFileSync(path.join(ROOT, f), 'utf8'))),
      ...cssFiles.flatMap(f => collectCssAssetRefs(f, fs.readFileSync(path.join(ROOT, f), 'utf8')))
    ];
    const missing = refs.filter(r => !packaged.has(r.target));
    expect(missing).toEqual([]);
  });

  it('background.js 的 importScripts 與各執行期 JS 的 chrome.runtime.getURL 目標都會進打包', () => {
    const bgText = fs.readFileSync(path.join(ROOT, 'background.js'), 'utf8');
    const jsFiles = [...packaged].filter(f => f.endsWith('.js') && !f.startsWith('vendor/'));
    const refs = [
      ...collectBackgroundImportScripts(bgText),
      ...jsFiles.flatMap(f => collectGetUrlRefs(f, fs.readFileSync(path.join(ROOT, f), 'utf8')))
    ];
    const missing = refs.filter(r => !packaged.has(r.target));
    expect(missing).toEqual([]);
  });

  it('reader/pdf.js 載入的 vendor/pdfjs 資產都會進打包', () => {
    const pdfJs = fs.readFileSync(path.join(ROOT, 'reader/pdf.js'), 'utf8');
    const expectedFiles = ['vendor/pdfjs/pdf.min.mjs', 'vendor/pdfjs/pdf.worker.min.mjs'];
    for (const file of expectedFiles) {
      expect(pdfJs).toContain(path.posix.basename(file));
      expect(packaged.has(file)).toBe(true);
    }
    expect([...packaged].some(f => f.startsWith('vendor/pdfjs/cmaps/'))).toBe(true);
    expect([...packaged].some(f => f.startsWith('vendor/pdfjs/standard_fonts/'))).toBe(true);
  });

  it('INCLUDE_FILES 裡沒有零引用的孤兒檔', () => {
    const htmlFiles = [...packaged].filter(f => f.endsWith('.html'));
    const cssFiles = [...packaged].filter(f => f.endsWith('.css'));
    const jsFiles = [...packaged].filter(f => f.endsWith('.js') && !f.startsWith('vendor/'));
    const bgText = fs.readFileSync(path.join(ROOT, 'background.js'), 'utf8');
    const allTargets = new Set([
      'manifest.json',
      ...collectManifestRefs(manifest).map(r => r.target),
      ...collectBackgroundImportScripts(bgText).map(r => r.target),
      ...htmlFiles.flatMap(f => collectHtmlAssetRefs(f, fs.readFileSync(path.join(ROOT, f), 'utf8'))).map(r => r.target),
      ...cssFiles.flatMap(f => collectCssAssetRefs(f, fs.readFileSync(path.join(ROOT, f), 'utf8'))).map(r => r.target),
      ...jsFiles.flatMap(f => collectGetUrlRefs(f, fs.readFileSync(path.join(ROOT, f), 'utf8'))).map(r => r.target)
    ]);
    const orphans = pkg.INCLUDE_FILES.filter(f => !allTargets.has(f));
    expect(orphans).toEqual([]);
  });

  it('回歸驗證：HTML 引用被 PRUNE 的字型（3ff4e74）會被抓出來', () => {
    const preFixPopup = `@font-face { src: url('fonts/LINESeedTW_OTF_Rg.woff2') format('woff2'); }`;
    const missing = collectHtmlAssetRefs('popup.html', preFixPopup).filter(r => !packaged.has(r.target));
    expect(missing).toEqual([{ from: 'popup.html', target: 'fonts/LINESeedTW_OTF_Rg.woff2' }]);
  });
});
