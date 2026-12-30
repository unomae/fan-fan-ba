const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { createVocabularyStoreResponder } = require('./vocab-store-responder');

function runContentScript(file, context) {
  const source = fs.readFileSync(path.join(__dirname, '../../', file), 'utf8');
  vm.runInContext(source, context, { filename: file });
}

function createContentContext() {
  document.body.innerHTML = '<main id="page-content">Page content</main>';
  const localStore = {};
  const clipboardWriteText = jest.fn(async () => {});

  const context = vm.createContext({
    window,
    document,
    location,
    navigator: {
      ...navigator,
      clipboard: {
        writeText: clipboardWriteText
      }
    },
    chrome,
    console,
    Date,
    NodeFilter,
    setTimeout,
    clearTimeout,
    requestAnimationFrame: cb => cb(),
    targetLanguage: 'zh-TW',
    obsidianSaving: false,
    getWeekLabel: () => '2026-W22',
    hideAutoSaveToast: jest.fn(),
    FanFanBaModels: {
      DEFAULT_MODEL: 'gemini-3',
      MODEL_NAME_MAP: {},
      MODELS: [{ id: 'gemini-3', name: 'Gemini 3' }],
      normalizeModel: model => model || 'gemini-3',
      normalizeLanguage: value => value || 'zh-TW',
      normalizeExplanationLanguage: value => value || 'target',
      normalizeTtsLanguageMode: value => value || 'auto'
    },
    setPageTranslationModel: jest.fn(),
    hideToolbar: jest.fn(),
    hideResultCard: jest.fn()
  });

  context.chrome.storage.local.get = jest.fn(async key => {
    if (typeof key === 'string') return { [key]: localStore[key] };
    return { ...localStore };
  });
  context.chrome.storage.local.set = jest.fn(async values => {
    Object.assign(localStore, values);
  });
  context.chrome.storage.sync.get = jest.fn(async () => ({}));
  // A1'''：單字本操作走 VOCABULARY_STORE 訊息，用忠實回應者模擬 background store
  context.chrome.runtime.sendMessage = jest.fn(createVocabularyStoreResponder(localStore));
  context.globalThis = context;
  return { context, localStore, clipboardWriteText };
}

describe('floating ball menu behavior', () => {
  let context;

  beforeEach(() => {
    jest.resetModules();
    chrome.runtime.openOptionsPage.mockClear();
    ({ context } = createContentContext());
    runContentScript('content/site-policy.js', context);
    runContentScript('content/state.js', context);
    runContentScript('content/dom.js', context);
    runContentScript('content/floating-ball.js', context);
    runContentScript('content/main.js', context);
  });

  it('collapses the floating menu when clicking page content', () => {
    const floatingBall = document.getElementById('fanfanba-floating');
    floatingBall.classList.add('ffb-menu-open');

    document
      .getElementById('page-content')
      .dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true }));

    expect(floatingBall.classList.contains('ffb-menu-open')).toBe(false);
  });

  it('opens the floating menu only from the main ball hover target', () => {
    const floatingBall = document.getElementById('fanfanba-floating');

    floatingBall.dispatchEvent(new window.MouseEvent('mouseenter'));
    expect(floatingBall.classList.contains('ffb-menu-open')).toBe(false);

    floatingBall
      .querySelector('.ffb-ball-main')
      .dispatchEvent(new window.MouseEvent('mouseenter'));

    expect(floatingBall.classList.contains('ffb-menu-open')).toBe(true);
  });

  it('keeps floating actions minimal without an inline model select', () => {
    const floatingBall = document.getElementById('fanfanba-floating');

    expect(floatingBall.querySelector('.ffb-page-model-select')).toBeNull();
    // 單字高亮開關接線後：上組＝收藏 / 紀錄＋單字高亮，下組＝全文翻譯＋設定
    expect(floatingBall.querySelectorAll('.ffb-ball-item')).toHaveLength(4);
    expect(floatingBall.querySelectorAll('.ffb-ball-menu-top .ffb-ball-item')).toHaveLength(2);
    expect(floatingBall.querySelectorAll('.ffb-ball-menu-bottom .ffb-ball-item')).toHaveLength(2);
    expect(floatingBall.querySelector('[data-action="library"] svg')).not.toBeNull();
    expect(floatingBall.querySelector('.ffb-pause-x')).not.toBeNull();
    expect(floatingBall.querySelector('[data-action="page-translate"] .ffb-translate-icon')).not.toBeNull();
    expect(floatingBall.querySelector('[data-action="settings"] .ffb-settings-icon')).not.toBeNull();
  });

  it('uses one custom tooltip source instead of native browser titles for floating actions', () => {
    const floatingBall = document.getElementById('fanfanba-floating');
    const pauseButton = floatingBall.querySelector('[data-action="pause"]');
    const pageTranslateButton = floatingBall.querySelector('[data-action="page-translate"]');

    expect(pauseButton.getAttribute('title')).toBeNull();
    expect(pauseButton.dataset.tooltip).toBe('在此網站停用');
    expect(pauseButton.getAttribute('aria-label')).toBe('在此網站停用');
    expect(pageTranslateButton.getAttribute('title')).toBeNull();
    expect(pageTranslateButton.dataset.tooltip).toBe('全文翻譯 Beta');
  });

  it('opens the extension settings from the floating settings action', () => {
    const floatingBall = document.getElementById('fanfanba-floating');
    floatingBall.classList.add('ffb-menu-open');

    floatingBall.querySelector('[data-action="settings"]').click();

    expect(context.chrome.runtime.sendMessage).toHaveBeenCalledWith({ type: 'OPEN_OPTIONS' });
    expect(floatingBall.classList.contains('ffb-menu-open')).toBe(false);
  });
});

// 收藏面板完整載入清單（含複習卡元件），與 manifest 的載入順序一致
const LIBRARY_SCRIPTS = ['content/site-policy.js', 'content/state.js', 'content/dom.js', 'content/utils.js',
  'content/vocabulary.js', 'content/result-card.js', 'content/vocabulary-review-card.js', 'content/floating-ball.js'];

async function settleLibrary() {
  for (let i = 0; i < 30; i += 1) await Promise.resolve();
}

