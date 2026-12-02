const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { createInstrumenter } = require('istanbul-lib-instrument');

// page-translator.js 已機械式拆成 5 個檔（state / collector / client / renderer / panel）。
// 瀏覽器端靠 content_scripts 共用同一 isolated-world scope 互相呼叫；
// 測試端用 vm.runInContext 把這 5 個檔依相依順序串進同一 context，
// 再從 context 取出函式斷言（與 floating-ball.test.js / result-card-position.test.js 同模式）。
//
// vm.runInContext 載入的原始碼 jest(babel) 不會自動 instrument，覆蓋率會歸零，
// 因此先用 istanbul-lib-instrument 把每個檔 instrument 後再丟進 vm，
// 讓覆蓋率計數寫進 context 的 __coverage__，最後在 afterAll 併回 jest 的
// global.__coverage__（babel coverageProvider 由此產生報告），拆檔後仍可量測覆蓋率。
const instrumenter = createInstrumenter({ esModules: false, coverageVariable: '__coverage__' });

function runContentScript(file, context) {
  const abs = path.join(__dirname, '../../', file);
  const source = fs.readFileSync(abs, 'utf8');
  const instrumented = instrumenter.instrumentSync(source, abs);
  vm.runInContext(instrumented, context, { filename: abs });
}

// 相依檔：不 instrument（避免污染其自身 suite 的覆蓋率），只是提供 renderer 用到的
// ffbText/ffbEl/ffbClear（dom.js 自己有 dom.test.js 量測覆蓋率）。
function runDependencyRaw(file, context) {
  const abs = path.join(__dirname, '../../', file);
  vm.runInContext(fs.readFileSync(abs, 'utf8'), context, { filename: abs });
}

afterAll(() => {
  const covered = pageTranslatorContext.__coverage__;
  if (!covered) return;
  global.__coverage__ = global.__coverage__ || {};
  Object.assign(global.__coverage__, covered);
});

const pageTranslatorContext = vm.createContext({
  window,
  document,
  location,
  navigator,
  chrome,
  console,
  Date,
  setTimeout,
  clearTimeout,
  Node,
  MutationObserver: window.MutationObserver,
  URL,
  history: window.history,
  targetLanguage: 'zh-TW',
  explanationLanguage: 'target',
  activeModel: 'gemini-3',
  escapeHtml: value => String(value),
  FanFanBaModels: { normalizeModel: model => model || 'gemini-3' },
  updateFloatingBallPageTranslationState: () => {},
  // pageTranslationPanel 正本宣告在 content/state.js（瀏覽器端先載入）。
  // 此 harness 不載 state.js，故在 context global 預先放一個 null 屬性，
  // 讓 panel 檔的 `pageTranslationPanel = ...` 賦值在 strict mode 下可解析。
  pageTranslationPanel: null
});
pageTranslatorContext.globalThis = pageTranslatorContext;

runDependencyRaw('content/dom.js', pageTranslatorContext);

[
  'content/page-translator-state.js',
  'content/page-translator-collector.js',
  'content/page-translator-client.js',
  'content/page-translator-renderer.js',
  'content/page-translator-panel.js',
  'content/page-translator-single.js'
].forEach(file => runContentScript(file, pageTranslatorContext));

const {
  cleanPageTranslationResult,
  collectVisibleTranslatableBlocks,
  buildPageTranslationCopyText,
  createPageTranslationBatches,
  buildPageTranslationBatchSourceText,
  parsePageTranslationBatchResult,
  buildPageTranslationContextDigest,
  collectPageTranslationHeadingSummary,
  createPageTranslationUsageSummary,
  buildPageTranslationUsageSummaryText,
  detectEmbeddedTranslationTargets,
  buildEmbeddedTranslationSummaryText,
  collectEmbeddedFrameTranslationTargets,
  collectEmbeddedTranslationTargets,
  collectSvgTextTranslationTargets,
  collectOpenShadowDomTranslationBlocks,
  buildPageLearningSummary,
  locatePageTranslationSource,
  getPageTranslationContrastTheme,
  getPageTranslationStatusText,
  findSinglePageTranslatableBlock,
  buildSinglePageContext
} = pageTranslatorContext;

describe('內建模型下載進度條', () => {
  const bar = () => pageTranslatorContext.pageTranslationPanel?.querySelector('.ffb-page-panel-progress-bar');
  const wrap = () => pageTranslatorContext.pageTranslationPanel?.querySelector('.ffb-page-panel-progress');
  // 刻意不斷言 .ffb-page-panel-status：它在 content.css 是 display:none，
  // 對著看不見的元素斷言等於測了一個使用者永遠不會看到的東西。
  const labelText = () => pageTranslatorContext.pageTranslationPanel?.querySelector('.ffb-page-panel-progress-label')?.textContent;

  beforeEach(() => {
    pageTranslatorContext.pageTranslationPanel = null;
    document.body.innerHTML = '';
    ensurePageTranslationPanel();
  });

  it('下載中顯示進度條與百分比', () => {
    renderPageTranslationDownloadProgress(42);
    expect(wrap().hidden).toBe(false);
    expect(bar().style.width).toBe('42%');
    expect(labelText()).toContain('42%');
    expect(labelText()).toContain('下載');
  });

  it('進度條帶可存取性屬性，讀屏才知道進度', () => {
    renderPageTranslationDownloadProgress(42);
    expect(wrap().getAttribute('role')).toBe('progressbar');
    expect(wrap().getAttribute('aria-valuenow')).toBe('42');
  });

  it('下載完成後收起進度條', () => {
    renderPageTranslationDownloadProgress(42);
    renderPageTranslationDownloadProgress(100);
    expect(wrap().hidden).toBe(true);
  });

  it('進度標籤寫在看得見的元素上（status 元素是 display:none，不能拿來顯示）', () => {
    const css = require('fs').readFileSync(require('path').join(__dirname, '../../content.css'), 'utf8');
    expect(css).toMatch(/\.ffb-page-panel-status\s*\{[^}]*display:\s*none/);
    renderPageTranslationDownloadProgress(42);
    expect(labelText()).toContain('42%');
  });

  // content.css 的進度條寫的是 width: 0% !important，一般 inline width 壓不過它（實機長條永遠是 0）。
  // jsdom 不算 !important 的優先序，所以這裡把兩邊對起來：CSS 有 !important，inline 就必須也是 important
  it('寫進度條寬度時壓得過 content.css 的 !important', () => {
    const css = require('fs').readFileSync(require('path').join(__dirname, '../../content.css'), 'utf8');
    const rule = css.match(/\.ffb-page-panel-progress-bar\s*\{([^}]*)\}/)[1];
    renderPageTranslationDownloadProgress(42);
    if (/width:[^;]*!important/.test(rule)) {
      expect(bar().style.getPropertyPriority('width')).toBe('important');
    }
    expect(bar().style.getPropertyValue('width')).toBe('42%');
  });

  it('百分比超出範圍時夾住，不會畫出 -5% 或 250% 的長條', () => {
    renderPageTranslationDownloadProgress(-5);
    expect(bar().style.width).toBe('0%');
    renderPageTranslationDownloadProgress(250);
    expect(bar().style.width).toBe('100%');
  });
});

