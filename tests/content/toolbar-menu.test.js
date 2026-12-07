// 工具列依動作清單顯示＋「⋯」更多動作選單（數字鍵、方向鍵、編輯動作、視窗邊界）
// 釘選與排序已移到設定頁「自訂動作」，測試在 tests/options-actions.test.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function runContentScript(file, context) {
  const source = fs.readFileSync(path.join(__dirname, '../../', file), 'utf8');
  vm.runInContext(source, context, { filename: file });
}

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

const custom = (id, extra = {}) => ({
  id: `custom-${id}`, name: `自訂${id}`, icon: 'list', builtin: false, enabled: true, pinned: false, order: 10,
  model: 'default', systemPrompt: '', userPrompt: '{{selection}}',
  fields: [{ key: 'result', label: '結果', description: '' }], layout: 'fields', saveTo: 'none', ...extra
});

let store;

function loadToolbar({ maxPinned } = {}) {
  document.body.innerHTML = '<p>text</p>';
  Object.defineProperty(window, 'innerWidth', { value: 900, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: 700, configurable: true });
  store = {};
  chrome.storage.local.get.mockImplementation(async keys => Object.fromEntries(
    Object.entries(keys).map(([key, fallback]) => [key, key in store ? store[key] : fallback])));
  chrome.storage.local.set.mockImplementation(async data => { Object.assign(store, data); });

  const context = vm.createContext({
    window, document, chrome, console, setTimeout, clearTimeout,
    FanFanBaModels: require('../../models'),
    triggerAction: jest.fn(),
    runCustomAction: jest.fn(),
    requestAnimationFrame: cb => cb()
  });
  context.globalThis = context;
  runContentScript('custom-actions.js', context);
  // 測工具列上限只有一個來源：把 custom-actions.js 匯出的上限換掉，工具列要跟著變
  if (maxPinned !== undefined) {
    context.FanFanBaCustomActions = { ...context.FanFanBaCustomActions, MAX_PINNED_ACTIONS: maxPinned };
  }
  ['content/dom.js', 'content/custom-action-render.js', 'content/toolbar.js']
    .forEach(file => runContentScript(file, context));
  vm.runInContext('var toolbar = null; var savedSel = null;', context);
  vm.runInContext('toolbar = createToolbar();', context);
  return context;
}

const bar = () => document.getElementById('gemini-ai-toolbar');
const barLabels = () => [...bar().querySelectorAll(':scope > .g-btn')].map(btn => btn.getAttribute('aria-label'));
const menu = () => bar().querySelector('.g-action-menu');
const menuRows = () => [...menu().querySelectorAll('.g-am-row')];
const menuNames = () => menuRows().map(row => row.querySelector('.g-am-name').textContent);
const menuRun = name => menuRows()
  .find(row => row.querySelector('.g-am-name').textContent === name)
  .querySelector('.g-am-run');