describe('floating library panel', () => {
  function mountLibrary(vocabulary) {
    const setup = createContentContext();
    if (vocabulary) setup.localStore.fanFanBaVocabularyItems = vocabulary;
    LIBRARY_SCRIPTS.forEach(file => runContentScript(file, setup.context));
    return setup;
  }
  const clickLibrary = () => document.getElementById('fanfanba-floating').querySelector('[data-action="library"]').click();
  const selectedTab = () => document.querySelector('.g-floating-tab[aria-selected="true"]')?.dataset.libraryAction;
  const DUE = { id: 'en:due', word: 'due', lang: 'en', status: 'learning', createdAt: '2026-05-20T00:00:00.000Z', nextReviewAt: '2020-01-01T00:00:00.000Z' };
  const LATER = { id: 'en:later', word: 'later', lang: 'en', status: 'known', createdAt: '2026-05-20T00:00:00.000Z', nextReviewAt: '2099-01-01T00:00:00.000Z' };

  // QA-P1-001 回歸：面板建好但少了 g-show，卡片會保持透明且不可操作
  it('reveals the result card when the library entry opens the panel', () => {
    mountLibrary();

    clickLibrary();

    const card = document.getElementById('gemini-result-card');
    expect(card).not.toBeNull();
    expect(card.classList.contains('g-show')).toBe(true);
    expect(card.querySelector('[data-library-action="vocabulary"]')).not.toBeNull();
    expect(card.querySelector('[data-library-action="history"]')).not.toBeNull();
  });

  it('不再有兩顆按鈕的中繼畫面：頂端直接是三個分頁（tablist／tab／aria-selected）', async () => {
    mountLibrary({ 'en:later': LATER });
    clickLibrary();
    await settleLibrary();

    expect(document.querySelector('.g-floating-library-item')).toBeNull();
    const tablist = document.querySelector('#gemini-result-card [role="tablist"]');
    const tabs = [...tablist.querySelectorAll('[role="tab"]')];
    expect(tabs.map(tab => [tab.dataset.libraryAction, tab.textContent])).toEqual([
      ['review', '複習'], ['vocabulary', '單字本'], ['history', '最近查詢']
    ]);
    expect(tabs.filter(tab => tab.getAttribute('aria-selected') === 'true')).toHaveLength(1);
    expect(document.querySelector('[role="tabpanel"]').getAttribute('aria-labelledby')).toBe(`ffb-library-tab-${selectedTab()}`);
  });

  it('有到期單字開「複習」分頁，標題跟著顯示「複習」', async () => {
    mountLibrary({ 'en:due': DUE, 'en:later': LATER });
    clickLibrary();
    await settleLibrary();

    expect(selectedTab()).toBe('review');
    expect(document.activeElement.id).toBe('ffb-library-tab-review');
    expect(document.querySelector('.g-review-card').textContent).not.toContain('false');
    expect(document.querySelector('.g-rc-tag').textContent).toBe('複習');
    expect(document.querySelector('.g-review-card .g-review-word').textContent).toBe('due');
  });

  it('沒有到期單字開「單字本」分頁，清單出現', async () => {
    mountLibrary({ 'en:later': LATER });
    clickLibrary();
    await settleLibrary();

    expect(selectedTab()).toBe('vocabulary');
    expect(document.querySelector('.g-rc-tag').textContent).toBe('單字本');
    expect(document.querySelector('.g-vocab-panel-list .g-vocab-panel-word').textContent).toBe('later');
  });

  it('讀取單字本失敗：顯示既有的失敗訊息，不顯示任何數字', async () => {
    const setup = mountLibrary();
    setup.context.listVocabularyItems = jest.fn(async () => { throw new Error('store down'); });
    clickLibrary();
    await settleLibrary();

    const panel = document.querySelector('.g-floating-tabpanel');
    expect(panel.textContent).toBe('單字資料暫時無法讀取（資料並未被清空）。請重新整理頁面後再試。');
    expect(panel.querySelector('.g-vocab-stats')).toBeNull();
    expect(panel.textContent).not.toMatch(/\d/);
    document.querySelector('[data-library-action="review"]').click();
    expect(document.querySelector('.g-floating-tabpanel').textContent).toContain('資料並未被清空');
  });

  it('焦點在分頁列時，左右方向鍵切換分頁並移動焦點，按鍵不往網頁傳', async () => {
    mountLibrary({ 'en:later': LATER });
    const pageKeydown = jest.fn();
    document.addEventListener('keydown', pageKeydown);
    clickLibrary();
    await settleLibrary();
    const press = key => document.activeElement.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true }));

    document.querySelector('[data-library-action="vocabulary"]').focus();
    press('ArrowRight');
    await settleLibrary();
    expect(selectedTab()).toBe('history');
    expect(document.activeElement.dataset.libraryAction).toBe('history');
    expect(document.querySelector('.g-rc-tag').textContent).toBe('最近查詢');

    press('ArrowRight'); // 最後一個再往右繞回第一個
    expect(selectedTab()).toBe('review');
    press('ArrowLeft');
    expect(selectedTab()).toBe('history');
    expect(document.querySelector('[data-library-action="history"]').getAttribute('tabindex')).toBe('0');
    expect(document.querySelector('[data-library-action="review"]').getAttribute('tabindex')).toBe('-1');
    expect(pageKeydown).not.toHaveBeenCalled();
    document.removeEventListener('keydown', pageKeydown);
  });

  it('切分頁後面板高度改變就重新放回視窗內；使用者拖過則留在原地、只把超出部分往內夾', async () => {
    mountLibrary({ 'en:due': DUE });
    const innerHeight = window.innerHeight;
    Object.defineProperty(window, 'innerHeight', { value: 700, configurable: true });
    const ball = document.getElementById('fanfanba-floating');
    ball.getBoundingClientRect = () => ({ top: 380, left: 1200, right: 1246, bottom: 426, width: 46, height: 46 });
    clickLibrary();
    const card = document.getElementById('gemini-result-card');
    // jsdom 沒有 layout：餵入真瀏覽器量到的高度（複習 393px、單字本 682px）
    Object.defineProperty(card, 'offsetHeight', { configurable: true, get: () => (selectedTab() === 'vocabulary' ? 682 : 393) });
    await settleLibrary();
    expect(selectedTab()).toBe('review');
    const top = () => Number.parseFloat(card.style.top);

    document.querySelector('[data-library-action="vocabulary"]').click();
    expect(top()).toBe(10); // min(380−20, 700−682−8)
    expect(top() + card.offsetHeight).toBeLessThanOrEqual(700);

    // 模擬使用者把面板拖到別處
    card.style.left = '50px';
    card.style.top = '200px';
    document.querySelector('[data-library-action="review"]').click();
    expect([card.style.left, card.style.top]).toEqual(['50px', '200px']);
    document.querySelector('[data-library-action="vocabulary"]').click();
    expect([card.style.left, card.style.top]).toEqual(['50px', '10px']);
    Object.defineProperty(window, 'innerHeight', { value: innerHeight, configurable: true });
  });

  it('矮視窗時卡片被 CSS 封頂截短，清單上限仍依完整內容高度算（600 高 → 262px，不會停在 360）', async () => {
    mountLibrary({ 'en:due': DUE });
    const innerHeight = window.innerHeight;
    Object.defineProperty(window, 'innerHeight', { value: 600, configurable: true });
    // jsdom 沒有 layout：餵入真瀏覽器 1280x600、24 筆時量到的數字。
    // 完整卡片 682px（清單 360＋其他 322），被 max-height: calc(100vh − 16px) 截成 584；
    // body 上下合計 24px 的外框不在 body 內，所以 body 完整 658、可見 560。
    const proto = window.HTMLElement.prototype;
    // clientHeight／scrollHeight 在 Element.prototype、offsetHeight 在 HTMLElement.prototype：沿原型鏈找原 getter
    const findDesc = k => { for (let p = proto; p; p = Object.getPrototypeOf(p)) { const d = Object.getOwnPropertyDescriptor(p, k); if (d) return d; } return null; };
    const saved = ['offsetHeight', 'clientHeight', 'scrollHeight'].map(k => [k, findDesc(k), Object.getOwnPropertyDescriptor(proto, k)]);
    const fake = (el, k) => {
      if (el.id === 'gemini-result-card') return { offsetHeight: 584 }[k];
      if (el.classList.contains('g-rc-body')) return { clientHeight: 560, scrollHeight: 658 }[k];
      if (el.classList.contains('g-vocab-panel-list')) return { offsetHeight: 360, scrollHeight: 600 }[k];
      return undefined;
    };
    saved.forEach(([k, d]) => Object.defineProperty(proto, k, {
      configurable: true, get() { const v = fake(this, k); return v === undefined ? d.get.call(this) : v; }
    }));
    try {
      clickLibrary();
      await settleLibrary();
      document.querySelector('[data-library-action="vocabulary"]').click();
      const list = document.querySelector('.g-floating-tabpanel .g-vocab-panel-list');
      expect(list.style.getPropertyValue('max-height')).toBe('262px'); // 600 − 16 − (682 − 360)
    } finally {
      // 原本就是 HTMLElement.prototype 自己的屬性就放回去，否則刪掉這裡加的、回到原型鏈上的那個
      saved.forEach(([k, , own]) => (own ? Object.defineProperty(proto, k, own) : delete proto[k]));
      Object.defineProperty(window, 'innerHeight', { value: innerHeight, configurable: true });
    }
  });

  it('進收藏面板時卡片掛 g-rc-library，從最近查詢還原成一般結果後拿掉，不殘留到一般結果卡', async () => {
    const setup = mountLibrary({ 'en:later': LATER });
    setup.localStore.queryHistory = [{ action: 'explain', text: 'tide pool', result: '潮池', ts: 1 }];
    setup.context.MutationObserver = window.MutationObserver; // 共用 harness 沒帶，瀏覽器裡一定有
    clickLibrary();
    await settleLibrary();
    const card = document.getElementById('gemini-result-card');
    expect(card.classList.contains('g-rc-library')).toBe(true);

    // 重開面板（body 內容整批換掉又換回面板）不該被誤拿掉
    clickLibrary();
    await settleLibrary();
    expect(card.classList.contains('g-rc-library')).toBe(true);

    document.querySelector('[data-library-action="history"]').click();
    await settleLibrary();
    document.querySelector('.g-floating-history-item').click();
    await settleLibrary();
    expect(document.querySelector('.g-floating-library')).toBeNull();
    expect(card.classList.contains('g-rc-library')).toBe(false);
  });

  it('點「單字本」分頁出現清單、點「最近查詢」分頁出現紀錄', async () => {
    const setup = mountLibrary({ 'en:due': DUE });
    setup.localStore.queryHistory = [{ action: 'explain', text: 'tide pool', result: '潮池', ts: 1 }];
    clickLibrary();
    await settleLibrary();

    document.querySelector('[data-library-action="vocabulary"]').click();
    expect(document.querySelector('.g-vocab-panel-list')).not.toBeNull();
    document.querySelector('[data-library-action="history"]').click();
    await settleLibrary();
    expect(document.querySelector('.g-floating-history .g-floating-history-item strong').textContent).toBe('tide pool');
  });

  it('借用結果卡時收起選字查詢專用的底部列（修改原文／僅本次模型）', () => {
    const setup = createContentContext();
    const context = setup.context;
    ['content/site-policy.js', 'content/state.js', 'content/dom.js', 'content/utils.js',
      'content/vocabulary.js', 'content/result-card.js', 'content/floating-ball.js'].forEach(file => runContentScript(file, context));
    // resultCard 是 state.js 的 let 綁定，要在 context 內賦值才會是同一張卡
    vm.runInContext(`
      resultCard = createResultCard();
      document.body.appendChild(resultCard);
      setResultCardQueryMode(true);
      resultCard.querySelector('.g-rc-source').classList.add('g-rc-source-open');
    `, context);

    document.getElementById('fanfanba-floating').querySelector('[data-action="library"]').click();

    expect(document.querySelectorAll('#gemini-result-card')).toHaveLength(1);
    const card = document.getElementById('gemini-result-card');
    expect(card.classList.contains('g-rc-query-mode')).toBe(false);
    expect(card.querySelector('.g-rc-source').classList.contains('g-rc-source-open')).toBe(false);
  });
});