describe('page translator helpers', () => {
  let originalGetComputedStyle;
  let originalGetBoundingClientRect;

  beforeEach(() => {
    document.body.innerHTML = '';
    Object.defineProperty(window, 'innerHeight', { value: 900, configurable: true });
    originalGetComputedStyle = window.getComputedStyle;
    originalGetBoundingClientRect = HTMLElement.prototype.getBoundingClientRect;
    window.getComputedStyle = jest.fn(el => ({
      display: 'block',
      visibility: 'visible',
      opacity: '1',
      fontSize: '16px',
      lineHeight: 'normal',
      backgroundColor: el?.dataset?.bg || 'rgba(0, 0, 0, 0)'
    }));
    HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
      return {
        width: Number(this.dataset.rectWidth || 360),
        height: Number(this.dataset.rectHeight || 28),
        top: Number(this.dataset.rectTop || 20),
        bottom: Number(this.dataset.rectBottom || 48),
        left: 0,
        right: Number(this.dataset.rectWidth || 360)
      };
    };
  });

  afterEach(() => {
    window.getComputedStyle = originalGetComputedStyle;
    HTMLElement.prototype.getBoundingClientRect = originalGetBoundingClientRect;
  });

  it('extracts a usable translation from dictionary JSON responses', () => {
    const raw = JSON.stringify({
      word: 'Most viewed',
      lang: 'en',
      phonetic: '/moost vjuud/',
      translations: ['最多瀏覽', '最常查看'],
      definition: '瀏覽次數最高的內容'
    });

    expect(cleanPageTranslationResult(raw, 'Most viewed')).toBe('最多瀏覽');
  });

  it('deduplicates selected parent, child, and repeated text blocks', () => {
    document.body.innerHTML = `
      <main>
        <blockquote>
          <p>Europe live - latest updates</p>
        </blockquote>
        <h1>Europe live - latest updates</h1>
        <p>Markets responded cautiously as officials prepared a new statement for the afternoon.</p>
      </main>
    `;

    const items = collectVisibleTranslatableBlocks();

    expect(items.map(item => item.text)).toEqual([
      'Europe live - latest updates',
      'Markets responded cautiously as officials prepared a new statement for the afternoon.'
    ]);
  });

  it('skips app chrome, controls, and editable regions on complex sites', () => {
    document.body.innerHTML = `
      <main>
        <div role="toolbar"><p>Archive Reply More actions</p></div>
        <div role="dialog"><p>Share this document with teammates</p></div>
        <section contenteditable="true"><p>This editable Notion block should not be translated.</p></section>
        <p><button type="button">Expand</button>Interactive control wrapper should be ignored.</p>
        <article>
          <p>The report explains how regional supply chains adjusted after a sudden demand change.</p>
        </article>
      </main>
    `;

    const items = collectVisibleTranslatableBlocks();

    expect(items.map(item => item.text)).toEqual([
      'The report explains how regional supply chains adjusted after a sudden demand change.'
    ]);
  });

  it('allows Notion正文 editable leaves while still skipping generic editable regions', () => {
    document.body.innerHTML = `
      <main>
        <section contenteditable="true">
          <p>This generic editable draft should still be ignored by page translation.</p>
        </section>
        <div class="notion-page-content">
          <div data-block-id="block-a">
            <div data-content-editable-leaf="true" contenteditable="true">
              Notion article paragraphs should be translated when they are visible in the page body.
            </div>
          </div>
          <div role="toolbar">
            <div data-content-editable-leaf="true" contenteditable="true">Toolbar label should not translate.</div>
          </div>
        </div>
      </main>
    `;

    const items = collectVisibleTranslatableBlocks();

    expect(items.map(item => item.text)).toEqual([
      'Notion article paragraphs should be translated when they are visible in the page body.'
    ]);
  });

  it('detects quiz question and choice text while skipping quiz navigation chrome', () => {
    document.body.innerHTML = `
      <main role="main">
        <div class="quiz-popup-navigation">
          <span>Previous question</span>
          <span>Next question</span>
        </div>
        <form class="skills-quiz">
          <section class="question-card">
            <p>Which command creates a new branch in Git?</p>
            <mat-radio-button role="radio">
              <span class="mat-radio-label-content">git checkout -b feature/login</span>
            </mat-radio-button>
            <mat-radio-button role="radio">
              <span class="mat-radio-label-content">git status --short</span>
            </mat-radio-button>
          </section>
        </form>
      </main>
    `;

    const items = collectVisibleTranslatableBlocks();

    expect(items.map(item => item.text)).toEqual([
      'Which command creates a new branch in Git?',
      'git checkout -b feature/login',
      'git status --short'
    ]);
  });

  it('uses high-contrast translation colors on dark source backgrounds', () => {
    document.body.innerHTML = `
      <section data-bg="rgb(2, 32, 52)">
        <h1 id="hero-title">Gen AI: Navigate the Landscape</h1>
      </section>
    `;

    const theme = getPageTranslationContrastTheme(document.getElementById('hero-title'));

    expect(theme['--ffb-page-translation-color']).toBe('#f8fafc');
    expect(theme['--ffb-page-translation-accent']).toBe('rgba(250, 204, 21, 0.92)');
    // 錯誤區塊底色要跟著換，不然白字落在預設的淺粉底上
    expect(theme['--ffb-page-translation-error-bg']).toBe('rgba(248, 113, 113, 0.16)');
  });

  it('keeps the default translation colors on light source backgrounds', () => {
    document.body.innerHTML = `
      <section data-bg="rgb(255, 255, 255)">
        <p id="article-copy">Markets responded cautiously after the announcement.</p>
      </section>
    `;

    expect(getPageTranslationContrastTheme(document.getElementById('article-copy'))).toEqual({});
  });

  it('formats page translation panel status with progress and actionable states', () => {
    expect(getPageTranslationStatusText({
      running: true,
      done: 3,
      total: 8,
      errors: 1
    })).toBe('翻譯中 3/8，失敗 1');

    expect(getPageTranslationStatusText({
      stopping: true,
      done: 2,
      total: 8,
      errors: 0
    })).toBe('正在停止 2/8');

    expect(getPageTranslationStatusText({
      stopped: true,
      done: 2,
      total: 8,
      errors: 0
    })).toBe('已停止 2/8');

    expect(getPageTranslationStatusText({
      running: false,
      canContinue: true,
      done: 8,
      total: 8,
      errors: 0
    })).toBe('有新段落可翻譯，已完成 8/8');
  });

  it('builds copy text for translated and bilingual page translation results', () => {
    const items = [
      {
        text: 'Markets responded cautiously after the announcement.',
        translatedText: '公告後，市場反應謹慎。'
      },
      {
        text: 'Analysts expect demand to recover next quarter.',
        translatedText: '分析師預期需求會在下季復甦。'
      },
      {
        text: 'Pending paragraph',
        translatedText: ''
      }
    ];

    expect(buildPageTranslationCopyText('translation', items)).toBe([
      '公告後，市場反應謹慎。',
      '分析師預期需求會在下季復甦。'
    ].join('\n\n'));

    expect(buildPageTranslationCopyText('bilingual', items)).toBe([
      '原文：Markets responded cautiously after the announcement.\n譯文：公告後，市場反應謹慎。',
      '原文：Analysts expect demand to recover next quarter.\n譯文：分析師預期需求會在下季復甦。'
    ].join('\n\n---\n\n'));
  });

  it('builds a local context digest from title, hostname, headings, and nearby paragraphs', () => {
    document.title = 'Supply chain outlook';
    document.body.innerHTML = `
      <main>
        <h1>Quarterly demand planning</h1>
        <h2>Automotive backlog</h2>
        <p>Opening paragraph explains the market background and supplier risk.</p>
        <p id="target">Analysts expect demand to recover next quarter.</p>
        <p>Closing paragraph mentions inventory discipline and allocation policy.</p>
      </main>
    `;
    const items = collectVisibleTranslatableBlocks();
    const target = items.find(item => item.el.id === 'target');

    const digest = buildPageTranslationContextDigest(target, items);

    expect(digest).toContain('Page title: Supply chain outlook');
    expect(digest).not.toContain('Hostname:');
    expect(digest).toContain('Quarterly demand planning');
    expect(digest).toContain('Automotive backlog');
    expect(digest).toContain('Before: Opening paragraph');
    expect(digest).toContain('After: Closing paragraph');
    expect(collectPageTranslationHeadingSummary()).toContain('Quarterly demand planning');
  });

  it('creates bounded page translation batches and serializes source text as JSON', () => {
    const items = [
      { text: 'A'.repeat(600) },
      { text: 'B'.repeat(600) },
      { text: 'C'.repeat(600) },
      { text: 'D'.repeat(600) }
    ];

    const batches = createPageTranslationBatches(items);

    expect(batches.map(batch => batch.length)).toEqual([3, 1]);
    expect(JSON.parse(buildPageTranslationBatchSourceText(batches[0]))).toEqual([
      { id: 1, text: 'A'.repeat(600) },
      { id: 2, text: 'B'.repeat(600) },
      { id: 3, text: 'C'.repeat(600) }
    ]);
  });

  it('parses batch translation JSON and cleans each segment result', () => {
    const items = [
      { text: 'Markets responded cautiously after the announcement.' },
      { text: 'Analysts expect demand to recover next quarter.' }
    ];
    const raw = JSON.stringify({
      translations: [
        { id: 1, translation: '公告後，市場反應謹慎。' },
        { id: 2, translation: '分析師預期需求會在下季復甦。' }
      ]
    });

    expect(parsePageTranslationBatchResult(raw, items)).toEqual([
      '公告後，市場反應謹慎。',
      '分析師預期需求會在下季復甦。'
    ]);
  });

  it('summarizes local page translation usage without uploading data', () => {
    const summary = createPageTranslationUsageSummary(5);
    summary.succeeded = 4;
    summary.failed = 1;
    summary.requests = 3;
    summary.batchRequests = 1;
    summary.singleRequests = 1;
    summary.fallbackRequests = 1;

    expect(buildPageTranslationUsageSummaryText(summary)).toBe(
      '本次全文翻譯：段落 5，成功 4，失敗 1，request 約 3（批次 1、單段 1、重試 1）'
    );
  });

  it('locates the source paragraph and switches translation-only mode back to bilingual', () => {
    document.body.innerHTML = `
      <article>
        <p id="source" data-ffb-pair-id="pair-1">Markets responded cautiously after the announcement.</p>
        <div id="translation" data-ffb-pair-id="pair-1">公告後，市場反應謹慎。</div>
      </article>
    `;
    const sourceEl = document.getElementById('source');
    const translationEl = document.getElementById('translation');
    const scrollIntoView = jest.fn();
    sourceEl.scrollIntoView = scrollIntoView;
    const state = { mode: 'translation' };
    const setActive = jest.fn();

    const located = locatePageTranslationSource('pair-1', {
      pairs: new Map([['pair-1', { sourceEl, translationEl }]]),
      state,
      setMode: mode => { state.mode = mode; },
      setActive,
      behavior: 'auto'
    });

    expect(located).toBe(true);
    expect(state.mode).toBe('bilingual');
    expect(setActive).toHaveBeenCalledWith('pair-1');
    expect(scrollIntoView).toHaveBeenCalledWith({
      behavior: 'auto',
      block: 'center',
      inline: 'nearest'
    });
  });

  it('detects embedded translation targets without translating them in place', () => {
    document.body.innerHTML = `
      <main>
        <iframe title="interactive chart"></iframe>
        <svg><text>Revenue</text><g aria-label="Profit margin"></g></svg>
        <canvas></canvas>
        <div id="shadow-host"></div>
      </main>
    `;
    document.getElementById('shadow-host').attachShadow({ mode: 'open' });

    const summary = detectEmbeddedTranslationTargets();

    expect(summary).toEqual({
      iframeCount: 1,
      svgTextCount: 2,
      openShadowRootCount: 1,
      canvasCount: 1,
      total: 5
    });
    expect(buildEmbeddedTranslationSummaryText(summary)).toBe(
      '本頁有部分圖表或互動內容目前無法全文翻譯，可改用選取翻譯。'
    );
  });

  it('does not show technical embedded warnings for shadow-dom-only pages', () => {
    expect(buildEmbeddedTranslationSummaryText({
      iframeCount: 0,
      svgTextCount: 0,
      openShadowRootCount: 12,
      canvasCount: 0,
      total: 12
    })).toBe('');
  });

  it('classifies iframe targets for the v1.9.0 frame bridge', () => {
    document.body.innerHTML = `
      <main>
        <iframe title="same origin chart" src="/chart.html"></iframe>
        <iframe title="cross origin chart" src="https://charts.example.com/embed"></iframe>
        <iframe title="unsupported widget" src="chrome://extensions"></iframe>
      </main>
    `;

    const targets = collectEmbeddedFrameTranslationTargets(document, {
      currentOrigin: 'http://localhost'
    });

    expect(targets.map(target => ({
      title: target.title,
      status: target.status,
      bridgeMode: target.bridgeMode,
      reason: target.reason
    }))).toEqual([
      {
        title: 'same origin chart',
        status: 'ready',
        bridgeMode: 'same-origin',
        reason: 'same-origin'
      },
      {
        title: 'cross origin chart',
        status: 'ready',
        bridgeMode: 'frame-script',
        reason: 'cross-origin-frame-script'
      },
      {
        title: 'unsupported widget',
        status: 'blocked',
        bridgeMode: 'none',
        reason: 'unsupported-scheme'
      }
    ]);
  });

  it('collects SVG text overlay targets for v1.9.1 without mutating the chart', () => {
    document.body.innerHTML = `
      <main>
        <svg>
          <text>Revenue</text>
          <title>Quarterly profit</title>
          <g aria-label="Gross margin"></g>
        </svg>
      </main>
    `;

    const targets = collectSvgTextTranslationTargets();

    expect(targets.map(target => ({
      text: target.text,
      kind: target.kind,
      overlayMode: target.overlayMode
    }))).toEqual([
      { text: 'Revenue', kind: 'text', overlayMode: 'tooltip' },
      { text: 'Quarterly profit', kind: 'title', overlayMode: 'tooltip' },
      { text: 'Gross margin', kind: 'aria-label', overlayMode: 'tooltip' }
    ]);
    expect(document.querySelector('svg').textContent).toContain('Revenue');
  });

  it('collects readable open Shadow DOM blocks for v1.9.2', () => {
    document.body.innerHTML = '<main><custom-card id="host"></custom-card></main>';
    const host = document.getElementById('host');
    host.attachShadow({ mode: 'open' });
    host.shadowRoot.innerHTML = `
      <article>
        <h2>Inventory planning inside a web component</h2>
        <p>Regional teams adjusted allocation rules after demand shifted quickly.</p>
      </article>
    `;

    const items = collectOpenShadowDomTranslationBlocks();

    expect(items.map(item => ({
      host: item.host.id,
      text: item.text,
      source: item.source
    }))).toEqual([
      {
        host: 'host',
        text: 'Inventory planning inside a web component',
        source: 'open-shadow-dom'
      },
      {
        host: 'host',
        text: 'Regional teams adjusted allocation rules after demand shifted quickly.',
        source: 'open-shadow-dom'
      }
    ]);
  });

  it('builds a local learning summary seed for v1.9.3', () => {
    // 第 2 段帶真實情境的中文譯文：關鍵句取譯文（給人讀），生字取原文（2026-11-24 起）
    const summary = buildPageLearningSummary([
      { text: 'Supply planners reduced allocation risk after volatility increased.' },
      { text: 'Teams reviewed procurement scenarios and inventory discipline.', translatedText: '團隊檢視了採購情境與庫存紀律，並調整排程。' },
      { text: 'Allocation planning improved after repeated scenario reviews.' }
    ], {
      title: 'Learning article',
      maxSentences: 2,
      maxVocabulary: 3
    });

    expect(summary).toMatchObject({
      title: 'Learning article',
      sourceCount: 3,
      keySentences: [
        'Supply planners reduced allocation risk after volatility increased.',
        '團隊檢視了採購情境與庫存紀律，並調整排程。'
      ]
    });
    expect(summary.vocabularyCandidates).toEqual([
      { word: 'allocation', count: 2 },
      { word: 'discipline', count: 1 },
      { word: 'improved', count: 1 }
    ]);
  });

  // 2026-11-24 KAKA 裁決：中日文頁也要抓生字；生字一律取原文，不取譯文。
  describe('生字候選：中日文與原文來源', () => {
    const words = summary => summary.vocabularyCandidates.map(({ word }) => word);
    const PURE_HIRAGANA = /^[\p{Script=Hiragana}ー]+$/u;

    it('英文頁譯成中文時，生字仍從英文原文抓，不會抓到譯文的中文詞', () => {
      const summary = buildPageLearningSummary([
        { text: 'Procurement teams monitored inventory volatility closely.', translatedText: '採購團隊密切監控庫存波動。' },
        { text: 'Inventory planners escalated shortages immediately.', translatedText: '庫存規劃人員立即上報缺料狀況。' }
      ], { maxVocabulary: 20 });

      expect(summary.vocabularyCandidates[0]).toEqual({ word: 'inventory', count: 2 });
      expect(words(summary)).toEqual(expect.arrayContaining(['procurement', 'volatility', 'shortages']));
      expect(words(summary).some(word => /\p{Script=Han}/u.test(word))).toBe(false);
    });

    it('日文頁抓含漢字或片假名的詞，濾掉純平假名的助詞與語尾，也不抓中文譯文', () => {
      const summary = buildPageLearningSummary([
        { text: '東京駅から新幹線に乗って、富士山の近くにある温泉旅館に泊まりました。', translatedText: '從東京站搭乘新幹線，住在富士山附近的溫泉旅館。' },
        { text: '温泉旅館の予約はオンラインで簡単にできます。', translatedText: '溫泉旅館可以在線上輕鬆預約。' }
      ], { maxVocabulary: 20 });

      expect(words(summary)).toEqual(expect.arrayContaining(['新幹線', '富士山', '温泉', '旅館', '予約', 'オンライン']));
      expect(summary.vocabularyCandidates.find(({ word }) => word === '温泉')).toEqual({ word: '温泉', count: 2 });
      expect(words(summary).filter(word => PURE_HIRAGANA.test(word))).toEqual([]);
      expect(words(summary)).not.toEqual(expect.arrayContaining(['搭乘']));
      expect(words(summary)).not.toEqual(expect.arrayContaining(['溫泉']));
    });

    it('中文頁抓兩字以上的詞，單字詞與常用虛詞不列', () => {
      const summary = buildPageLearningSummary([
        { text: '供應鏈管理需要即時掌握庫存水位。' },
        { text: '採購部門與倉儲團隊每週檢討安全庫存與交期風險。' }
      ], { maxVocabulary: 20 });

      expect(summary.vocabularyCandidates[0]).toEqual({ word: '庫存', count: 2 });
      expect(words(summary)).toEqual(expect.arrayContaining(['採購', '倉儲', '風險']));
      expect(words(summary).every(word => word.length >= 2)).toBe(true);
      expect(words(summary)).not.toEqual(expect.arrayContaining(['需要']));
    });

    it('中英日混在同一頁時一起排序，總數仍受上限限制', () => {
      const summary = buildPageLearningSummary([
        { text: 'Kubernetes deployment pipelines need monitoring.' },
        { text: '新幹線の予約はオンラインでできます。新幹線は速いです。' },
        { text: '庫存管理與庫存週轉是重點。' }
      ], { maxVocabulary: 4 });

      expect(summary.vocabularyCandidates).toHaveLength(4);
      expect(words(summary)).toEqual(expect.arrayContaining(['新幹線', '庫存']));
      expect(summary.vocabularyCandidates.slice(0, 2).map(({ count }) => count)).toEqual([2, 2]);
    });
  });
});