const menuKeys = () => menuRows().map(row => row.querySelector('.g-am-key')?.textContent ?? null);
const editButton = () => menu().querySelector('.g-am-edit');
const key = (target, keyName, init = {}) => {
  const event = new KeyboardEvent('keydown', { key: keyName, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
};

function setList(context, list) {
  const normalized = context.FanFanBaCustomActions.normalizeActionList(list);
  context.setToolbarActionList(normalized);
  return normalized;
}

describe('工具列：依動作清單顯示', () => {
  beforeEach(() => jest.clearAllMocks());

  it('還沒讀到清單時：內建三顆（提示文字不變）＋「⋯」', () => {
    loadToolbar();
    expect(barLabels()).toEqual(['翻譯', '解釋這個', '優化精進', '更多動作']);
    const more = bar().querySelector('.g-more');
    expect(more.getAttribute('aria-haspopup')).toBe('true');
    expect(more.getAttribute('aria-expanded')).toBe('false');
  });

  it('只放釘選且啟用的動作、最多 4 個；內建走 triggerAction，自訂走 runCustomAction', () => {
    const context = loadToolbar();
    setList(context, [
      { id: 'explain', builtin: true, enabled: false },
      custom('a', { pinned: true, order: 5 }),
      custom('b', { pinned: true, order: 6 }),
      custom('c', { pinned: true, order: 7 }),
      custom('d', { pinned: false, order: 8 })
    ]);
    expect(barLabels()).toEqual(['翻譯', '優化精進', '自訂a', '自訂b', '更多動作']);

    bar().querySelector('[data-action="translate"]').click();
    expect(context.triggerAction).toHaveBeenCalledWith('translate');
    bar().querySelector('[data-action-id="custom-a"]').click();
    expect(context.runCustomAction).toHaveBeenCalledWith(expect.objectContaining({ id: 'custom-a', name: '自訂a' }));
  });

  it('長難句分析預設不放工具列，只在「⋯」選單；從選單執行走 triggerAction', () => {
    const context = loadToolbar();
    for (const list of [null, []]) { // 還沒讀到清單、讀到空清單都一樣
      if (list) setList(context, list);
      expect(barLabels()).toEqual(['翻譯', '解釋這個', '優化精進', '更多動作']);
    }
    bar().querySelector('.g-more').click();
    expect(menuNames()).toContain('長難句分析');
    menuRun('長難句分析').click();
    expect(context.triggerAction).toHaveBeenCalledWith('analyze');
    expect(context.runCustomAction).not.toHaveBeenCalled();
  });
});

describe('「⋯」選單', () => {
  beforeEach(() => jest.clearAllMocks());

  it('列出全部已啟用動作，開啟後焦點在第一個；Esc 關閉並把焦點還給「⋯」', () => {
    const context = loadToolbar();
    setList(context, [{ id: 'optimize', builtin: true, enabled: false }, custom('a')]);
    bar().querySelector('.g-more').click();
    expect(menuNames()).toEqual(['翻譯', '解釋這個', '長難句分析', '自訂a']);
    expect(bar().querySelector('.g-more').getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(menuRun('翻譯'));

    key(document.activeElement, 'Escape');
    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(bar().querySelector('.g-more'));
    expect(bar().querySelector('.g-more').getAttribute('aria-expanded')).toBe('false');
  });

  it('方向鍵在動作與「編輯動作…」之間上下移動焦點，到底從頭；Enter（按鈕原生）執行並關閉選單', () => {
    const context = loadToolbar();
    setList(context, [custom('a')]);
    bar().querySelector('.g-more').click();
    key(document.activeElement, 'ArrowDown');
    expect(document.activeElement).toBe(menuRun('解釋這個'));
    key(document.activeElement, 'ArrowDown');
    key(document.activeElement, 'ArrowDown');
    key(document.activeElement, 'ArrowDown');
    expect(document.activeElement).toBe(menuRun('自訂a'));
    key(document.activeElement, 'ArrowDown');
    expect(document.activeElement).toBe(editButton());
    key(document.activeElement, 'ArrowDown');
    expect(document.activeElement).toBe(menuRun('翻譯'));
    key(document.activeElement, 'ArrowUp');
    expect(document.activeElement).toBe(editButton());

    menuRun('自訂a').click();
    expect(context.runCustomAction).toHaveBeenCalledWith(expect.objectContaining({ id: 'custom-a' }));
    expect(menu()).toBeNull();
  });

  it('每列是圖示、名稱、右邊數字鍵帽；第 10 個以後沒有鍵帽', () => {
    const context = loadToolbar();
    const extras = Array.from({ length: 7 }, (_, i) => custom(i + 1, { order: 10 + i }));
    setList(context, extras);
    bar().querySelector('.g-more').click();
    expect(menuRows()).toHaveLength(11);
    expect(menuKeys()).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', null, null]);
    const first = menuRun('翻譯');
    expect(first.querySelector('svg')).not.toBeNull();
    expect(first.getAttribute('aria-keyshortcuts')).toBe('1');
    expect(first.querySelector('.g-am-key').getAttribute('aria-hidden')).toBe('true');
    expect(menuRun('自訂7').hasAttribute('aria-keyshortcuts')).toBe(false);
    // 拖曳把手、釘選、上移、下移都不在選單裡
    expect(menu().querySelectorAll('[draggable], [data-role="pin"], [data-role="up"], [data-role="down"]')).toHaveLength(0);
  });

  it('數字鍵執行第 N 個動作並關閉選單；按鍵不往網頁傳，組合鍵與超出範圍不執行', () => {
    const context = loadToolbar();
    setList(context, [custom('a')]);
    const pageKeydown = jest.fn();
    const pageKeyup = jest.fn();
    document.addEventListener('keydown', pageKeydown);
    document.addEventListener('keyup', pageKeyup);
    try {
      bar().querySelector('.g-more').click();
      // ⌘2／Ctrl+2 是瀏覽器切分頁，不攔、不執行
      key(document.activeElement, '2', { metaKey: true });
      key(document.activeElement, '2', { ctrlKey: true });
      expect(context.triggerAction).not.toHaveBeenCalled();
      expect(menu()).not.toBeNull();
      pageKeydown.mockClear();

      // 只有 5 個動作：按 9 不執行、選單留著，但按鍵仍不往網頁傳
      const nine = key(document.activeElement, '9');
      expect(nine.defaultPrevented).toBe(true);
      expect(menu()).not.toBeNull();
      expect(pageKeydown).not.toHaveBeenCalled();

      const two = key(document.activeElement, '2');
      expect(context.triggerAction).toHaveBeenCalledWith('explain');
      expect(context.triggerAction).toHaveBeenCalledTimes(1);
      expect(menu()).toBeNull();
      expect(two.defaultPrevented).toBe(true);
      expect(pageKeydown).not.toHaveBeenCalled();
      // 選單關了，放開按鍵的 keyup 也不落到網頁
      document.body.dispatchEvent(new KeyboardEvent('keyup', { key: '2', bubbles: true }));
      expect(pageKeyup).not.toHaveBeenCalled();
      // 只擋那一次，之後網頁照常收到
      document.body.dispatchEvent(new KeyboardEvent('keyup', { key: '2', bubbles: true }));
      expect(pageKeyup).toHaveBeenCalledTimes(1);

      bar().querySelector('.g-more').click();
      key(document.activeElement, '5');
      expect(context.runCustomAction).toHaveBeenCalledWith(expect.objectContaining({ id: 'custom-a' }));
      expect(menu()).toBeNull();
    } finally {
      document.removeEventListener('keydown', pageKeydown);
      document.removeEventListener('keyup', pageKeyup);
    }
  });

  it('數字鍵只在焦點在選單裡時生效：焦點在網頁上按數字不執行', () => {
    const context = loadToolbar();
    bar().querySelector('.g-more').click();
    document.querySelector('p').dispatchEvent(new KeyboardEvent('keydown', { key: '1', bubbles: true }));
    expect(context.triggerAction).not.toHaveBeenCalled();
    expect(menu()).not.toBeNull();
  });

  it('最下面「編輯動作…」開設定頁的自訂動作分類，成功後關閉選單', async () => {
    loadToolbar();
    chrome.runtime.sendMessage.mockReturnValue(Promise.resolve({}));
    bar().querySelector('.g-more').click();
    const rows = [...menu().querySelectorAll('.g-am-run, .g-am-edit')];
    expect(rows[rows.length - 1]).toBe(editButton());
    expect(editButton().textContent).toBe('編輯動作…');
    expect(editButton().querySelector('.g-am-key')).toBeNull();
    editButton().click();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(chrome.runtime.sendMessage).toHaveBeenCalledWith({ type: 'OPEN_OPTIONS', section: 'actions' });
    expect(menu()).toBeNull();
  });

  it('「編輯動作…」訊息失敗時不靜默關閉，於按鈕顯示可見錯誤提示', async () => {
    loadToolbar();
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    chrome.runtime.sendMessage.mockReturnValue(Promise.reject(new Error('Extension context invalidated')));
    bar().querySelector('.g-more').click();
    editButton().click();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(menu()).not.toBeNull();
    expect(editButton().textContent).toContain('無法開啟設定頁');
    warnSpy.mockRestore();
  });

  it('全部動作皆停用時，開選單會聚焦「編輯動作…」且按 Esc 可關閉', () => {
    const context = loadToolbar();
    setList(context, [
      { id: 'translate', builtin: true, name: '翻譯', enabled: false, pinned: false, order: 0 },
      { id: 'explain', builtin: true, name: '解釋', enabled: false, pinned: false, order: 1 },
      { id: 'optimize', builtin: true, name: '優化', enabled: false, pinned: false, order: 2 },
      { id: 'analyze', builtin: true, name: '長難句分析', enabled: false, pinned: false, order: 3 }
    ]);
    bar().querySelector('.g-more').click();
    expect(document.activeElement).toBe(editButton());
    key(document.activeElement, 'Escape');
    expect(menu()).toBeNull();
  });

  it('工具列上限只讀 custom-actions.js 的 MAX_PINNED_ACTIONS（換成 2 就只放 2 個），缺常數時退回預設 4', () => {
    const context = loadToolbar({ maxPinned: 2 });
    setList(context, [custom('a', { pinned: true })]);
    expect(barLabels()).toEqual(['翻譯', '解釋這個', '更多動作']);

    const fallbackCtx = loadToolbar({ maxPinned: null });
    setList(fallbackCtx, [
      custom('a', { pinned: true }),
      custom('b', { pinned: true }),
      custom('c', { pinned: true })
    ]);
    // 預設上限 4（3 個內建釘選＋1 個自訂釘選）＋「更多動作」＝ 5 顆
    expect(barLabels()).toHaveLength(5);
  });

  it('選單不超出視窗：下方放不下往上開，右邊超出就往左收', () => {
    const context = loadToolbar();
    bar().getBoundingClientRect = () => ({ left: 700, right: 880, top: 600, bottom: 640, width: 180, height: 40 });
    const realRect = HTMLElement.prototype.getBoundingClientRect;
    HTMLElement.prototype.getBoundingClientRect = function rect() {
      if (this.classList?.contains('g-action-menu')) return { left: 660, right: 910, top: 646, bottom: 846, width: 250, height: 200 };
      return realRect.call(this);
    };
    try {
      bar().querySelector('.g-more').click();
      expect(menu().classList.contains('g-am-up')).toBe(true);
      expect(menu().style.right).toBe('-12px'); // 右緣 910 → 貼齊 892（視窗寬 900 − 邊距 8）
    } finally {
      HTMLElement.prototype.getBoundingClientRect = realRect;
    }
    context.hideToolbar();
    expect(menu()).toBeNull();
  });
});