// 半接線接完工：toggleVocabularyHighlightForSite 之前零 production caller，
// 浮球上根本沒有可以按到它的入口。
describe('floating vocabulary highlight toggle', () => {
  function mountHighlightBall() {
    const setup = createContentContext();
    const context = setup.context;
    runContentScript('content/site-policy.js', context);
    runContentScript('content/state.js', context);
    runContentScript('content/dom.js', context);
    runContentScript('content/utils.js', context);
    runContentScript('content/vocabulary.js', context);
    runContentScript('content/vocabulary-highlighter.js', context);
    runContentScript('content/floating-ball.js', context);
    return setup;
  }

  async function settle() {
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
  }

  it('把開關放進會被選單展開露出來的位置，而不只是掛在 DOM 上', () => {
    mountHighlightBall();
    const floatingBall = document.getElementById('fanfanba-floating');
    const button = floatingBall.querySelector('.ffb-ball-menu [data-action="vocab-highlight"]');

    // QA-P1-001 教訓：元素存在 ≠ 使用者看得到。這顆鈕必須落在 .ffb-ball-menu 裡，
    // 才會吃到 `#fanfanba-floating.ffb-menu-open .ffb-ball-menu { opacity:1; pointer-events:auto }`
    expect(button).not.toBeNull();
    expect(button.classList.contains('ffb-ball-item')).toBe(true);
    expect(button.closest('.ffb-ball-menu-top')).not.toBeNull();
    expect(button.disabled).toBe(false);
    expect(button.hasAttribute('hidden')).toBe(false);
    expect(button.querySelector('svg')).not.toBeNull();
    expect(button.getAttribute('aria-label')).toBe('開啟單字高亮');
    expect(button.dataset.tooltip).toBe('開啟單字高亮');
    expect(button.querySelector('.ffb-vocab-highlight-label').textContent).toBe('開啟單字高亮');
  });

  it('點擊真的會切換高亮模式並回寫按鈕狀態，再點一次關掉', async () => {
    const setup = mountHighlightBall();
    const floatingBall = document.getElementById('fanfanba-floating');
    const button = floatingBall.querySelector('[data-action="vocab-highlight"]');
    floatingBall.classList.add('ffb-menu-open');

    button.click();
    await settle();

    expect(setup.context.chrome.storage.sync.set).toHaveBeenCalledWith({ vocabularyHighlightMode: 'auto' });
    expect(floatingBall.classList.contains('ffb-vocab-highlight-on')).toBe(true);
    expect(button.getAttribute('aria-label')).toBe('關閉單字高亮');
    expect(button.querySelector('.ffb-vocab-highlight-label').textContent).toBe('關閉單字高亮');
    expect(floatingBall.classList.contains('ffb-menu-open')).toBe(false);

    button.click();
    await settle();

    expect(setup.context.chrome.storage.sync.set).toHaveBeenLastCalledWith({ vocabularyHighlightMode: 'off' });
    expect(floatingBall.classList.contains('ffb-vocab-highlight-on')).toBe(false);
    expect(button.querySelector('.ffb-vocab-highlight-label').textContent).toBe('開啟單字高亮');
  });

  it('真的把已收藏單字標成 mark，關掉時還原原文', async () => {
    const setup = mountHighlightBall();
    setup.localStore.fanFanBaVocabularyItems = {
      'en:allocation': {
        id: 'en:allocation',
        word: 'allocation',
        lang: 'en',
        translations: ['配置'],
        count: 2
      }
    };
    document.body.insertAdjacentHTML('beforeend', '<div id="highlight-target">Regional allocation rules changed.</div>');
    const button = document.getElementById('fanfanba-floating').querySelector('[data-action="vocab-highlight"]');

    button.click();
    await settle();

    const mark = document.querySelector('#highlight-target mark.g-vocab-highlight');
    expect(mark).not.toBeNull();
    expect(mark.textContent).toBe('allocation');

    button.click();
    await settle();

    expect(document.querySelector('mark.g-vocab-highlight')).toBeNull();
    expect(document.getElementById('highlight-target').textContent).toBe('Regional allocation rules changed.');
  });

  it('浮球位置夾在畫面內時預留選單高度，選單不會被裁到畫面外（QA-P1-003 同型風險）', () => {
    const setup = mountHighlightBall();
    const floatingBall = document.getElementById('fanfanba-floating');
    Object.defineProperty(window, 'innerHeight', { value: 812, configurable: true });
    // jsdom 沒有 layout，手動餵入真實瀏覽器量到的高度：主球 46、上下組各 2 顆 30px + 8px gap
    Object.defineProperty(floatingBall, 'offsetHeight', { value: 46, configurable: true });
    Object.defineProperty(floatingBall.querySelector('.ffb-ball-menu-top'), 'offsetHeight', { value: 68, configurable: true });
    Object.defineProperty(floatingBall.querySelector('.ffb-ball-menu-bottom'), 'offsetHeight', { value: 68, configurable: true });

    // 拖到最上緣：上組 68px + 8px 間距必須完整留在畫面內
    expect(setup.context.clampFloatingBallTop(0)).toBe(76);
    // 拖到最下緣：下組同樣不能被畫面底部裁掉
    expect(setup.context.clampFloatingBallTop(10000)).toBe(812 - 46 - 76);
    // 中間位置不受影響
    expect(setup.context.clampFloatingBallTop(400)).toBe(400);
  });
});