// ── 拆檔後補測：render / client / panel / state 覆蓋率 ──────────────
// 這些函式依賴 DOM、串流 port、面板狀態，無法用單純 require 觸發，
// 統一在同一 vm context 內驅動，把 page-translator 整體 lines 覆蓋率推到目標。

const ctx = pageTranslatorContext;
const {
  translatePageItem,
  translatePageBatch,
  runPageTranslationQueue,
  clearCancelledPageTranslationItem,
  formatPageTranslationText,
  createPageTranslationBlock,
  renderPageTranslationResult,
  renderPageTranslationError,
  applyPageTranslationSourceTypography,
  normalizePageTranslationLineHeight,
  parsePageTranslationCssColor,
  getPageTranslationRelativeLuminance,
  clampPageTranslationColor,
  ensurePageTranslationPanel,
  renderPageTranslationDownloadProgress,
  updatePageTranslationPanel,
  setPageTranslationMode,
  setPageTranslationDensity,
  hasCompletedPageTranslationItems,
  getCompletedPageTranslationItems,
  copyPageTranslationText,
  writePageTranslationClipboardText,
  stopPageTranslationBeta,
  restorePageTranslationBeta,
  togglePageTranslationCollapse,
  bindPageTranslationScrollWatcher,
  bindPageTranslationSelectionWatcher,
  bindPageTranslationNavigationWatcher,
  startPageTranslationBeta,
  setActivePageTranslationPair,
  clearActivePageTranslationPair,
  findPageTranslationPairElement,
  handlePageTranslationAction,
  recordPageTranslationRequest,
  getPageTranslationModel,
  setPageTranslationModel
} = ctx;

function ctxRun(code) {
  return vm.runInContext(code, ctx);
}

function resetPageTranslationState() {
  ctxRun(`pageTranslationObserver?.disconnect(); pageTranslationObserver = null;
    if (pageTranslationState.scrollTimer) clearTimeout(pageTranslationState.scrollTimer);`);
  ctxRun(`pageTranslationState = {
    running: false, stopped: false, stopping: false, activated: false, canContinue: false,
    scrollBound: false, scrollTimer: null, selectionBound: false, activePairId: null,
    mode: 'bilingual', density: 'compact', items: [], embeddedSummary: null, embeddedTargets: null,
    usage: createPageTranslationUsageSummary(0), done: 0, errors: 0, total: 0
  };
  pageTranslationActivePort = null;
  pageTranslationPairs.clear();`);
  ctx.pageTranslationPanel = null;
  document.documentElement.className = '';
}

