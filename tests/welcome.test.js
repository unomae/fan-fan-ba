// Onboarding checklist（2026-09-13）。step 1／2 自動偵測、step 3 使用者自己勾，
// 三者的完成狀態與「切回分頁會重新偵測」都在這裡鎖住。
// 2026-12-02 起 DOM 直接用真的 welcome.html（拿掉 <script>），新加的進度、動作鈕、
// 快捷鍵表才不會因為手寫 fixture 跟頁面不同步而假綠。
const fs = require('fs');
const path = require('path');
const WELCOME_HTML = fs.readFileSync(path.join(__dirname, '..', 'welcome.html'), 'utf8');

describe('Welcome module', () => {
  let localStore;

  // storage.js 與 welcome.js 會用 array／string 兩種形式取鍵，所以假 store 要都吃
  function pick(keys) {
    if (Array.isArray(keys)) {
      return keys.reduce((acc, key) => {
        if (key in localStore) acc[key] = localStore[key];
        return acc;
      }, {});
    }
    if (typeof keys === 'string') {
      return key0(keys);
    }
    // 物件形式＝帶預設值
    return Object.entries(keys || {}).reduce((acc, [key, fallback]) => {
      acc[key] = key in localStore ? localStore[key] : fallback;
      return acc;
    }, {});
  }

  function key0(key) {
    return key in localStore ? { [key]: localStore[key] } : {};
  }

  function setupDom() {
    const parsed = new DOMParser().parseFromString(WELCOME_HTML, 'text/html');
    parsed.querySelectorAll('script').forEach(script => script.remove());
    document.body.innerHTML = parsed.body.innerHTML;
  }

  function progress() {
    const bar = document.getElementById('progressBar');
    return {
      text: document.getElementById('progressText').textContent,
      now: bar.getAttribute('aria-valuenow'),
      min: bar.getAttribute('aria-valuemin'),
      max: bar.getAttribute('aria-valuemax')
    };
  }

  // 快捷鍵表的「目前綁定」欄：回傳表頭是否顯示，以及每列（命令名 → 文字、是否隱藏）
  function shortcutColumn() {
    const header = document.querySelector('[data-shortcut-current-col]');
    const cells = Object.fromEntries([...document.querySelectorAll('[data-shortcut-current]')]
      .map(cell => [cell.dataset.shortcutCurrent, { text: cell.textContent, hidden: cell.hidden }]));
    return { headerHidden: header.hidden, cells };
  }

  function defaultKeys(command) {
    const row = document.querySelector(`[data-shortcut-row="${command}"]`);
    return [...row.querySelectorAll('td:not([data-shortcut-current]) kbd')].map(kbd => kbd.textContent);
  }

  function stepState(name) {
    const step = document.querySelector(`[data-step="${name}"]`);
    return {
      done: step.classList.contains('is-done'),
      label: step.querySelector('[data-step-state]').textContent
    };
  }

  // click handler 是 async，click() 本身不等它跑完；要排空 microtask 才看得到寫入
  // 用 setTimeout 不用 setImmediate：jsdom 環境沒有 setImmediate（Node 有，jsdom 沒搬進來）
  const flush = () => new Promise(resolve => setTimeout(resolve, 0));

  function load() {
    // 讓 welcome.js 走 require('./storage') 那條，用真的 storage.js 配假 chrome
    delete globalThis.FanFanBaStorage;
    return require('../welcome');
  }

  beforeEach(() => {
    jest.resetModules();
    localStore = {};
    global.window.close = jest.fn();
    chrome.storage.local.get.mockImplementation(async keys => pick(keys));
    chrome.storage.local.set.mockImplementation(async values => { Object.assign(localStore, values); });
    chrome.storage.sync.get.mockImplementation(async () => ({}));
    chrome.storage.sync.remove.mockImplementation(async () => {});
    // chrome mock 在同一個測試檔內共用，呼叫紀錄要每條清掉，否則會讀到上一條的點擊
    chrome.tabs.create.mockReset();
    chrome.commands.getAll.mockReset();
    chrome.commands.getAll.mockResolvedValue([]);
    setupDom();
  });

  it('should open options page when settings clicked', async () => {
    const welcome = load();
    await welcome.refreshSteps();
    document.getElementById('btnSettings').click();
    expect(chrome.runtime.openOptionsPage).toHaveBeenCalled();
  });

  it('should close window when close clicked', async () => {
    const welcome = load();
    await welcome.refreshSteps();
    document.getElementById('btnClose').click();
    expect(window.close).toHaveBeenCalled();
  });

  it('三個 step 在全新安裝時都顯示未完成', async () => {
    const welcome = load();
    await welcome.refreshSteps();

    expect(stepState('apikey')).toEqual({ done: false, label: '還沒設定' });
    expect(stepState('firstuse')).toEqual({ done: false, label: '還沒用過' });
    expect(stepState('obsidian')).toEqual({ done: false, label: '標記完成' });
  });

  it('預設模型的 API Key 設好就自動勾掉 step 1', async () => {
    localStore.groqApiKey = 'gsk_dummy';
    const welcome = load();
    await welcome.refreshSteps();

    expect(stepState('apikey')).toEqual({ done: true, label: '已設定' });
    // 設了 key 不代表用過，step 2 不該連坐
    expect(stepState('firstuse').done).toBe(false);
  });

  it('只填另一家金鑰仍需設定預設模型', async () => {
    localStore.apiKey = 'AIza-dummy';
    const welcome = load();
    await welcome.refreshSteps();
    expect(stepState('apikey').done).toBe(false);
    chrome.storage.sync.get.mockResolvedValue({ model: 'gemini-3.8-flash' });
    await welcome.refreshSteps();
    expect(stepState('apikey').done).toBe(true);
  });

  it('自訂端點除了金鑰還需要網址和模型名', async () => {
    const model = require('../models').CUSTOM_ENDPOINT_MODEL;
    chrome.storage.sync.get.mockResolvedValue({ model });
    localStore.customApiKey = 'sk-dummy';
    const welcome = load();
    await welcome.refreshSteps();
    expect(stepState('apikey').done).toBe(false);
    chrome.storage.sync.get.mockResolvedValue({ model, customApiBase: 'https://example.test/v1', customModelName: 'sample' });
    await welcome.refreshSteps();

    expect(stepState('apikey')).toEqual({ done: true, label: '已設定' });
  });

  it('用過任一動作（含全文翻譯）就自動勾掉 step 2', async () => {
    localStore.fanFanBaDiagnostics = {
      since: '2026-09-13T00:00:00.000Z',
      actions: { translate: 0, explain: 0, optimize: 0 },
      pageTranslations: 2,
      errors: 0
    };
    const welcome = load();
    await welcome.refreshSteps();

    expect(stepState('firstuse')).toEqual({ done: true, label: '已用過' });
  });

  it('計數全為 0 時 step 2 維持未完成（不得把有紀錄當成用過）', async () => {
    localStore.fanFanBaDiagnostics = {
      since: '2026-09-13T00:00:00.000Z',
      actions: { translate: 0, explain: 0, optimize: 0 },
      pageTranslations: 0,
      errors: 5
    };
    const welcome = load();
    await welcome.refreshSteps();

    expect(stepState('firstuse').done).toBe(false);
  });

  it('step 3 可手動勾、會寫進 storage，再點一次可取消', async () => {
    const welcome = load();
    await welcome.refreshSteps();

    document.querySelector('[data-step-toggle]').click();
    await flush();
    expect(localStore[welcome.ONBOARDING_KEY]).toEqual({ obsidianDone: true });
    // handler 自己會重繪，這裡再跑一次只是確保斷言讀到的是最終狀態
    await welcome.refreshSteps();
    expect(stepState('obsidian')).toEqual({ done: true, label: '已完成' });

    document.querySelector('[data-step-toggle]').click();
    await flush();
    expect(localStore[welcome.ONBOARDING_KEY]).toEqual({ obsidianDone: false });
    await welcome.refreshSteps();
    expect(stepState('obsidian').done).toBe(false);
  });

  it('切回分頁會重新偵測（設完 key 回來這頁要看到已設定）', async () => {
    const welcome = load();
    await welcome.refreshSteps();
    expect(stepState('apikey').done).toBe(false);

    // 使用者去設定頁填了 key
    localStore.groqApiKey = 'gsk_dummy';
    Object.defineProperty(document, 'hidden', { value: false, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    // 刻意**不**手動呼叫 refreshSteps：這條要驗的就是 listener 自己會重算。
    // 補一次就會變成「listener 拿掉也照樣綠」的假鎖（2026-09-13 實際踩過）。
    await flush();

    expect(stepState('apikey')).toEqual({ done: true, label: '已設定' });
  });

  it('分頁被隱藏時不重算（避免切走也白跑一輪）', async () => {
    const welcome = load();
    await welcome.refreshSteps();

    localStore.groqApiKey = 'gsk_dummy';
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    await flush();

    expect(stepState('apikey').done).toBe(false);
  });

  it('storage 讀不到時不炸，三個 step 都顯示未完成', async () => {
    chrome.storage.local.get.mockImplementation(async () => { throw new Error('storage 掛了'); });
    const welcome = load();

    // 不得 reject：載入時就會跑一次，rejection 沒人接會讓整頁炸掉
    await expect(welcome.refreshSteps()).resolves.toBeUndefined();
    expect(stepState('apikey')).toEqual({ done: false, label: '還沒設定' });
    expect(stepState('firstuse')).toEqual({ done: false, label: '還沒用過' });
    expect(stepState('obsidian')).toEqual({ done: false, label: '標記完成' });
    expect(progress()).toMatchObject({ text: '已完成 0／3', now: '0' });
  });

  // ── 5-1 完成進度 ──
  it('進度：全未完成時顯示「已完成 0／3」', async () => {
    const welcome = load();
    await welcome.refreshSteps();

    expect(progress()).toEqual({ text: '已完成 0／3', now: '0', min: '0', max: '3' });
    expect(document.getElementById('progressBar').getAttribute('role')).toBe('progressbar');
    expect(document.getElementById('progressBar').getAttribute('aria-label')).toBeTruthy();
  });

  it('進度：只完成金鑰時顯示「已完成 1／3」', async () => {
    localStore.groqApiKey = 'gsk_dummy';
    const welcome = load();
    await welcome.refreshSteps();

    expect(progress()).toEqual({ text: '已完成 1／3', now: '1', min: '0', max: '3' });
  });

  it('進度：三步都完成時改成「三個步驟都完成了」', async () => {
    localStore.groqApiKey = 'gsk_dummy';
    localStore.fanFanBaDiagnostics = {
      since: '2026-09-13T00:00:00.000Z',
      actions: { translate: 1, explain: 0, optimize: 0 },
      pageTranslations: 0,
      errors: 0
    };
    // 要在 load() 前寫好：load 時 wireUp 自己就會跑一次 refreshSteps
    localStore.fanFanBaOnboarding = { obsidianDone: true };
    const welcome = load();
    expect(welcome.ONBOARDING_KEY).toBe('fanFanBaOnboarding');
    await welcome.refreshSteps();

    expect(progress()).toEqual({ text: '三個步驟都完成了', now: '3', min: '0', max: '3' });
  });

  it('進度：手動勾 step 3 後進度跟著更新', async () => {
    const welcome = load();
    await welcome.refreshSteps();
    expect(progress().now).toBe('0');

    document.querySelector('[data-step-toggle]').click();
    await flush();
    await flush();
    expect(progress()).toMatchObject({ text: '已完成 1／3', now: '1' });
  });

  // ── 5-1 每步的動作鈕 ──
  it('「設定金鑰」優先走 OPEN_OPTIONS 重用設定頁並開到模型與金鑰分類，失敗才退回 tabs.create', async () => {
    chrome.runtime.sendMessage.mockReset().mockResolvedValueOnce({});
    const welcome = load();
    await welcome.refreshSteps();

    const button = document.getElementById('btnStepApikey');
    expect(button.textContent).toBe('設定金鑰');
    button.click();
    await flush();
    expect(chrome.runtime.sendMessage).toHaveBeenCalledWith({ type: 'OPEN_OPTIONS', section: 'model' });
    expect(chrome.tabs.create).not.toHaveBeenCalled();

    chrome.runtime.sendMessage.mockRejectedValueOnce(new Error('sw unavailable'));
    button.click();
    await flush();
    expect(chrome.tabs.create).toHaveBeenCalledWith({ url: 'chrome-extension://mock-id/options.html#model' });
  });

  it('金鑰設好後按鈕改成「修改金鑰」（不跟狀態標籤的「已設定」重複），仍可點回設定頁', async () => {
    localStore.groqApiKey = 'gsk_dummy';
    chrome.runtime.sendMessage.mockReset().mockResolvedValueOnce({});
    const welcome = load();
    await welcome.refreshSteps();

    const button = document.getElementById('btnStepApikey');
    expect(button.textContent).toBe('修改金鑰');
    expect(button.disabled).toBe(false);
    button.click();
    await flush();
    expect(chrome.runtime.sendMessage).toHaveBeenCalledWith({ type: 'OPEN_OPTIONS', section: 'model' });
  });

  it('「設定 Obsidian」開到設定頁的 Obsidian 分類，「標記完成」仍在', async () => {
    chrome.runtime.sendMessage.mockReset().mockResolvedValueOnce({});
    const welcome = load();
    await welcome.refreshSteps();

    document.getElementById('btnStepObsidian').click();
    await flush();
    expect(chrome.runtime.sendMessage).toHaveBeenCalledWith({ type: 'OPEN_OPTIONS', section: 'obsidian' });
    expect(document.querySelector('[data-step="obsidian"] [data-step-toggle]')).not.toBeNull();
  });

  it('步驟 2 的示意圖對輔助科技隱藏', () => {
    load();
    const demo = document.querySelector('[data-step="firstuse"] .demo');
    expect(demo).not.toBeNull();
    expect(demo.getAttribute('aria-hidden')).toBe('true');
  });

  // ── 5-2 快捷鍵表 ──
  it('快捷鍵表：有綁定時「目前綁定」欄顯示瀏覽器實際的鍵', async () => {
    chrome.commands.getAll.mockResolvedValue([
      { name: '_execute_action', shortcut: '' },
      { name: 'translate-selection', description: '翻譯選取文字', shortcut: 'Ctrl+Shift+Y' },
      { name: 'toggle-page-translation', description: '切換全文翻譯', shortcut: 'Alt+A' }
    ]);
    load();
    await flush();

    expect(shortcutColumn()).toEqual({
      headerHidden: false,
      cells: {
        'translate-selection': { text: 'Ctrl+Shift+Y', hidden: false },
        'toggle-page-translation': { text: 'Alt+A', hidden: false }
      }
    });
    expect(document.querySelector('[data-shortcut-current="translate-selection"] kbd').textContent).toBe('Ctrl+Shift+Y');
    expect(defaultKeys('translate-selection')).toEqual(['Alt+S', '⌃⇧S']);
    expect(defaultKeys('toggle-page-translation')).toEqual(['Alt+A', '⌃⇧A']);
  });

  it('快捷鍵表：沒綁上的命令寫「未設定」', async () => {
    chrome.commands.getAll.mockResolvedValue([
      { name: 'translate-selection', description: '翻譯選取文字', shortcut: '' },
      { name: 'toggle-page-translation', description: '切換全文翻譯', shortcut: 'Alt+A' }
    ]);
    load();
    await flush();

    expect(shortcutColumn()).toEqual({
      headerHidden: false,
      cells: {
        'translate-selection': { text: '未設定', hidden: false },
        'toggle-page-translation': { text: 'Alt+A', hidden: false }
      }
    });
  });

  it('快捷鍵表：getAll 丟例外時整欄「目前綁定」不顯示，預設兩欄照常', async () => {
    chrome.commands.getAll.mockRejectedValue(new Error('commands 掛了'));
    load();
    await flush();

    expect(shortcutColumn()).toEqual({
      headerHidden: true,
      cells: {
        'translate-selection': { text: '', hidden: true },
        'toggle-page-translation': { text: '', hidden: true }
      }
    });
    expect(defaultKeys('translate-selection')).toEqual(['Alt+S', '⌃⇧S']);
  });

  it('快捷鍵表：getAll 不存在時同樣只留預設兩欄', async () => {
    const original = chrome.commands.getAll;
    delete chrome.commands.getAll;
    try {
      load();
      await flush();
      expect(shortcutColumn().headerHidden).toBe(true);
      expect(Object.values(shortcutColumn().cells).every(cell => cell.hidden)).toBe(true);
    } finally {
      chrome.commands.getAll = original;
    }
  });

  it('快捷鍵表有 caption 與 scope 標示', () => {
    load();
    const table = document.querySelector('.shortcut-table');
    expect(table.querySelector('caption').textContent).toBeTruthy();
    expect(table.querySelectorAll('thead th[scope="col"]')).toHaveLength(4);
    expect(table.querySelectorAll('tbody th[scope="row"]')).toHaveLength(2);
    // 窄版堆疊時表頭收起，每個值旁邊的可見標籤靠 data-label，且要跟表頭文字一致
    const headers = [...table.querySelectorAll('thead th')].slice(1).map(th => th.textContent);
    table.querySelectorAll('tbody tr').forEach(row => {
      expect([...row.querySelectorAll('td')].map(td => td.dataset.label)).toEqual(headers);
    });
  });

  it('「更改快捷鍵」開 chrome://extensions/shortcuts', () => {
    load();
    document.getElementById('btnShortcuts').click();
    expect(chrome.tabs.create).toHaveBeenCalledWith({ url: 'chrome://extensions/shortcuts' });
  });
});