describe('floating vocabulary panel', () => {
  beforeEach(() => {
    jest.resetModules();
    jest.useFakeTimers().setSystemTime(new Date('2026-05-26T12:00:00+08:00'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  // 2026-12-08 Windows e2e：5,000 筆一次畫完開面板 14–18 秒；改成分批顯示
  it('大量單字分批顯示：先畫一批，按鈕與捲動補下一批，搜尋仍涵蓋全部資料', async () => {
    const setup = createContentContext();
    context = setup.context;
    ['content/site-policy.js', 'content/state.js', 'content/dom.js', 'content/utils.js',
      'content/vocabulary.js', 'content/result-card.js', 'content/floating-ball.js']
      .forEach(file => runContentScript(file, context));

    const items = {};
    for (let i = 1; i <= 450; i++) {
      const id = `en:w${String(i).padStart(3, '0')}`;
      // 越前面的越新：清單依時間新到舊，w001 在最上面
      const at = new Date(Date.parse('2026-05-26T04:00:00.000Z') - i * 60000).toISOString();
      items[id] = { id, word: `w${String(i).padStart(3, '0')}`, lang: 'en', createdAt: at, lastSeenAt: at,
        nextReviewAt: '2026-06-30T04:00:00.000Z', count: 1, status: 'learning' };
    }
    setup.localStore.fanFanBaVocabularyItems = items;

    await context.showFloatingVocabularyPanel();
    const list = document.querySelector('.g-vocab-panel-list');
    const rows = () => list.querySelectorAll('.g-vocab-panel-item').length;
    const more = () => list.querySelector('.g-vocab-more');

    expect(rows()).toBe(200);
    expect(more().textContent).toBe('再顯示 200 筆（還有 250 筆）');

    // 瀏覽器跟著 Tab 捲動時，不得提前移除剛取得焦點的按鈕
    const trigger = more();
    list.querySelectorAll('.g-vocab-panel-item button')[0].dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    trigger.focus();
    list.dispatchEvent(new Event('scroll'));
    expect(document.activeElement).toBe(trigger);
    expect(rows()).toBe(200);
    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

    // 按鈕：補一批，焦點落在新出現的第一列
    more().click();
    expect(rows()).toBe(400);
    expect(document.activeElement.closest('.g-vocab-panel-item').querySelector('.g-vocab-panel-word').textContent).toBe('w201');

    // 捲到底：自動補完，按鈕消失
    list.dispatchEvent(new Event('scroll'));
    expect(rows()).toBe(450);
    expect(more()).toBeNull();

    // 刪除一筆：保留已展開的列數，不被拉回第一批
    list.querySelector('[data-vocab-delete="en:w001"]').click();
    await jest.advanceTimersByTimeAsync(0);
    expect(rows()).toBe(449);

    // 搜尋針對全部資料：還沒畫出來的也找得到，搜尋後重新從第一批開始
    const search = document.querySelector('.g-vocab-search');
    search.value = 'w450';
    search.dispatchEvent(new Event('input'));
    expect(rows()).toBe(1);
    expect(list.querySelector('.g-vocab-panel-word').textContent).toBe('w450');
    search.value = '';
    search.dispatchEvent(new Event('input'));
    expect(rows()).toBe(200);
  });

  it('renders today entries and copies Markdown or CSV exports', async () => {
    const setup = createContentContext();
    context = setup.context;
    runContentScript('content/site-policy.js', context);
    runContentScript('content/state.js', context);
    runContentScript('content/dom.js', context);
    runContentScript('content/utils.js', context);
    runContentScript('content/vocabulary.js', context);
    runContentScript('content/result-card.js', context);
    runContentScript('content/floating-ball.js', context);

    setup.localStore.fanFanBaVocabularyItems = {
      'en:beacon': {
        id: 'en:beacon',
        word: 'Beacon',
        lang: 'en',
        translations: ['燈塔'],
        definition: 'A signal light.',
        sources: [{ title: 'Article', url: 'https://example.com/beacon' }],
        createdAt: '2026-05-26T04:00:00.000Z',
        lastSeenAt: '2026-05-26T04:00:00.000Z',
        count: 1,
        status: 'learning',
        obsidianExportedAt: '2026-05-26T04:01:00.000Z'
      },
      'en:anchor': {
        id: 'en:anchor',
        word: 'Anchor',
        lang: 'en',
        translations: ['錨'],
        definition: 'A device for holding a vessel.',
        sources: [],
        createdAt: '2026-05-25T04:00:00.000Z',
        lastSeenAt: '2026-05-25T04:00:00.000Z',
        nextReviewAt: '2026-05-30T04:00:00.000Z',
        count: 3,
        status: 'learning'
      }
    };

    await context.showFloatingVocabularyPanel();

    // 清單預設「全部」；原本預設的「今日複習」改由三格數字的「今日待複習」那格進入
    expect(document.querySelector('.g-vocab-tab.g-active').dataset.filter).toBe('all');
    document.querySelector('.g-vocab-stat[data-filter="review"]').click();
    expect(document.querySelector('.g-vocab-tab.g-active').dataset.filter).toBe('review');
    expect(document.querySelector('.g-vocab-panel-word').textContent).toBe('Beacon');
    expect(document.querySelector('.g-vocab-panel-meta').textContent).toContain('已匯出');

    document.querySelector('[data-filter="today"]').click();
    document.querySelector('[data-vocab-copy="en:beacon"]').click();
    await Promise.resolve();
    expect(setup.clipboardWriteText).toHaveBeenLastCalledWith(expect.stringContaining('### Beacon'));

    // 匯出鈕收在「匯出」展開列裡：先展開再點
    const exportToggle = document.querySelector('[data-vocab-menu="export"]');
    expect(document.querySelector('[data-vocab-menu-panel="export"]').hidden).toBe(true);
    exportToggle.click();
    expect(exportToggle.getAttribute('aria-expanded')).toBe('true');
    expect(document.querySelector('[data-vocab-menu-panel="export"]').hidden).toBe(false);
    document.querySelector('[data-vocab-export="csv"]').click();
    await Promise.resolve();
    expect(setup.clipboardWriteText).toHaveBeenLastCalledWith(expect.stringContaining('word,lang,translations'));
    expect(setup.clipboardWriteText.mock.calls.at(-1)[0]).toContain('Beacon');
    expect(setup.clipboardWriteText.mock.calls.at(-1)[0]).not.toContain('Anchor');
  });

  it('filters all entries and deletes selected vocabulary items', async () => {
    const setup = createContentContext();
    context = setup.context;
    runContentScript('content/site-policy.js', context);
    runContentScript('content/state.js', context);
    runContentScript('content/dom.js', context);
    runContentScript('content/utils.js', context);
    runContentScript('content/vocabulary.js', context);
    runContentScript('content/result-card.js', context);
    runContentScript('content/floating-ball.js', context);
    context.deleteVocabularyEntry = jest.fn(async id => {
      delete setup.localStore.fanFanBaVocabularyItems[id];
      return true;
    });

    setup.localStore.fanFanBaVocabularyItems = {
      'en:beacon': {
        id: 'en:beacon',
        word: 'Beacon',
        lang: 'en',
        translations: ['燈塔'],
        sources: [],
        createdAt: '2026-05-26T04:00:00.000Z',
        lastSeenAt: '2026-05-26T04:00:00.000Z',
        count: 1
      },
      'en:anchor': {
        id: 'en:anchor',
        word: 'Anchor',
        lang: 'en',
        translations: ['錨'],
        sources: [],
        createdAt: '2026-05-25T04:00:00.000Z',
        lastSeenAt: '2026-05-25T04:00:00.000Z',
        count: 2
      }
    };

    await context.showFloatingVocabularyPanel();
    document.querySelector('[data-filter="all"]').click();
    expect([...document.querySelectorAll('.g-vocab-panel-word')].map(node => node.textContent)).toEqual(['Beacon', 'Anchor']);

    document.querySelector('.g-vocab-search').value = 'anchor';
    document.querySelector('.g-vocab-search').dispatchEvent(new window.Event('input', { bubbles: true }));
    expect(document.querySelector('.g-vocab-panel-word').textContent).toBe('Anchor');

    document.querySelector('[data-vocab-delete="en:anchor"]').click();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(context.deleteVocabularyEntry).toHaveBeenCalledWith('en:anchor');
    expect(setup.localStore.fanFanBaVocabularyItems['en:anchor']).toBeUndefined();
    expect(document.querySelector('.g-hist-empty').textContent).toBe('沒有符合搜尋的單字');
  });

  it('shows review views and toggles vocabulary status', async () => {
    const setup = createContentContext();
    context = setup.context;
    runContentScript('content/site-policy.js', context);
    runContentScript('content/state.js', context);
    runContentScript('content/dom.js', context);
    runContentScript('content/utils.js', context);
    runContentScript('content/vocabulary.js', context);
    runContentScript('content/result-card.js', context);
    runContentScript('content/floating-ball.js', context);

    setup.localStore.fanFanBaVocabularyItems = {
      'en:beacon': {
        id: 'en:beacon',
        word: 'Beacon',
        lang: 'en',
        translations: ['燈塔'],
        sources: [],
        createdAt: '2026-05-26T04:00:00.000Z',
        lastSeenAt: '2026-05-26T04:00:00.000Z',
        count: 1,
        status: 'learning'
      },
      'en:anchor': {
        id: 'en:anchor',
        word: 'Anchor',
        lang: 'en',
        translations: ['錨'],
        sources: [],
        createdAt: '2026-05-25T04:00:00.000Z',
        lastSeenAt: '2026-05-25T04:00:00.000Z',
        count: 5,
        status: 'known'
      },
      'en:compass': {
        id: 'en:compass',
        word: 'Compass',
        lang: 'en',
        translations: ['指南針'],
        sources: [],
        createdAt: '2026-05-24T04:00:00.000Z',
        lastSeenAt: '2026-05-24T04:00:00.000Z',
        count: 2,
        status: 'learning'
      }
    };

    await context.showFloatingVocabularyPanel();
    document.querySelector('[data-filter="frequent"]').click();
    expect([...document.querySelectorAll('.g-vocab-panel-word')].map(node => node.textContent)).toEqual(['Anchor', 'Compass', 'Beacon']);

    document.querySelector('[data-filter="learning"]').click();
    expect([...document.querySelectorAll('.g-vocab-panel-word')].map(node => node.textContent)).toEqual(['Beacon', 'Compass']);

    document.querySelector('[data-vocab-status="en:beacon"]').click();
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
    expect(setup.localStore.fanFanBaVocabularyItems['en:beacon'].status).toBe('known');

    await context.showFloatingVocabularyPanel();
    document.querySelector('[data-filter="known"]').click();
    expect([...document.querySelectorAll('.g-vocab-panel-word')].map(node => node.textContent)).toEqual(['Beacon', 'Anchor']);
    expect(document.querySelector('[data-vocab-status="en:beacon"]').textContent).toBe('還不熟');
  });

  it('renders a weak-review view with SRS actions for learning items', async () => {
    const setup = createContentContext();
    context = setup.context;
    runContentScript('content/site-policy.js', context);
    runContentScript('content/state.js', context);
    runContentScript('content/dom.js', context);
    runContentScript('content/utils.js', context);
    runContentScript('content/vocabulary.js', context);
    runContentScript('content/result-card.js', context);
    runContentScript('content/floating-ball.js', context);

    setup.localStore.fanFanBaVocabularyItems = {
      'en:anchor': {
        id: 'en:anchor',
        word: 'Anchor',
        lang: 'en',
        translations: ['錨'],
        sources: [],
        createdAt: '2026-05-20T04:00:00.000Z',
        lastSeenAt: '2026-05-25T04:00:00.000Z',
        nextReviewAt: '2026-05-20T04:00:00.000Z',
        count: 5,
        status: 'known'
      },
      'en:beacon': {
        id: 'en:beacon',
        word: 'Beacon',
        lang: 'en',
        translations: ['燈塔'],
        sources: [],
        createdAt: '2026-05-26T04:00:00.000Z',
        lastSeenAt: '2026-05-26T04:00:00.000Z',
        nextReviewAt: '2026-05-28T04:00:00.000Z',
        count: 1,
        status: 'learning'
      },
      'en:compass': {
        id: 'en:compass',
        word: 'Compass',
        lang: 'en',
        translations: ['指南針'],
        sources: [],
        createdAt: '2026-05-24T04:00:00.000Z',
        lastSeenAt: '2026-05-24T04:00:00.000Z',
        nextReviewAt: '2026-05-25T04:00:00.000Z',
        count: 2,
        status: 'learning'
      }
    };

    await context.showFloatingVocabularyPanel();
    // 錯題回看收在「更多篩選」裡：展開 → 點選 → 自動收合、按鈕上顯示目前篩選
    const moreToggle = document.querySelector('[data-vocab-menu="more"]');
    moreToggle.click();
    expect(moreToggle.getAttribute('aria-expanded')).toBe('true');
    document.querySelector('[data-filter="weak"]').click();
    expect(moreToggle.getAttribute('aria-expanded')).toBe('false');
    expect(document.querySelector('[data-vocab-menu-panel="more"]').hidden).toBe(true);
    expect(moreToggle.textContent).toContain('錯題回看');

    expect(document.querySelector('.g-vocab-tab.g-active').textContent).toBe('錯題回看');
    expect([...document.querySelectorAll('.g-vocab-panel-word')].map(node => node.textContent)).toEqual(['Compass', 'Beacon']);
    expect(document.querySelector('.g-vocab-panel-meta').textContent).toContain('錯題回看');
    expect(document.querySelector('.g-vocab-panel-meta').textContent).toContain('到期');
    // 四級評分：按鈕順序與文字固定，提示顯示按下去後幾天再複習（舊條目 learning → 1／1／1／4 天）
    const grades = [...document.querySelectorAll('[data-vocab-review="en:compass"]')];
    expect(grades.map(node => [node.dataset.reviewGrade, node.textContent, node.title])).toEqual([
      ['again', '忘了', '1 天後再複習'],
      ['hard', '吃力', '1 天後再複習'],
      ['good', '記得', '1 天後再複習'],
      ['easy', '很熟', '4 天後再複習']
    ]);

    document.querySelector('[data-vocab-review="en:compass"][data-review-grade="easy"]').click();
    for (let i = 0; i < 20; i += 1) await Promise.resolve();

    expect(setup.localStore.fanFanBaVocabularyItems['en:compass']).toMatchObject({ status: 'known', ease: 2.65, intervalDays: 4, reps: 1 });
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
    expect([...document.querySelectorAll('.g-vocab-panel-word')].map(node => node.textContent)).toEqual(['Beacon']);
  });

  function mountVocabularyPanel(vocabulary) {
    const setup = createContentContext();
    setup.localStore.fanFanBaVocabularyItems = vocabulary;
    LIBRARY_SCRIPTS.forEach(file => runContentScript(file, setup.context));
    return setup;
  }
  const words = () => [...document.querySelectorAll('.g-vocab-panel-word')].map(node => node.textContent);
  const stat = filter => document.querySelector(`.g-vocab-stat[data-filter="${filter}"] .g-vocab-stat-num`).textContent;
  const THREE = {
    'en:anchor': { id: 'en:anchor', word: 'Anchor', lang: 'en', sources: [], status: 'known',
      createdAt: '2026-05-20T04:00:00.000Z', lastSeenAt: '2026-05-25T04:00:00.000Z', nextReviewAt: '2026-06-20T04:00:00.000Z' },
    'en:beacon': { id: 'en:beacon', word: 'Beacon', lang: 'en', sources: [], status: 'learning',
      createdAt: '2026-05-26T04:00:00.000Z', lastSeenAt: '2026-05-26T04:00:00.000Z', nextReviewAt: '2026-05-28T04:00:00.000Z' },
    'en:compass': { id: 'en:compass', word: 'Compass', lang: 'en', sources: [], status: 'learning',
      createdAt: '2026-05-24T04:00:00.000Z', lastSeenAt: '2026-05-24T04:00:00.000Z', nextReviewAt: '2026-05-25T04:00:00.000Z' }
  };

  it('三格數字顯示待複習／還不熟／已記得，點了就是篩選，選中那格跟著換', async () => {
    const { context } = mountVocabularyPanel(THREE);
    await context.showFloatingVocabularyPanel();

    expect([stat('review'), stat('learning'), stat('known')]).toEqual(['1', '2', '1']);
    expect(document.querySelector('.g-vocab-stat[data-filter="review"]').textContent).toContain('今日待複習');
    const ratio = document.querySelector('.g-vocab-ratio');
    expect(ratio.getAttribute('role')).toBe('group');
    expect(ratio.getAttribute('aria-label')).toBe('單字熟練度分布：今日待複習 1 個、還不熟 2 個、已記得 1 個');
    expect([...ratio.querySelectorAll('.g-sr-only')].map(node => node.textContent)).toEqual([
      '今日待複習 1 個', '還不熟 2 個', '已記得 1 個'
    ]);

    document.querySelector('.g-vocab-stat[data-filter="learning"]').click();
    expect(words()).toEqual(['Beacon', 'Compass']);
    const active = [...document.querySelectorAll('.g-vocab-tab.g-active')];
    expect(active.map(node => node.dataset.filter)).toEqual(['learning']);
    expect(active[0].getAttribute('aria-pressed')).toBe('true');

    document.querySelector('.g-vocab-stat[data-filter="known"]').click();
    expect(words()).toEqual(['Anchor']);
    expect([...document.querySelectorAll('.g-vocab-tab.g-active')].map(node => node.dataset.filter)).toEqual(['known']);

    document.querySelector('.g-vocab-stat[data-filter="review"]').click();
    expect(words()).toEqual(['Compass']);
  });

  it('到期單字超過 50 筆時，點「今日待複習」統計格列出全部到期項，與統計數字一致', async () => {
    const many = {};
    for (let i = 0; i < 60; i += 1) {
      const id = `en:due${String(i).padStart(2, '0')}`;
      many[id] = {
        id, word: `due${String(i).padStart(2, '0')}`, lang: 'en', sources: [], status: 'learning',
        createdAt: '2026-05-01T00:00:00.000Z', lastSeenAt: '2026-05-01T00:00:00.000Z',
        nextReviewAt: '2026-05-02T00:00:00.000Z'
      };
    }
    const { context } = mountVocabularyPanel(many);
    await context.showFloatingVocabularyPanel();
    expect(stat('review')).toBe('60');
    document.querySelector('.g-vocab-stat[data-filter="review"]').click();
    expect(words()).toHaveLength(60);
  });

  it('評分、切熟悉度、刪除後三格數字跟著更新；搜尋不重算摘要', async () => {
    const setup = mountVocabularyPanel(THREE);
    const { context } = setup;
    await context.showFloatingVocabularyPanel();
    const summarySpy = jest.spyOn(context, 'summarizeVocabulary');

    document.querySelector('.g-vocab-search').value = 'com';
    document.querySelector('.g-vocab-search').dispatchEvent(new window.Event('input', { bubbles: true }));
    expect(words()).toEqual(['Compass']);
    expect(summarySpy).not.toHaveBeenCalled();
    document.querySelector('.g-vocab-search').value = '';
    document.querySelector('.g-vocab-search').dispatchEvent(new window.Event('input', { bubbles: true }));

    document.querySelector('.g-vocab-stat[data-filter="review"]').click();
    document.querySelector('[data-vocab-review="en:compass"][data-review-grade="good"]').click();
    await settleLibrary();
    expect(setup.localStore.fanFanBaVocabularyItems['en:compass'].status).toBe('known');
    expect([stat('review'), stat('learning'), stat('known')]).toEqual(['0', '1', '2']);

    document.querySelector('[data-filter="all"]').click();
    document.querySelector('[data-vocab-status="en:beacon"]').click();
    await settleLibrary();
    expect([stat('learning'), stat('known')]).toEqual(['0', '3']);

    document.querySelector('[data-vocab-delete="en:anchor"]').click();
    await settleLibrary();
    expect([stat('learning'), stat('known')]).toEqual(['0', '2']);
    expect(summarySpy).toHaveBeenCalledTimes(3);
  });

  it('搜尋欄獨占一列；「全部」「今日新增」直接看得到，其他篩選與匯出收在展開列，Esc 可收', async () => {
    const { context } = mountVocabularyPanel(THREE);
    await context.showFloatingVocabularyPanel();
    const panel = document.querySelector('.g-vocab-panel');

    expect(document.querySelector('.g-vocab-search').parentElement).toBe(panel);
    expect([...panel.querySelectorAll('.g-vocab-panel-toolbar .g-vocab-tab')].map(node => node.dataset.filter)).toEqual(['all', 'today']);
    expect([...panel.querySelectorAll('[data-vocab-menu-panel="more"] .g-vocab-tab')].map(node => node.dataset.filter))
      .toEqual(['weak', 'recent', 'frequent']);
    expect([...panel.querySelectorAll('[data-vocab-menu-panel="export"] [data-vocab-export]')].map(node => node.dataset.vocabExport))
      .toEqual(['markdown', 'csv']);

    const moreToggle = panel.querySelector('[data-vocab-menu="more"]');
    moreToggle.click();
    expect(panel.querySelector('[data-vocab-menu-panel="more"]').hidden).toBe(false);
    // 同時只展開一個
    panel.querySelector('[data-vocab-menu="export"]').click();
    expect(panel.querySelector('[data-vocab-menu-panel="more"]').hidden).toBe(true);
    expect(panel.querySelector('[data-vocab-menu-panel="export"]').hidden).toBe(false);

    const pageKeydown = jest.fn();
    document.addEventListener('keydown', pageKeydown);
    panel.querySelector('[data-vocab-export="csv"]').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(panel.querySelector('[data-vocab-menu-panel="export"]').hidden).toBe(true);
    expect(panel.querySelector('[data-vocab-menu="export"]').getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(panel.querySelector('[data-vocab-menu="export"]'));
    expect(pageKeydown).not.toHaveBeenCalled();
    // 沒有展開中的選單時 Esc 不攔
    panel.querySelector('.g-vocab-search').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(pageKeydown).toHaveBeenCalledTimes(1);
    document.removeEventListener('keydown', pageKeydown);
  });
});

// 浮球三面板借用結果卡時 savedSel 只是面板名：不能把「收藏 / 紀錄」之類當原文存進 Obsidian 週記
describe('浮球面板不把面板名存進 Obsidian', () => {
  const flushAll = async () => { for (let i = 0; i < 6; i++) await new Promise(resolve => setTimeout(resolve, 0)); };

  function loadPanels(localStore = {}) {
    const setup = createContentContext();
    Object.assign(setup.localStore, localStore);
    ['content/site-policy.js', 'content/state.js', 'content/dom.js', 'content/utils.js', 'content/vocabulary.js',
      'content/obsidian.js', 'content/result-card.js', 'content/floating-ball.js'].forEach(file => runContentScript(file, setup.context));
    return setup;
  }
  const obsidianSends = context => context.chrome.runtime.sendMessage.mock.calls.filter(([message]) => message?.type === 'OBSIDIAN_URI');

  async function openPanel(name) {
    document.getElementById('fanfanba-floating').querySelector('[data-action="library"]').click();
    if (name !== 'library') document.querySelector(`[data-library-action="${name}"]`).click();
    await flushAll();
  }

  it.each(['library', 'history', 'vocabulary'])('%s 面板：隱藏寶石鈕，存入呼叫也不送出', async name => {
    const { context } = loadPanels();
    await openPanel(name);
    const card = document.getElementById('gemini-result-card');
    expect(card.querySelector('.g-save-obs').hidden).toBe(true);

    await vm.runInContext("saveToObsidian('Inbox')", context);
    expect(obsidianSends(context)).toHaveLength(0);
  });

  it('從最近查詢還原一筆後，寶石鈕回來，存入的是那筆紀錄的原文', async () => {
    const { context } = loadPanels({
      queryHistory: [{ action: 'explain', text: 'supply chain resilience', result: '供應鏈韌性的說明', dictData: null, ts: 1 }]
    });
    await openPanel('history');
    document.querySelector('.g-floating-history-item').click();
    await flushAll();
    const card = document.getElementById('gemini-result-card');
    expect(card.querySelector('.g-save-obs').hidden).toBe(false);

    await vm.runInContext("saveToObsidian('Inbox')", context);
    const [[message]] = obsidianSends(context);
    const uri = decodeURIComponent(message.url);
    expect(uri).toContain('supply chain resilience');
    expect(uri).not.toContain('最近查詢');
  });
});