describe('全文翻譯持續接續與停止', () => {
  let oldStyle;
  let oldRect;
  const flush = () => new Promise(resolve => setTimeout(resolve, 0));
  const paragraph = n => `<p>Paragraph ${n} describes inventory planning and regional supply chain decisions.</p>`;

  beforeEach(() => {
    oldStyle = window.getComputedStyle;
    oldRect = HTMLElement.prototype.getBoundingClientRect;
    installPageTranslationDomMocks();
    resetPageTranslationState();
    document.body.innerHTML = `<main>${paragraph(1)}</main>`;
    installStreamingPort({ chunks: ['供應鏈規劃的翻譯結果。'] });
  });
  afterEach(() => {
    restorePageTranslationBeta();
    window.getComputedStyle = oldStyle;
    HTMLElement.prototype.getBoundingClientRect = oldRect;
    delete ctx.pageTranslationModelSetting;
  });

  it('超過 8 個可見段落會分批接續，並保留全部譯文與累計', async () => {
    document.querySelector('main').innerHTML = Array.from({ length: 12 }, (_, i) => paragraph(i)).join('');
    startPageTranslationBeta();
    await flush();
    expect(ctxRun('pageTranslationState.done')).toBe(12);
    expect(ctxRun('pageTranslationState.total')).toBe(12);
    expect(document.querySelectorAll('.ffb-page-translation-block')).toHaveLength(12);
  });

  it('新增可見段落自動接續；停止與還原後追加不再送請求', async () => {
    startPageTranslationBeta();
    await flush();
    document.querySelector('main').insertAdjacentHTML('beforeend', paragraph(2));
    await new Promise(resolve => setTimeout(resolve, 700));
    expect(ctxRun('pageTranslationState.done')).toBe(2);
    expect(document.querySelector('[data-action="stop"]').disabled).toBe(false);
    stopPageTranslationBeta();
    const calls = chrome.runtime.connect.mock.calls.length;
    document.querySelector('main').insertAdjacentHTML('beforeend', paragraph(3));
    window.dispatchEvent(new Event('scroll'));
    await new Promise(resolve => setTimeout(resolve, 700));
    expect(chrome.runtime.connect).toHaveBeenCalledTimes(calls);
    restorePageTranslationBeta();
    document.querySelector('main').insertAdjacentHTML('beforeend', paragraph(4));
    await new Promise(resolve => setTimeout(resolve, 700));
    expect(chrome.runtime.connect).toHaveBeenCalledTimes(calls);
    expect(document.querySelectorAll('.ffb-page-translation-block')).toHaveLength(0);
  });

  it('捲動進入可見區域的段落自動翻譯', async () => {
    document.querySelector('main').insertAdjacentHTML('beforeend', paragraph(2));
    const next = document.querySelectorAll('main p')[1];
    next.dataset.rectTop = '1200';
    startPageTranslationBeta();
    await flush();
    expect(ctxRun('pageTranslationState.done')).toBe(1);
    next.dataset.rectTop = '100';
    window.dispatchEvent(new Event('scroll'));
    await new Promise(resolve => setTimeout(resolve, 700));
    expect(ctxRun('pageTranslationState.done')).toBe(2);
  });

  it('設定先於 translator scripts 讀回仍使用已儲存的內建模型', () => {
    ctxRun('pageTranslationModel = null');
    ctx.pageTranslationModelSetting = 'builtin:translator';
    expect(getPageTranslationModel()).toBe('builtin:translator');
  });

  it('Popup 只能操作原文件，本次使用的模型在設定變動後仍固定到還原為止', async () => {
    ctx.fanFanBaPaused = false;
    try {
      const status = ctx.handlePageTranslationPopupAction({ action: 'status' });
      expect(ctx.handlePageTranslationPopupAction({
        action: 'start', documentKey: 'old-document', model: 'builtin:translator'
      })).toBeNull();
      expect(chrome.runtime.connect).not.toHaveBeenCalled();
      expect(ctx.handlePageTranslationPopupAction({
        action: 'start', documentKey: status.documentKey, model: 'builtin:translator'
      })).toMatchObject({ active: true, model: 'builtin:translator' });
      await flush();
      setPageTranslationModel('gemini-3.8-flash');
      expect(getPageTranslationModel()).toBe('builtin:translator');
      expect(ctx.handlePageTranslationPopupAction({
        action: 'restore', documentKey: status.documentKey
      })).toMatchObject({ active: false });
      expect(getPageTranslationModel()).toBe('gemini-3.8-flash');
    } finally {
      delete ctx.fanFanBaPaused;
      ctxRun('pageTranslationModel = null');
    }
  });

  it('只用 Alt+T 翻過單段時，popup 顯示未啟用並可開整頁', async () => {
    ctx.fanFanBaPaused = false;
    try {
      document.querySelector('main').insertAdjacentHTML('beforeend', paragraph(2));
      await ctx.translateSinglePageBlock(document.querySelector('main p'));
      const status = ctx.handlePageTranslationPopupAction({ action: 'status' });
      expect(status).toMatchObject({ active: false, model: '', message: '' });
      expect(ctx.handlePageTranslationPopupAction({
        action: 'restore', documentKey: status.documentKey
      })).toMatchObject({ active: false });
      expect(document.querySelectorAll('.ffb-page-translation-block')).toHaveLength(1);
      expect(ctx.handlePageTranslationPopupAction({
        action: 'start', documentKey: status.documentKey, model: 'builtin:translator'
      })).toMatchObject({ active: true, model: 'builtin:translator' });
    } finally {
      delete ctx.fanFanBaPaused;
      ctxRun('pageTranslationModel = null');
    }
  });

  it('只翻單段時捲動不會啟動全文自動接續', async () => {
    await ctx.translateSinglePageBlock(document.querySelector('main p'));
    const calls = chrome.runtime.connect.mock.calls.length;
    document.querySelector('main').insertAdjacentHTML('beforeend', paragraph(2));
    window.dispatchEvent(new Event('scroll'));
    await new Promise(resolve => setTimeout(resolve, 700));
    expect(chrome.runtime.connect).toHaveBeenCalledTimes(calls);
    expect(document.querySelectorAll('.ffb-page-translation-block')).toHaveLength(1);
  });

  it('還原後舊請求回傳也不會污染新 session 的計數與畫面', async () => {
    let reply;
    chrome.runtime.connect = jest.fn(() => ({
      onMessage: { addListener: cb => { reply = cb; } },
      onDisconnect: { addListener: () => {} },
      postMessage: () => {}, disconnect: () => {}
    }));
    startPageTranslationBeta();
    await flush();
    restorePageTranslationBeta();
    reply({ chunk: '延遲回傳的翻譯' });
    reply({ done: true });
    await flush();
    expect(ctxRun('pageTranslationState.done')).toBe(0);
    expect(document.querySelectorAll('.ffb-page-translation-block')).toHaveLength(0);
    expect(ctx.pageTranslationPanel).toBeNull();
  });

  it('來源字元變更會撤掉已完成的譯文；同文重繪會保留譯文', async () => {
    const source = document.querySelector('main p');
    await ctx.translateSinglePageBlock(source);
    const translation = source.nextElementSibling;
    source.innerHTML = `<span>${source.textContent}</span>`;
    await flush();
    expect(source.nextElementSibling).toBe(translation);

    source.querySelector('span').firstChild.data = 'A different paragraph replaced the original source text.';
    await flush();
    expect(translation.isConnected).toBe(false);
    expect(source.classList.contains('ffb-page-source-ready')).toBe(false);
    expect(ctxRun('pageTranslationState.done')).toBe(0);
    expect(ctxRun('pageTranslationState.total')).toBe(0);
    expect(chrome.runtime.connect).toHaveBeenCalledTimes(1);
  });

  it('批次在途時只丟棄變動段落的過期結果，其他段照常完成', async () => {
    document.querySelector('main').insertAdjacentHTML('beforeend', paragraph(2));
    let reply;
    chrome.runtime.connect = jest.fn(() => ({
      onMessage: { addListener: cb => { reply = cb; } },
      onDisconnect: { addListener: () => {} },
      postMessage: () => {}, disconnect: () => {}
    }));
    startPageTranslationBeta();
    await flush();
    const sources = [...document.querySelectorAll('main > p')];
    const oldTranslation = sources[0].nextElementSibling;
    sources[0].textContent = 'Replacement copy describing warehouse shipments and the loading dock.';
    await flush();
    expect(oldTranslation.isConnected).toBe(false);
    reply({ chunk: JSON.stringify({ translations: ['舊的批次譯文', '第二段批次譯文'] }) });
    reply({ done: true });
    await flush();
    expect(document.body.textContent).not.toContain('舊的批次譯文');
    expect(sources[1].nextElementSibling.textContent).toContain('第二段批次譯文');
    expect(ctxRun('pageTranslationState.done')).toBe(1);
    expect(ctxRun('pageTranslationState.errors')).toBe(0);
    expect(chrome.runtime.connect).toHaveBeenCalledTimes(2);
  });

  it('來源被替換後，停止狀態也會移除殘留譯文但不再送請求', async () => {
    const source = document.querySelector('main p');
    await ctx.translateSinglePageBlock(source);
    const translation = source.nextElementSibling;
    stopPageTranslationBeta();
    const replacement = source.cloneNode(false);
    replacement.removeAttribute('class');
    replacement.removeAttribute('data-ffb-pair-id');
    replacement.textContent = 'A different paragraph is now visible beside the loading dock.';
    source.replaceWith(replacement);
    await flush();
    expect(translation.isConnected).toBe(false);
    expect(ctxRun('pageTranslationState.done')).toBe(0);
    expect(chrome.runtime.connect).toHaveBeenCalledTimes(1);
  });

  it('停止尚未回傳的請求後可立即重新收集同一段落', async () => {
    chrome.runtime.connect = jest.fn(() => ({
      onMessage: { addListener: () => {} }, onDisconnect: { addListener: () => {} },
      postMessage: () => {}, disconnect: () => {}
    }));
    startPageTranslationBeta();
    await flush();
    stopPageTranslationBeta();
    expect(collectVisibleTranslatableBlocks()).toHaveLength(1);
    expect(document.querySelector('main p').dataset.ffbPairId).toBeUndefined();
    installStreamingPort({ chunks: ['重新啟動後完成的翻譯。'] });
    startPageTranslationBeta();
    await flush();
    expect(ctxRun('pageTranslationState.done')).toBe(1);
  });
});

