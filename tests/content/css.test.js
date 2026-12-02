const fs = require('fs');
const path = require('path');

describe('content CSS UI safeguards', () => {
  let css;

  beforeAll(() => {
    css = fs.readFileSync(path.join(__dirname, '../../content.css'), 'utf8');
  });

  it('keeps the result card responsive on narrow viewports', () => {
    expect(css).toContain('width:                 min(500px, calc(100vw - 16px)) !important;');
  });

  it('keeps keyboard focus states visible for compact icon controls', () => {
    expect(css).toContain('.g-icon-btn:focus-visible');
    expect(css).toContain('.g-speak-btn:focus-visible');
    expect(css).toContain('.g-vocab-save-btn:focus-visible');
    expect(css).toContain('.g-retry-btn:focus-visible');
    expect(css).toContain('.g-rc-model-select:focus-visible');
    expect(css).toContain('.g-btn:focus-visible');
    expect(css).toContain('.g-opt-copy-btn:focus-visible');
    expect(css).toContain('.ffb-page-panel-actions button:focus-visible');
    expect(css).toContain('.g-obs-confirm-btn:focus-visible');
  });

  it('styles the builtin-model download progress bar', () => {
    expect(css).toContain('.ffb-page-panel-progress');
    expect(css).toContain('.ffb-page-panel-progress-bar');
  });

  it('keeps the result card model switcher styled in the card footer', () => {
    expect(css).toContain('.g-rc-footer');
    expect(css).toContain('.g-rc-model-select');
    expect(css).toContain('flex: 0 1 142px !important;');
  });

  it('keeps the source editor hidden until opened and its controls focus-visible', () => {
    expect(css).toMatch(/\.g-rc-source\s*{[^}]*display:\s*none !important;/);
    expect(css).toMatch(/\.g-rc-source\.g-rc-source-open\s*{[^}]*display:\s*block !important;/);
    expect(css).toContain('.g-rc-source-input:focus-visible');
    expect(css).toContain('.g-rc-edit-source:focus-visible');
  });

  it('shows the card footer only while the card is in query mode', () => {
    expect(css).toMatch(/\.g-rc-footer\s*{[^}]*display:\s*none !important;/);
    expect(css).toMatch(/#gemini-result-card\.g-rc-query-mode \.g-rc-footer\s*{[^}]*display:\s*flex !important;/);
  });

  it('keeps the pinned status line inside the result-card header', () => {
    expect(css).toContain('.g-rc-header::after');
    expect(css).toContain('#gemini-result-card.g-pinned .g-rc-header::after');
  });

  it('hides the autosave-bar bottom border until it is shown (no leaked green line)', () => {
    // 收合狀態 border 寬度必須是 0，避免 max-height:0 時漏出一條綠線
    expect(css).toContain('border-bottom:   0 solid var(--ffb-lime-6) !important;');
    // 只有 .show 時才補回 1px 分隔線
    expect(css).toMatch(/\.g-autosave-bar\.show\s*{[^}]*border-bottom-width:\s*1px\s*!important;/);
  });

  it('respects reduced motion preferences for injected UI', () => {
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
    expect(css).toContain('animation: none !important;');
    expect(css).toContain('transition: none !important;');
  });

  it('lets the result card header wrap cleanly on small viewports', () => {
    expect(css).toContain('@media (max-width: 560px)');
    expect(css).toContain('flex-wrap: wrap !important;');
  });

  it('keeps page translation progress notes hidden from users', () => {
    expect(css).toMatch(/\.ffb-page-panel-status\s*{[^}]*display:\s*none\s*!important;/);
  });

  it('keeps embedded content detector notes available in the page translation panel', () => {
    expect(css).toContain('.ffb-page-embedded-summary');
    expect(css).toMatch(/\.ffb-page-embedded-summary\[hidden\]\s*{[^}]*display:\s*none\s*!important;/);
  });

  it('keeps local usage summary available in the page translation panel', () => {
    expect(css).toContain('.ffb-page-usage-summary');
    expect(css).toMatch(/\.ffb-page-usage-summary\[hidden\]\s*{[^}]*display:\s*none\s*!important;/);
  });

  it('keeps page translation text one step smaller without prefix markers', () => {
    expect(css).toContain('--ffb-page-translation-font-size: clamp(11px, calc(var(--ffb-page-source-font-size, 14px) - 1px), 15px)');
    expect(css).toMatch(/\.ffb-page-translation-block::before\s*{[^}]*content:\s*none\s*!important;/);
    expect(css).toMatch(/\.ffb-page-translation-text\s*{[^}]*padding-left:\s*0\s*!important;/);
    expect(css).toMatch(/\.ffb-page-translation-block\s*{[^}]*box-shadow:\s*none\s*!important;/);
  });

  it('stops half-hiding the floating ball where hover cannot reveal it', () => {
    // QA-P1-003：半藏靠 :hover 才會滑回來，觸控／窄螢幕沒有 hover，
    // 主球與三顆選單鈕就永遠被右緣裁掉（實測 375px 溢出 24px / 15.4px）
    expect(css).toMatch(
      /@media \(hover: none\), \(max-width: 480px\) \{\s*#fanfanba-floating\.ffb-side-right,\s*#fanfanba-floating\.ffb-side-left \{\s*transform: translateX\(0\) !important;/
    );
  });

  it('keeps the page learning summary visible (not just present) in the panel', () => {
    // QA-P1-001 教訓：建出來 ≠ 看得見。預設 display 必須是 block，只有 [hidden] 才收起來
    expect(css).toMatch(/\.ffb-page-learning-summary \{[^}]*display: block !important;/);
    expect(css).toMatch(/\.ffb-page-learning-summary\[hidden\] \{[^}]*display: none !important;/);
    expect(css).toContain('.ffb-page-learning-sentences');
    expect(css).toContain('.ffb-page-learning-vocab');
  });

  it('keeps the vocabulary highlight toggle styled as an on/off floating action', () => {
    expect(css).toContain('#fanfanba-floating.ffb-vocab-highlight-on [data-action="vocab-highlight"]');
  });

  it('keeps floating menu items stacked and centred so extra buttons add no width', () => {
    // QA-P1-003 同型風險：浮球加第四顆鈕不得讓 375px 重新溢出。
    // 選單群組絕對定位並水平置中於主球，寬度由固定 30px 的按鈕決定，加鈕只長高不長寬。
    expect(css).toMatch(
      /\.ffb-ball-menu-top,\s*\.ffb-ball-menu-bottom \{[^}]*left: 50% !important;[^}]*transform: translateX\(-50%\) !important;/
    );
    expect(css).toMatch(/\.ffb-ball-menu-group \{[^}]*flex-direction: column !important;/);
    expect(css).toMatch(/\.ffb-ball-item \{[^}]*width: 30px !important;/);
    // 選單本體不得裁切溢出的群組，否則多出來的按鈕會被切掉
    expect(css).not.toMatch(/\.ffb-ball-menu \{[^}]*overflow:\s*hidden/);
  });

  it('keeps the vocabulary panel search on its own full-width row and collapsed menus truly hidden', () => {
    // 舊版搜尋欄跟八顆篩選鈕擠同一列（grid minmax(0,1fr) auto），24 筆時只剩 22px 寬
    expect(css).not.toMatch(/\.g-vocab-panel-toolbar \{[^}]*grid-template-columns/);
    expect(css).toMatch(/\.g-vocab-search \{[^}]*width: 100% !important;/);
    expect(css).toMatch(/\.g-vocab-stats \{[^}]*grid-template-columns: repeat\(3, minmax\(0, 1fr\)\) !important;/);
    // .g-vocab-menu 設了 display:flex !important，沒有這條 [hidden] 會失效、收合的選單照樣露出來
    expect(css).toMatch(/\.g-vocab-menu\[hidden\] \{[^}]*display: none !important;/);
  });

  it('caps the borrowed result card at the viewport height and lets the vocabulary list shrink instead', () => {
    // 2026-12-02 實測：切到單字本分頁後卡片 682px，1280x700 時底部超出視窗 256px、清單捲不到底
    // 清單上限由 JS 依視窗量好寫上；CSS 只留保險，且掛在 JS 切換的 class 上
    expect(css).toMatch(/#gemini-result-card\.g-rc-library \{[^}]*max-height: calc\(100vh - 16px\) !important;/);
    expect(css).toMatch(/#gemini-result-card\.g-rc-library > \.g-rc-body \{[^}]*min-height: 0 !important;[^}]*overflow-y: auto !important;/);
  });

  it('keeps 5,000-row vocabulary lists cheap to restyle and lay out', () => {
    // 2026-12-02 實測：:has() 判定加上 flex 鏈讓 5,000 筆的「切狀態」從 1.1 秒變 4.9 秒
    expect(css.replace(/\/\*[\s\S]*?\*\//g, '')).not.toContain(':has(');
    // content-visibility:auto 實測反而更糟：捲到底再點第一列時，清單攔下點擊（e2e 逾時），切狀態 2.4–11.5 秒
    expect(css).not.toMatch(/\.g-vocab-panel-item \{[^}]*content-visibility/);
  });

  it('styles the library tabs and review card with visible focus and reduced-motion fallbacks', () => {
    expect(css).toContain('.g-floating-tab[aria-selected="true"]');
    expect(css).toContain('.g-floating-tab:focus-visible');
    expect(css).toContain('.g-review-card:focus-visible');
    expect(css).toContain('.g-review-grade:focus-visible');
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*#gemini-result-card \.g-review-card,\s*#gemini-result-card \.g-review-back,\s*#gemini-result-card \.g-review-progress-bar \{\s*animation: none !important;\s*transition: none !important;/);
    // 中繼畫面拿掉後，它的樣式一起移除
    expect(css).not.toContain('.g-floating-library-item');
  });

  it('does not inject the removed paragraph hover translate button', () => {
    expect(css).not.toContain('.ffb-single-translate-btn');
  });

  // 深色網頁會把譯文字換成白色；錯誤區塊與重試鈕的底色若寫死成淺色，就會白字配淺底
  it('lets the in-page error block and retry button follow the page contrast theme', () => {
    expect(css).toMatch(/\.ffb-page-translation-error \{[^}]*background: var\(--ffb-page-translation-error-bg,/);
    expect(css).toMatch(/\.ffb-page-retry \{[^}]*background: var\(--ffb-page-translation-action-bg,/);
    expect(css).toMatch(/\.ffb-page-retry \{[^}]*color: var\(--ffb-page-translation-action-color,/);
  });

  describe('深色模式區塊', () => {
    const ROOTS = ['#gemini-ai-toolbar', '#gemini-result-card', '#fanfanba-floating', '.g-vocab-highlight-tip', '.ffb-page-translation-panel'];
    let dark;

    beforeAll(() => {
      const start = css.indexOf('@media (prefers-color-scheme: dark)');
      expect(start).toBeGreaterThan(-1);
      // 以大括號配對取出整個 @media 區塊內容
      let depth = 0;
      let end = start;
      for (let i = css.indexOf('{', start); i < css.length; i++) {
        if (css[i] === '{') depth++;
        if (css[i] === '}' && --depth === 0) { end = i; break; }
      }
      dark = css.slice(css.indexOf('{', start) + 1, end).replace(/\/\*[\s\S]*?\*\//g, '');
    });

    const rules = () => [...dark.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(m => ({ selectors: m[1].split(',').map(x => x.trim()), body: m[2] }));

    it('只作用在翻翻吧自己的元件，不碰頁面 :root／html／body', () => {
      const selectors = rules().flatMap(rule => rule.selectors);
      // 深色只換 token：5 個根節點都要在這裡重新定義全部色階
      const tokenRule = rules().find(rule => /--ffb-olive-1:/.test(rule.body));
      expect(tokenRule.selectors).toEqual(ROOTS);
      expect(tokenRule.body.match(/--ffb-(olive|lime|blue|red|amber|violet)-\d+:/g)).toHaveLength(72);
      const outside = selectors.filter(selector => !ROOTS.some(root => selector.startsWith(root)));
      expect(outside).toEqual([]);
      expect(dark).not.toMatch(/(^|[\s,}]):root\b|(^|[\s,}])(html|body)\b/);
    });

    it('不新增動畫或轉場（系統要求減少動態效果時不受影響）', () => {
      expect(dark).not.toMatch(/\b(animation|transition)\s*:/);
    });

    it('每條宣告都帶 !important，宿主頁面蓋不過去', () => {
      const declarations = rules().flatMap(rule => rule.body.split(';').map(x => x.trim()).filter(Boolean));
      const missing = declarations.filter(decl => !decl.startsWith('--') && !decl.endsWith('!important'));
      expect(missing).toEqual([]);
    });
  });
});