// 模擬 background 的 ai-stream port：每次 connect() 給一個獨立 port（listener 不互相干擾），
// postMessage 後以 microtask 回傳 chunk/done/error。
function installStreamingPort(reply) {
  chrome.runtime.id = 'mock-ext';
  chrome.runtime.connect = jest.fn(() => {
    const listeners = { message: [], disconnect: [] };
    return {
      onMessage: { addListener: cb => listeners.message.push(cb) },
      onDisconnect: { addListener: cb => listeners.disconnect.push(cb) },
      postMessage: jest.fn(() => {
        Promise.resolve().then(() => {
          if (reply.error) {
            listeners.message.forEach(cb => cb({ error: reply.error }));
            return;
          }
          (reply.chunks || []).forEach(chunk => listeners.message.forEach(cb => cb({ chunk })));
          listeners.message.forEach(cb => cb({ done: true }));
        });
      }),
      disconnect: jest.fn(() => listeners.disconnect.forEach(cb => cb()))
    };
  });
}

function installPageTranslationDomMocks() {
  Object.defineProperty(window, 'innerHeight', { value: 900, configurable: true });
  window.getComputedStyle = jest.fn(el => ({
    display: 'block',
    visibility: 'visible',
    opacity: '1',
    fontSize: '16px',
    lineHeight: 'normal',
    backgroundColor: el?.dataset?.bg || 'rgba(0, 0, 0, 0)'
  }));
  HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    return {
      width: Number(this.dataset.rectWidth || 360),
      height: Number(this.dataset.rectHeight || 28),
      top: Number(this.dataset.rectTop || 20),
      bottom: Number(this.dataset.rectBottom || 48),
      left: 0,
      right: Number(this.dataset.rectWidth || 360)
    };
  };
}

function makeSourceParagraph(text) {
  const p = document.createElement('p');
  p.textContent = text;
  document.body.appendChild(p);
  return p;
}

// 實測（2026-10-22）：Wikipedia 載入後在 <body> 加 uls-dialog-sticky-hide，
// class 名稱排除規則命中 body，整頁收集不到任何段落
describe('class 名稱排除規則不套到 html／body', () => {
  let originalGetComputedStyle;
  let originalGetBoundingClientRect;
  const ARTICLE = 'A supply chain is an interconnected network of facilities that move goods to customers.';

  beforeEach(() => {
    document.body.innerHTML = '';
    originalGetComputedStyle = window.getComputedStyle;
    originalGetBoundingClientRect = HTMLElement.prototype.getBoundingClientRect;
    installPageTranslationDomMocks();
    resetPageTranslationState();
  });

  afterEach(() => {
    window.getComputedStyle = originalGetComputedStyle;
    HTMLElement.prototype.getBoundingClientRect = originalGetBoundingClientRect;
    document.body.className = '';
    document.documentElement.className = '';
  });

  const collectedTexts = () => collectVisibleTranslatableBlocks().map(item => item.text);

  it('body 帶 dialog 字樣（Wikipedia）：一般段落照樣收集', () => {
    document.body.className = 'skin-vector uls-dialog-sticky-hide';
    makeSourceParagraph(ARTICLE);
    expect(collectedTexts()).toEqual([ARTICLE]);
  });

  it('html 帶 modal 字樣：一般段落照樣收集', () => {
    document.documentElement.className = 'has-modal-support';
    makeSourceParagraph(ARTICLE);
    expect(collectedTexts()).toEqual([ARTICLE]);
  });

  it('body 帶 dialog 字樣、段落在真正的 modal 裡：仍然排除', () => {
    document.body.className = 'uls-dialog-sticky-hide';
    const modal = document.createElement('div');
    modal.className = 'signup-modal';
    modal.append(Object.assign(document.createElement('p'), { textContent: ARTICLE }));
    document.body.append(modal);
    expect(collectedTexts()).toEqual([]);
  });

  it('段落在 cookie-popup 裡（body 沒有命中）：仍然排除', () => {
    const popup = document.createElement('div');
    popup.className = 'cookie-popup';
    popup.append(Object.assign(document.createElement('p'), { textContent: ARTICLE }));
    document.body.append(popup);
    expect(collectedTexts()).toEqual([]);
  });
});

// 實測（2026-10-22）：首次下載時整輪逾時失敗，沒有 100% 事件，進度條卡在「正在下載翻譯模型 0%」
describe('一輪翻譯結束收起下載進度條', () => {
  let originalGetComputedStyle;
  let originalGetBoundingClientRect;
  const progress = () => ctx.pageTranslationPanel?.querySelector('.ffb-page-panel-progress');

  beforeEach(() => {
    document.body.innerHTML = '';
    originalGetComputedStyle = window.getComputedStyle;
    originalGetBoundingClientRect = HTMLElement.prototype.getBoundingClientRect;
    installPageTranslationDomMocks();
    resetPageTranslationState();
  });

  afterEach(() => {
    window.getComputedStyle = originalGetComputedStyle;
    HTMLElement.prototype.getBoundingClientRect = originalGetBoundingClientRect;
  });

  it('下載中整輪失敗：結束後收起進度條', async () => {
    ctx.__source = makeSourceParagraph('A long enough English paragraph for the page translation queue test.');
    ctxRun(`pageTranslationState.items = [{ el: __source, text: __source.textContent, pairId: 'dl-1', status: 'pending', translationNode: null, translatedText: '' }];
      pageTranslationState.total = 1; pageTranslationState.running = true;`);
    installStreamingPort({ error: '請求逾時或已取消，請稍後重試' });
    ensurePageTranslationPanel();
    renderPageTranslationDownloadProgress(11);
    expect(progress().hidden).toBe(false);

    await runPageTranslationQueue();

    expect(ctxRun('pageTranslationState.items[0].status')).toBe('error');
    expect(progress().hidden).toBe(true);
  });
});

describe('page translator render helpers', () => {
  let originalGetComputedStyle;
  let originalGetBoundingClientRect;

  beforeEach(() => {
    document.body.innerHTML = '';
    originalGetComputedStyle = window.getComputedStyle;
    originalGetBoundingClientRect = HTMLElement.prototype.getBoundingClientRect;
    installPageTranslationDomMocks();
    resetPageTranslationState();
  });

  afterEach(() => {
    window.getComputedStyle = originalGetComputedStyle;
    HTMLElement.prototype.getBoundingClientRect = originalGetBoundingClientRect;
  });

  it('formats bullet lists, ordered lists, and paragraphs into DOM nodes', () => {
    const wrapper = document.createElement('div');
    wrapper.append(...formatPageTranslationText('• 第一點\n• 第二點\n1. 步驟一\n2. 步驟二\n一般段落'));
    const html = wrapper.innerHTML;
    expect(html).toContain('<ul class="ffb-page-translation-list"><li>第一點</li><li>第二點</li></ul>');
    expect(html).toContain('<ol class="ffb-page-translation-list"><li>步驟一</li><li>步驟二</li></ol>');
    expect(html).toContain('<p>一般段落</p>');
  });

  // 2026-11-07 Mac 實測：原文 <ol> 每項單獨翻，譯文各自開新 <ol> 全部顯示 1.；「•關於」沒空白則留成段落
  it('keeps the source list number and accepts bullets without a space', () => {
    const wrapper = document.createElement('div');
    wrapper.append(...formatPageTranslationText('2. 第二項\n\n1. 甲\n3. 丙\n\n•關於這點'));
    const lists = wrapper.querySelectorAll('ol');
    expect(lists[0].getAttribute('start')).toBe('2');
    expect(lists[1].getAttribute('start')).toBeNull();
    expect(lists[1].children[1].getAttribute('value')).toBe('3');
    expect(wrapper.querySelector('ul > li').textContent).toBe('關於這點');
  });

  it('builds a loading translation block for paragraphs and list items', () => {
    const p = makeSourceParagraph('Some readable source paragraph text.');
    const block = createPageTranslationBlock({ el: p, pairId: 'blk-1' });
    expect(block.tagName).toBe('DIV');
    expect(block.classList.contains('ffb-page-translation-loading')).toBe(true);
    expect(block.dataset.ffbPairId).toBe('blk-1');
    expect(block.querySelector('.ffb-page-translation-mark')).toBeNull();

    const li = document.createElement('li');
    document.body.appendChild(li);
    expect(createPageTranslationBlock({ el: li, pairId: 'blk-2' }).tagName).toBe('LI');
  });

  it('renders a short result without a collapse toggle and a long one with it', () => {
    const p = makeSourceParagraph('Short source text used for rendering.');
    const shortItem = { el: p, pairId: 'r-short', translationNode: createPageTranslationBlock({ el: p, pairId: 'r-short' }) };
    renderPageTranslationResult(shortItem, '簡短譯文');
    expect(shortItem.translationNode.querySelector('.ffb-page-expand-btn')).toBeNull();
    expect(shortItem.translationNode.querySelector('.ffb-page-translation-mark')).toBeNull();
    expect(shortItem.translationNode.querySelector('.ffb-page-translation-text').textContent).toContain('簡短譯文');

    const longItem = { el: p, pairId: 'r-long', translationNode: createPageTranslationBlock({ el: p, pairId: 'r-long' }) };
    renderPageTranslationResult(longItem, '長'.repeat(500));
    expect(longItem.translationNode.classList.contains('ffb-page-collapsed')).toBe(true);
    expect(longItem.translationNode.querySelector('.ffb-page-expand-btn')).not.toBeNull();
  });

  it('renders an error node with a working retry button', async () => {
    const p = makeSourceParagraph('Source paragraph for the error path.');
    const item = { el: p, text: p.textContent, pairId: 'e-1', status: 'pending', translationNode: null };
    installStreamingPort({ error: '翻譯失敗' });
    await translatePageItem(item);
    expect(item.translationNode.classList.contains('ffb-page-translation-error')).toBe(true);
    expect(p.classList.contains('ffb-page-source-ready')).toBe(false);
    const retry = item.translationNode.querySelector('.ffb-page-retry');
    expect(retry).not.toBeNull();

    installStreamingPort({ chunks: ['重試後的譯文'] });
    retry.click();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(item.translatedText).toBe('重試後的譯文');
    expect(p.classList.contains('ffb-page-source-ready')).toBe(true);
  });

  it('applies source typography variables onto the translation block', () => {
    const p = makeSourceParagraph('Typography source paragraph here.');
    const block = createPageTranslationBlock({ el: p, pairId: 't-1' });
    applyPageTranslationSourceTypography(p, block);
    expect(block.style.getPropertyValue('--ffb-page-source-font-size')).toBe('16px');
    expect(block.style.getPropertyValue('--ffb-page-source-line-height')).toBe('1.72');
  });

  it('normalizes line-height values across units', () => {
    expect(normalizePageTranslationLineHeight('normal', '16px')).toBe('1.72');
    expect(normalizePageTranslationLineHeight('32px', '16px')).toBe('2');
    expect(normalizePageTranslationLineHeight('1.6', '16px')).toBe('1.6');
    expect(normalizePageTranslationLineHeight('0px', '0px')).toBe('1.72');
  });

  it('parses css colors and computes relative luminance', () => {
    expect(parsePageTranslationCssColor('transparent')).toBeNull();
    expect(parsePageTranslationCssColor('not-a-color')).toBeNull();
    expect(parsePageTranslationCssColor('rgb(255, 255, 255)')).toEqual({ r: 255, g: 255, b: 255, a: 1 });
    expect(parsePageTranslationCssColor('rgba(0, 0, 0, 0.5)')).toEqual({ r: 0, g: 0, b: 0, a: 0.5 });
    expect(parsePageTranslationCssColor('#fff')).toEqual({ r: 255, g: 255, b: 255, a: 1 });
    expect(clampPageTranslationColor(300)).toBe(255);
    expect(getPageTranslationRelativeLuminance({ r: 255, g: 255, b: 255 })).toBeCloseTo(1, 5);
    expect(getPageTranslationRelativeLuminance({ r: 0, g: 0, b: 0 })).toBeCloseTo(0, 5);
  });
});

describe('page translator request pipeline', () => {
  let originalGetComputedStyle;
  let originalGetBoundingClientRect;

  beforeEach(() => {
    document.body.innerHTML = '';
    originalGetComputedStyle = window.getComputedStyle;
    originalGetBoundingClientRect = HTMLElement.prototype.getBoundingClientRect;
    installPageTranslationDomMocks();
    resetPageTranslationState();
    chrome.runtime.id = 'mock-ext';
  });

  afterEach(() => {
    window.getComputedStyle = originalGetComputedStyle;
    HTMLElement.prototype.getBoundingClientRect = originalGetBoundingClientRect;
  });

  it('translates a single block end-to-end and renders the result', async () => {
    const p = makeSourceParagraph('Markets responded cautiously after the announcement.');
    const item = { el: p, text: p.textContent, pairId: 'single-1', status: 'pending', translationNode: null, translatedText: '' };
    installStreamingPort({ chunks: ['公告後，', '市場反應謹慎。'] });

    await translatePageItem(item);

    expect(item.status).toBe('done');
    expect(item.translatedText).toBe('公告後，市場反應謹慎。');
    expect(item.translationNode.querySelector('.ffb-page-translation-text').textContent).toContain('公告後');
    expect(p.classList.contains('ffb-page-source-translated')).toBe(true);
  });

  it('marks an item as error when the stream returns an error', async () => {
    const p = makeSourceParagraph('Another readable paragraph for errors.');
    const item = { el: p, text: p.textContent, pairId: 'err-1', status: 'pending', translationNode: null, translatedText: '' };
    installStreamingPort({ error: '翻譯服務忙線' });

    await translatePageItem(item);

    expect(item.status).toBe('error');
    expect(item.translationNode.classList.contains('ffb-page-translation-error')).toBe(true);
    expect(p.classList.contains('ffb-page-source-ready')).toBe(false);
  });

  it('translates a batch via JSON response', async () => {
    const p1 = makeSourceParagraph('Alpha paragraph with enough length here.');
    const p2 = makeSourceParagraph('Beta paragraph with enough length here.');
    const items = [
      { el: p1, text: p1.textContent, pairId: 'b-1', status: 'pending', translationNode: null, translatedText: '' },
      { el: p2, text: p2.textContent, pairId: 'b-2', status: 'pending', translationNode: null, translatedText: '' }
    ];
    installStreamingPort({ chunks: [JSON.stringify({ translations: [{ id: 1, translation: '甲段譯文' }, { id: 2, translation: '乙段譯文' }] })] });

    await translatePageBatch(items);

    expect(items.map(item => item.translatedText)).toEqual(['甲段譯文', '乙段譯文']);
    expect(items.every(item => item.status === 'done')).toBe(true);
  });

  it('falls back to per-item translation when the batch result is unparseable', async () => {
    const p1 = makeSourceParagraph('Gamma paragraph with enough length here.');
    const p2 = makeSourceParagraph('Delta paragraph with enough length here.');
    const items = [
      { el: p1, text: p1.textContent, pairId: 'f-1', status: 'pending', translationNode: null, translatedText: '' },
      { el: p2, text: p2.textContent, pairId: 'f-2', status: 'pending', translationNode: null, translatedText: '' }
    ];
    installStreamingPort({ chunks: ['這不是合法的批次 JSON'] });

    await translatePageBatch(items);

    expect(items.every(item => item.status === 'done')).toBe(true);
    expect(items.every(item => item.translatedText === '這不是合法的批次 JSON')).toBe(true);
  });

  it('clears a cancelled item back to its untranslated state', () => {
    const p = makeSourceParagraph('Cancelled paragraph long enough to qualify.');
    p.classList.add('ffb-page-source-translated');
    const node = createPageTranslationBlock({ el: p, pairId: 'c-1' });
    document.body.appendChild(node);
    const item = { el: p, pairId: 'c-1', status: 'loading', translationNode: node };

    clearCancelledPageTranslationItem(item);

    expect(item.status).toBe('cancelled');
    expect(item.translationNode).toBeNull();
    expect(p.classList.contains('ffb-page-source-translated')).toBe(false);
  });

  it('runs the full beta flow from the floating-ball entry point', async () => {
    makeSourceParagraph('First translatable paragraph that is long enough.');
    makeSourceParagraph('Second translatable paragraph that is long enough.');
    makeSourceParagraph('Third translatable paragraph that is long enough.');
    makeSourceParagraph('Fourth translatable paragraph that is long enough.');
    installStreamingPort({
      chunks: [JSON.stringify({ translations: [{ id: 1, translation: '一' }, { id: 2, translation: '二' }, { id: 3, translation: '三' }] })]
    });

    startPageTranslationBeta();
    await new Promise(resolve => setTimeout(resolve, 20));

    expect(document.querySelector('.ffb-page-translation-panel')).not.toBeNull();
    expect(document.querySelectorAll('.ffb-page-translation-block').length).toBe(4);
    expect(ctxRun('pageTranslationState.done')).toBe(4);
    expect(ctxRun('pageTranslationState.running')).toBe(false);
  });
});

describe('page translator panel + state controls', () => {
  let originalGetComputedStyle;
  let originalGetBoundingClientRect;

  beforeEach(() => {
    document.body.innerHTML = '';
    originalGetComputedStyle = window.getComputedStyle;
    originalGetBoundingClientRect = HTMLElement.prototype.getBoundingClientRect;
    installPageTranslationDomMocks();
    resetPageTranslationState();
  });

  afterEach(() => {
    window.getComputedStyle = originalGetComputedStyle;
    HTMLElement.prototype.getBoundingClientRect = originalGetBoundingClientRect;
  });

  it('creates the control panel once and reuses it', () => {
    const panel = ensurePageTranslationPanel();
    expect(panel.querySelector('.ffb-page-panel-title')).not.toBeNull();
    expect(panel.querySelectorAll('[data-mode]').length).toBe(3);
    expect(panel.querySelectorAll('.ffb-page-panel-actions button').length).toBe(4);
    expect(ensurePageTranslationPanel()).toBe(panel);
  });

  it('writes out mode and copy button labels while keeping data-mode/data-action/aria-label hooks', () => {
    const panel = ensurePageTranslationPanel();
    const modes = [...panel.querySelectorAll('.ffb-page-panel-modes [data-mode]')]
      .map(btn => [btn.dataset.mode, btn.textContent, btn.getAttribute('aria-label')]);
    expect(modes).toEqual([
      ['bilingual', '雙語', '顯示雙語'],
      ['translation', '譯文', '只看譯文'],
      ['original', '原文', '只看原文']
    ]);
    const copies = [...panel.querySelectorAll('.ffb-page-panel-actions [data-action^="copy-"]')]
      .map(btn => [btn.dataset.action, btn.textContent, btn.getAttribute('aria-label')]);
    expect(copies).toEqual([
      ['copy-translation', '複製譯文', '複製全文翻譯譯文'],
      ['copy-bilingual', '複製雙語', '複製全文翻譯雙語對照']
    ]);
  });

  it('reflects progress and toggles mode/density from panel buttons', () => {
    ensurePageTranslationPanel();
    ctxRun('pageTranslationState.done = 2; pageTranslationState.total = 5; pageTranslationState.running = true;');
    updatePageTranslationPanel();
    expect(ctx.pageTranslationPanel.querySelector('.ffb-page-panel-count').textContent).toBe('2/5');
    expect(ctx.pageTranslationPanel.querySelector('.ffb-page-panel-status').textContent).toBe('翻譯中 2/5');

    ctx.pageTranslationPanel.querySelector('[data-mode="translation"]').click();
    expect(document.documentElement.classList.contains('ffb-page-translation-mode-translation')).toBe(true);

    setPageTranslationDensity('comfortable');
    expect(document.documentElement.classList.contains('ffb-page-translation-density-comfortable')).toBe(true);
    setPageTranslationMode('original');
    expect(document.documentElement.classList.contains('ffb-page-translation-mode-original')).toBe(true);
  });

  it('stops and restores the beta session, clearing injected nodes', () => {
    ensurePageTranslationPanel();
    const block = createPageTranslationBlock({ el: makeSourceParagraph('Restored paragraph long enough here.'), pairId: 's-1' });
    document.body.appendChild(block);

    stopPageTranslationBeta();
    expect(ctxRun('pageTranslationState.stopped')).toBe(true);

    restorePageTranslationBeta();
    expect(document.querySelectorAll('.ffb-page-translation-block').length).toBe(0);
    expect(ctx.pageTranslationPanel).toBeNull();
    expect(ctxRun('pageTranslationState.activated')).toBe(false);
  });

  it('reports completed items and copies translated text', async () => {
    ensurePageTranslationPanel();
    ctxRun(`pageTranslationState.items = [
      { text: 'A', translatedText: '甲' },
      { text: 'B', translatedText: '乙' },
      { text: 'C', translatedText: '' }
    ];`);
    expect(hasPageCompleted()).toBe(true);
    expect(getCompletedPageTranslationItems(ctxRun('pageTranslationState.items')).length).toBe(2);

    await copyPageTranslationText('translation', ctx.pageTranslationPanel.querySelector('[data-action="copy-translation"]'));
    // 不論複製成功或在 jsdom 走 fallback 失敗，面板狀態都會被更新
    expect(ctx.pageTranslationPanel.querySelector('.ffb-page-panel-status').textContent.length).toBeGreaterThan(0);

    function hasPageCompleted() {
      return hasCompletedPageTranslationItems(ctxRun('pageTranslationState.items'));
    }
  });

  it('throws from clipboard fallback when execCommand is unavailable', async () => {
    const originalClipboard = navigator.clipboard;
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
    const originalExec = document.execCommand;
    document.execCommand = undefined;

    await expect(writePageTranslationClipboardText('內容')).rejects.toThrow('COPY_FAILED');

    document.execCommand = originalExec;
    Object.defineProperty(navigator, 'clipboard', { value: originalClipboard, configurable: true });
  });

  it('toggles collapse state on a translation block', () => {
    const block = document.createElement('div');
    const button = document.createElement('button');
    togglePageTranslationCollapse(block, button);
    expect(block.classList.contains('ffb-page-collapsed')).toBe(true);
    expect(button.textContent).toBe('⌄');
    togglePageTranslationCollapse(block, button);
    expect(block.classList.contains('ffb-page-collapsed')).toBe(false);
    expect(button.textContent).toBe('⌃');
  });

  it('binds scroll, selection, and navigation watchers once', () => {
    bindPageTranslationScrollWatcher();
    bindPageTranslationScrollWatcher();
    expect(ctxRun('pageTranslationState.scrollBound')).toBe(true);

    bindPageTranslationSelectionWatcher();
    expect(ctxRun('pageTranslationState.selectionBound')).toBe(true);

    bindPageTranslationNavigationWatcher();
    expect(ctxRun('pageTranslationNavigationBound')).toBe(true);
  });

  it('activates pair highlighting and locates the source paragraph', () => {
    ctxRun(`document.body.innerHTML = '<p id="pair-src" data-ffb-pair-id="pp-1">來源</p><div id="pair-tr" data-ffb-pair-id="pp-1">譯文</div>';
      pageTranslationPairs.set('pp-1', {
        sourceEl: document.getElementById('pair-src'),
        translationEl: document.getElementById('pair-tr'),
        sourceText: '來源', translatedText: '譯文'
      });
      document.getElementById('pair-src').scrollIntoView = function () {};`);

    setActivePageTranslationPair('pp-1');
    expect(document.getElementById('pair-src').classList.contains('ffb-pair-active')).toBe(true);
    expect(document.getElementById('pair-tr').classList.contains('ffb-pair-active')).toBe(true);

    const found = findPageTranslationPairElement(document.getElementById('pair-tr').firstChild || document.getElementById('pair-tr'));
    expect(found?.dataset.ffbPairId).toBe('pp-1');

    handlePageTranslationAction('locate-source', 'pp-1');
    expect(locatePageTranslationSource('pp-1')).toBe(true);

    clearActivePageTranslationPair();
    expect(document.querySelectorAll('.ffb-pair-active').length).toBe(0);
  });

  it('shows the empty state when no translatable blocks are present', () => {
    startPageTranslationBeta();
    expect(ctx.pageTranslationPanel.querySelector('.ffb-page-panel-status').textContent).toBe('目前沒有新段落');
    expect(ctxRun('pageTranslationState.activated')).toBe(true);
    expect(ctxRun('pageTranslationState.running')).toBe(false);
  });

  it('tracks model selection and request usage in state', () => {
    setPageTranslationModel('gemini-3');
    expect(getPageTranslationModel()).toBe('gemini-3');

    ctxRun('pageTranslationState.usage = createPageTranslationUsageSummary(3);');
    recordPageTranslationRequest('batch');
    recordPageTranslationRequest('fallback');
    recordPageTranslationRequest('single');
    expect(ctxRun('pageTranslationState.usage.requests')).toBe(3);
    expect(ctxRun('pageTranslationState.usage.batchRequests')).toBe(1);
    expect(ctxRun('pageTranslationState.usage.fallbackRequests')).toBe(1);
    expect(ctxRun('pageTranslationState.usage.singleRequests')).toBe(1);
  });
});

describe('single-paragraph translate — block finder (v1.9.7)', () => {
  let originalGetComputedStyle;
  let originalGetBoundingClientRect;

  beforeEach(() => {
    document.body.innerHTML = '';
    Object.defineProperty(window, 'innerHeight', { value: 900, configurable: true });
    originalGetComputedStyle = window.getComputedStyle;
    originalGetBoundingClientRect = HTMLElement.prototype.getBoundingClientRect;
    window.getComputedStyle = jest.fn(() => ({
      display: 'block', visibility: 'visible', opacity: '1',
      fontSize: '16px', lineHeight: 'normal', backgroundColor: 'rgba(0,0,0,0)'
    }));
    HTMLElement.prototype.getBoundingClientRect = function () {
      return { width: 360, height: 28, top: 20, bottom: 48, left: 0, right: 360 };
    };
  });

  afterEach(() => {
    window.getComputedStyle = originalGetComputedStyle;
    HTMLElement.prototype.getBoundingClientRect = originalGetBoundingClientRect;
  });

  it('walks up from an inner node to the nearest translatable block', () => {
    document.body.innerHTML = '<p><span id="inner">This is a sufficiently long paragraph.</span></p>';
    const block = findSinglePageTranslatableBlock(document.getElementById('inner'));
    expect(block).not.toBeNull();
    expect(block.tagName).toBe('P');
  });

  it('accepts a text node by resolving to its parent element', () => {
    document.body.innerHTML = '<p id="p">This is a sufficiently long paragraph.</p>';
    const textNode = document.getElementById('p').firstChild;
    expect(findSinglePageTranslatableBlock(textNode)?.tagName).toBe('P');
  });

  it('ignores our own UI and non-translatable / too-short blocks', () => {
    document.body.innerHTML = `
      <div class="ffb-page-translation-panel"><p id="ours">面板內的長段落內容測試測試測試測試測試</p></div>
      <p id="short">短</p>
      <div id="bare">no block ancestor here</div>`;
    expect(findSinglePageTranslatableBlock(document.getElementById('ours'))).toBeNull();
    expect(findSinglePageTranslatableBlock(document.getElementById('short'))).toBeNull();
    expect(findSinglePageTranslatableBlock(document.getElementById('bare'))).toBeNull();
    expect(findSinglePageTranslatableBlock(null)).toBeNull();
  });
});

describe('single-paragraph translate — context digest (v1.9.7 / Phase C)', () => {
  let origCS, origRect;
  beforeEach(() => {
    document.body.innerHTML = '';
    Object.defineProperty(window, 'innerHeight', { value: 900, configurable: true });
    origCS = window.getComputedStyle;
    origRect = HTMLElement.prototype.getBoundingClientRect;
    window.getComputedStyle = jest.fn(() => ({ display: 'block', visibility: 'visible', opacity: '1', fontSize: '16px', lineHeight: 'normal', backgroundColor: 'rgba(0,0,0,0)' }));
    HTMLElement.prototype.getBoundingClientRect = function () { return { width: 360, height: 28, top: 20, bottom: 48, left: 0, right: 360 }; };
  });
  afterEach(() => { window.getComputedStyle = origCS; HTMLElement.prototype.getBoundingClientRect = origRect; });

  it('pulls Before/After neighbour text from the DOM, not the sparse items queue', () => {
    document.body.innerHTML = `
      <article>
        <p id="p1">First paragraph with enough length to qualify here.</p>
        <p id="p2">Second paragraph that we will translate on its own.</p>
        <p id="p3">Third paragraph with enough length to qualify here.</p>
      </article>`;
    const item = { el: document.getElementById('p2'), text: 'Second paragraph that we will translate on its own.' };
    const context = buildSinglePageContext(item);
    expect(context).toContain('Before:');
    expect(context).toContain('After:');
    expect(context).toContain('First paragraph');
    expect(context).toContain('Third paragraph');
  });
});

// ── 半接線接線完工：三個 collector 之前零 production caller ────────────
// collectOpenShadowDomTranslationBlocks / collectEmbeddedFrameTranslationTargets /
// collectSvgTextTranslationTargets 原本只有測試在呼叫，全文翻譯流程完全沒接。
// 這段鎖的是「呼叫端真的會呼叫它」與「結果真的被使用者看得到」。
describe('page translator collection wiring (半接線接線完工)', () => {
  let origCS, origRect;

  beforeEach(() => {
    document.body.innerHTML = '';
    origCS = window.getComputedStyle;
    origRect = HTMLElement.prototype.getBoundingClientRect;
    installPageTranslationDomMocks();
    resetPageTranslationState();
  });

  afterEach(() => {
    restorePageTranslationBeta();
    window.getComputedStyle = origCS;
    HTMLElement.prototype.getBoundingClientRect = origRect;
  });

  function attachShadowArticle(hostId, html) {
    const host = document.getElementById(hostId);
    host.attachShadow({ mode: 'open' });
    host.shadowRoot.innerHTML = html;
    return host;
  }

  it('Shadow DOM 內文只被收集成回報目標，不進翻譯佇列', () => {
    document.body.innerHTML = `
      <main>
        <p>Supply planners reduced allocation risk after volatility increased sharply.</p>
        <custom-card id="host"></custom-card>
      </main>`;
    attachShadowArticle('host', '<article><p>Inventory planning inside a web component needs its own review.</p></article>');

    const targets = collectEmbeddedTranslationTargets();

    expect(collectVisibleTranslatableBlocks()).toHaveLength(1);
    expect(targets.shadowBlocks.map(block => block.text)).toEqual([
      'Inventory planning inside a web component needs its own review.'
    ]);
    expect(targets.shadowBlocks[0].host.id).toBe('host');
  });

  it('startPageTranslationBeta 不把譯文塞進 shadow root，只在面板提示', async () => {
    document.body.innerHTML = `
      <main>
        <p>Supply planners reduced allocation risk after volatility increased sharply.</p>
        <custom-card id="host"></custom-card>
      </main>`;
    const host = attachShadowArticle('host', '<article><p>Inventory planning inside a web component needs its own review.</p></article>');
    installStreamingPort({ chunks: ['譯文'] });

    startPageTranslationBeta();
    await new Promise(resolve => setTimeout(resolve, 0));

    // shadow root 吃不到 content.css，塞進去只會是沒樣式的裸文字 → 一律不塞
    expect(host.shadowRoot.querySelector('.ffb-page-translation-block')).toBeNull();
    expect(host.shadowRoot.querySelector('p').classList.contains('ffb-page-source-translated')).toBe(false);
    expect(ctxRun('pageTranslationState.total')).toBe(1); // 只有 light DOM 那一段

    const embedded = document.querySelector('.ffb-page-translation-panel .ffb-page-embedded-summary');
    expect(embedded.hidden).toBe(false);
    expect(embedded.textContent).toContain('web component 內文 1 段');
  });

  it('只有 shadow root 存在、內文讀不出東西時不多嘴', () => {
    document.body.innerHTML = `
      <main>
        <p>Supply planners reduced allocation risk after volatility increased sharply.</p>
        <custom-card id="host"></custom-card>
      </main>`;
    attachShadowArticle('host', '<div><button type="button">Expand</button></div>');
    installStreamingPort({ chunks: ['譯文'] });

    startPageTranslationBeta();

    expect(document.querySelector('.ffb-page-translation-panel .ffb-page-embedded-summary').hidden).toBe(true);
  });

  it('startPageTranslationBeta 收集 iframe / SVG 目標，並在面板上顯示得出來', () => {
    document.body.innerHTML = `
      <main>
        <p>Supply planners reduced allocation risk after volatility increased sharply.</p>
        <iframe title="same origin chart" src="/chart.html"></iframe>
        <iframe title="unsupported widget" src="chrome://extensions"></iframe>
        <svg><text>Revenue</text></svg>
      </main>`;
    installStreamingPort({ chunks: ['譯文'] });

    startPageTranslationBeta();

    const targets = ctxRun('pageTranslationState.embeddedTargets');
    expect(targets.frames.map(frame => frame.status)).toEqual(['ready', 'blocked']);
    expect(targets.svgTexts.map(target => target.text)).toEqual(['Revenue']);

    // 只存在 state 不算接線：面板那一行必須真的看得到（hidden 被拿掉且有文字）
    const embedded = document.querySelector('.ffb-page-translation-panel .ffb-page-embedded-summary');
    expect(embedded).not.toBeNull();
    expect(embedded.hidden).toBe(false);
    expect(embedded.textContent).toContain('嵌入框架 2 個（1 個讀不到）');
    expect(embedded.textContent).toContain('圖表文字 1 段');
  });

  it('沒有嵌入內容時面板那一行維持隱藏，不多嘴', () => {
    document.body.innerHTML = '<main><p>Supply planners reduced allocation risk after volatility increased sharply.</p></main>';
    installStreamingPort({ chunks: ['譯文'] });

    startPageTranslationBeta();

    const embedded = document.querySelector('.ffb-page-translation-panel .ffb-page-embedded-summary');
    expect(embedded.hidden).toBe(true);
    expect(embedded.textContent).toBe('');
  });

  it('collectEmbeddedTranslationTargets 回傳 frames / svgTexts / shadowBlocks 三組結果', () => {
    document.body.innerHTML = `
      <main>
        <iframe title="cross origin chart" src="https://charts.example.com/embed"></iframe>
        <svg><title>Quarterly profit</title></svg>
        <custom-card id="host"></custom-card>
      </main>`;
    attachShadowArticle('host', '<article><p>Inventory planning inside a web component needs its own review.</p></article>');

    const targets = collectEmbeddedTranslationTargets(document, { currentOrigin: 'http://localhost' });

    expect(targets.frames).toEqual([expect.objectContaining({ bridgeMode: 'frame-script' })]);
    expect(targets.svgTexts).toEqual([expect.objectContaining({ text: 'Quarterly profit', kind: 'title' })]);
    expect(targets.shadowBlocks).toEqual([expect.objectContaining({ source: 'open-shadow-dom' })]);
  });
});

// 半接線接線完工：buildPageLearningSummary 之前零 production caller，
// 算得出摘要卻沒有任何 UI 顯示位置。
describe('page learning summary wiring (半接線接線完工)', () => {
  let origCS, origRect;

  beforeEach(() => {
    document.body.innerHTML = '';
    origCS = window.getComputedStyle;
    origRect = HTMLElement.prototype.getBoundingClientRect;
    installPageTranslationDomMocks();
    resetPageTranslationState();
  });

  afterEach(() => {
    restorePageTranslationBeta();
    window.getComputedStyle = origCS;
    HTMLElement.prototype.getBoundingClientRect = origRect;
  });

  function learningEl() {
    return document.querySelector('.ffb-page-translation-panel .ffb-page-learning-summary');
  }

  it('翻譯完成後在面板長出可見的學習摘要（關鍵句 ＋ 生字）', async () => {
    document.body.innerHTML = `
      <main>
        <p>Supply planners reduced allocation risk after volatility increased sharply.</p>
      </main>`;
    installStreamingPort({
      chunks: ['Allocation planning improved after repeated scenario reviews. Regional teams rebuilt allocation buffers.']
    });

    startPageTranslationBeta();
    await new Promise(resolve => setTimeout(resolve, 0));

    const learning = learningEl();
    expect(learning).not.toBeNull();
    expect(learning.hidden).toBe(false);
    expect(learning.querySelector('.ffb-page-learning-title').textContent).toBe('本頁重點（已譯 1 段）');
    expect([...learning.querySelectorAll('.ffb-page-learning-sentences li')].map(li => li.textContent)).toEqual([
      'Allocation planning improved after repeated scenario reviews.',
      'Regional teams rebuilt allocation buffers.'
    ]);
    // 生字取原文（2026-11-24 起）：原文的詞要出現，只在譯文裡的 buffers 不該出現
    const vocabText = learning.querySelector('.ffb-page-learning-vocab').textContent;
    expect(vocabText).toContain('allocation ×1');
    expect(vocabText).toContain('volatility ×1');
    expect(vocabText).not.toContain('buffers');
  });

  it('還沒有任何譯文時摘要維持隱藏', () => {
    document.body.innerHTML = '<main><p>Supply planners reduced allocation risk after volatility increased sharply.</p></main>';
    installStreamingPort({ chunks: ['譯文'] });

    startPageTranslationBeta();

    expect(learningEl().hidden).toBe(true);
    expect(learningEl().textContent).toBe('');
  });

  it('摘要內容一律走 ffbEl 建 DOM，頁面塞標籤不會變成節點', async () => {
    document.body.innerHTML = '<main><p>Supply planners reduced allocation risk after volatility increased sharply.</p></main>';
    installStreamingPort({
      chunks: ['<img src=x onerror=alert(1)> allocation scenarios were reviewed again by the team.']
    });

    startPageTranslationBeta();
    await new Promise(resolve => setTimeout(resolve, 0));

    const learning = learningEl();
    expect(learning.hidden).toBe(false);
    expect(learning.querySelector('img')).toBeNull();
    expect(learning.textContent).toContain('<img src=x onerror=alert(1)>');
  });

  it('翻譯進行中不先亮摘要，跑完才出現', async () => {
    document.body.innerHTML = '<main><p>Supply planners reduced allocation risk after volatility increased sharply.</p></main>';
    installStreamingPort({ chunks: ['Allocation planning improved after repeated scenario reviews.'] });

    startPageTranslationBeta();
    expect(ctxRun('pageTranslationState.running')).toBe(true);
    expect(learningEl().hidden).toBe(true);

    await new Promise(resolve => setTimeout(resolve, 0));

    expect(ctxRun('pageTranslationState.running')).toBe(false);
    expect(learningEl().hidden).toBe(false);
  });
});
