const fs = require('fs');
const path = require('path');
const vm = require('vm');

const readRepoFile = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

describe('Popup module', () => {
  beforeAll(() => {
    document.body.innerHTML = `
      <section id="vocabSummary">
        <p id="summaryDate"></p><p id="summaryTitle">讀取中…</p><p id="summarySub"></p>
        <div id="summaryChart" role="list" hidden></div>
      </section>
      <button id="openLibrary" aria-describedby="openLibraryStatus" disabled>單字本</button>
      <p id="openLibraryStatus" hidden></p>
      <button id="pdfToggle" aria-expanded="false" aria-controls="pdfOptions"></button>
      <div id="pdfOptions" hidden><button id="openCurrentPdf"></button><button id="openLocalPdf"></button></div>
      <p id="pdfPopupStatus" hidden></p>
      <span id="currentModelName"></span>
      <button id="toggleModelList" aria-expanded="false" aria-controls="modelList"></button>
      <div id="modelList" hidden></div>
      <div id="keyAlert" hidden><span id="keyAlertText"></span><button id="keyAlertAction"></button></div>
      <button id="openOptions"></button>
      <div id="shortcutList"></div>
      <button id="openShortcuts"></button>
    `;
    // popup.html 以 <script src="content/vocabulary.js"> 載入同一份檔；測試照樣把真檔的 summarizeVocabulary 放到全域
    global.summarizeVocabulary = new Function(`${readRepoFile('content/vocabulary.js')}\nreturn summarizeVocabulary;`)();
    global.popupModule = require('../popup');
  });

  describe('keyless provider', () => {
    it('treats the builtin model as ready without any API key', () => {
      expect(global.popupModule.getApiKeyStatus('builtin:translator', {})).toEqual({ provider: 'builtin', hasKey: true });
    });
  });

  describe('MODELS', () => {
    // 原本只驗 length > 0——少一顆模型照樣綠，等於沒鎖。清冊內容的正本鎖在
    // models-registry.test.js「模型清冊完整性」；這裡只確認 popup 拿到的是同一份五顆。
    it('should expose the same six models as the registry', () => {
      expect(global.popupModule.MODELS).toBeDefined();
      expect(global.popupModule.MODELS.map(entry => entry.id)).toEqual([
        'groq:openai/gpt-oss-120b',
        'gemini-3.8-flash',
        'gemini-3.5-flash-lite',
        'openrouter:google/gemma-4-31b-it:free',
        'builtin:translator',
        'custom:endpoint'
      ]);
    });
  });

  // 只能全文翻譯的模型（瀏覽器內建）若被選成主模型，選字翻譯／解釋／優化會全部被背景端拒絕；
  // 設定頁主選單已排除它，popup 的快選也要排除
  describe('renderModels', () => {
    it('不列出只能全文翻譯的模型', () => {
      global.popupModule.renderModels('groq:openai/gpt-oss-120b');
      const names = [...document.querySelectorAll('#modelList .model-item .model-name')].map(el => el.textContent);
      const pageOnly = global.popupModule.MODELS.filter(m => m.pageTranslationOnly);
      expect(pageOnly.length).toBeGreaterThan(0);
      pageOnly.forEach(m => expect(names).not.toContain(m.name));
      expect(names).toHaveLength(global.popupModule.MODELS.length - pageOnly.length);
    });
  });

  describe('renderKeyAlert', () => {
    it('選的模型有金鑰時不顯示提醒', () => {
      global.popupModule.renderKeyAlert(global.popupModule.MODELS[0].id, { groqApiKey: 'gsk_test' });
      expect(document.getElementById('keyAlert').hidden).toBe(true);
    });

    it('缺金鑰時點名缺哪一家', () => {
      global.popupModule.renderKeyAlert(global.popupModule.MODELS[0].id, {});
      expect(document.getElementById('keyAlert').hidden).toBe(false);
      expect(document.getElementById('keyAlertText').textContent).toBe('選字等功能缺少 Groq API Key');
    });

    it('「填寫金鑰」優先透過 OPEN_OPTIONS 重用設定頁並跳到模型分類，失敗才退回 tabs.create', async () => {
      chrome.runtime.getURL = jest.fn(path => `chrome-extension://id/${path}`);
      chrome.runtime.sendMessage.mockReset().mockResolvedValueOnce({});
      chrome.tabs.create.mockReset();
      document.getElementById('keyAlertAction').click();
      await Promise.resolve();
      expect(chrome.runtime.sendMessage).toHaveBeenCalledWith({ type: 'OPEN_OPTIONS', section: 'model' });
      expect(chrome.tabs.create).not.toHaveBeenCalled();

      chrome.runtime.sendMessage.mockRejectedValueOnce(new Error('sw sleeping'));
      document.getElementById('keyAlertAction').click();
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(chrome.tabs.create).toHaveBeenCalledWith({ url: 'chrome-extension://id/options.html#model' });
    });
  });

  describe('全文翻譯主按鈕', () => {
    const builtin = { model: 'builtin:translator' };
    const cloud = { model: 'groq:openai/gpt-oss-120b' };
    const idle = { documentKey: 'document-1', active: false };
    const active = { ...idle, active: true, ...builtin, message: '翻譯中 0/1' };
    const action = () => document.getElementById('pageTranslationAction');
    const status = () => document.getElementById('pageTranslationStatus').textContent;
    let current;

    beforeEach(() => {
      jest.useFakeTimers();
      document.body.insertAdjacentHTML('beforeend', `
        <div id="pageTranslationFixture">
          <button id="pageTranslationAction" disabled></button>
          <p id="pageTranslationRoute"></p><p id="pageTranslationStatus" role="status"></p>
        </div>`);
      current = idle;
      chrome.tabs.query.mockReset().mockResolvedValue([{ id: 7 }]);
      chrome.runtime.sendMessage.mockReset().mockResolvedValue(builtin);
      chrome.tabs.sendMessage.mockReset().mockImplementation(async (_tab, message) => {
        if (message.action === 'start') current = active;
        if (message.action === 'restore') current = idle;
        return current;
      });
    });

    afterEach(() => {
      jest.clearAllTimers();
      jest.useRealTimers();
      document.getElementById('pageTranslationFixture').remove();
    });

    it('顯示裝置端路由，明確向 top frame 開始和還原', async () => {
      await global.popupModule.refreshPopupPageTranslation();
      expect(action().disabled).toBe(false);
      expect(document.getElementById('pageTranslationRoute').textContent).toContain('裝置端');
      await global.popupModule.runPopupPageTranslation();
      expect(chrome.tabs.sendMessage).toHaveBeenCalledWith(7, {
        type: 'FFB_POPUP_PAGE', action: 'start', documentKey: 'document-1', ...builtin
      }, { frameId: 0 });
      expect(action().textContent).toBe('還原原文');
      await global.popupModule.runPopupPageTranslation();
      expect(status()).toBe('已還原原文。');
    });

    it('顯示過裝置端後改成雲端時，首次點擊只更新路由', async () => {
      await global.popupModule.refreshPopupPageTranslation();
      chrome.runtime.sendMessage.mockResolvedValue(cloud);
      await global.popupModule.runPopupPageTranslation();
      expect(chrome.tabs.sendMessage.mock.calls.every(([, message]) => message.action === 'status')).toBe(true);
      expect(document.getElementById('pageTranslationRoute').textContent).toBe('雲端：Groq');
      expect(status()).toContain('請再確認');
    });

    it('分頁已換文件或無法使用時，不送出翻譯動作', async () => {
      await global.popupModule.refreshPopupPageTranslation();
      current = { ...idle, documentKey: 'document-2' };
      await global.popupModule.runPopupPageTranslation();
      expect(chrome.tabs.sendMessage.mock.calls.every(([, message]) => message.action === 'status')).toBe(true);
      current = { paused: true };
      await global.popupModule.refreshPopupPageTranslation();
      expect(action().disabled).toBe(true);
      expect(status()).toContain('停用');
    });

    it('現有工作階段的錯誤在重開 Popup 後仍可看到和還原', async () => {
      current = { ...active, message: '1 段翻譯失敗，可在頁面查看原因並重試。' };
      await global.popupModule.refreshPopupPageTranslation();
      expect(chrome.runtime.sendMessage).not.toHaveBeenCalled();
      expect(action().disabled).toBe(false);
      expect(action().textContent).toBe('還原原文');
      expect(status()).toContain('1 段翻譯失敗');
    });
  });

  describe('快捷鍵', () => {
    beforeEach(() => jest.clearAllMocks());

    const rows = () => [...document.querySelectorAll('#shortcutList .shortcut-row')]
      .map(row => [...row.children].map(el => el.textContent));

    it('顯示瀏覽器實際綁定的鍵，沒綁上就顯示「未設定」', () => {
      global.popupModule.renderShortcuts([
        { name: '_execute_action', shortcut: '', description: '' },
        { name: 'toggle-page-translation', shortcut: 'Alt+A', description: '切換全文翻譯' },
        { name: 'translate-selection', shortcut: '', description: '翻譯選取文字' }
      ]);
      expect(rows()).toEqual([['翻譯選取文字', '未設定'], ['切換全文翻譯', 'Alt+A']]);
      expect(document.querySelector('.shortcut-key.unset').textContent).toBe('未設定');
    });

    it('指令描述含 HTML 也只當文字顯示', () => {
      global.popupModule.renderShortcuts([{ name: 'translate-selection', shortcut: 'Alt+S', description: '<img src=x onerror=alert(1)>' }]);
      expect(document.querySelector('#shortcutList img')).toBeNull();
    });

    it('讀不到 commands API 時回空清單，不讓 popup 壞掉', async () => {
      chrome.commands.getAll.mockRejectedValueOnce(new Error('unavailable'));
      await expect(global.popupModule.loadShortcuts()).resolves.toEqual([]);
    });

    it('「變更快捷鍵」用 tabs.create 開 chrome://extensions/shortcuts', () => {
      document.getElementById('openShortcuts').click();
      expect(chrome.tabs.create).toHaveBeenCalledWith({ url: 'chrome://extensions/shortcuts' });
    });
  });

  // ── 今日摘要（4-2）──────────────────────────────────
  // 台北時間 2026-12-02（星期三）中午；近 7 天是 11-26（四）到 12-02（三）
  const NOW = Date.parse('2026-12-02T04:00:00.000Z');
  const PAST = '2026-11-30T00:00:00.000Z';
  const FUTURE = '2026-12-20T00:00:00.000Z';
  const word = (id, date, nextReviewAt) => ({
    id, word: id, status: 'learning', createdAt: `${date}T04:00:00.000Z`, nextReviewAt
  });
  // 今天 4 個（2 個到期）、12-01 兩個、11-29 一個、週外一個（到期）→ today 4、due 3、week [0,0,0,1,0,2,4]
  const SAMPLE = [
    word('a', '2026-12-02', PAST), word('b', '2026-12-02', PAST),
    word('c', '2026-12-02', FUTURE), word('d', '2026-12-02', FUTURE),
    word('e', '2026-12-01', FUTURE), word('f', '2026-12-01', FUTURE),
    word('g', '2026-11-29', FUTURE), word('h', '2026-11-20', PAST)
  ];
  const summaryText = () => document.getElementById('vocabSummary').textContent;
  const text = id => document.getElementById(id).textContent;
  const bars = () => [...document.querySelectorAll('#summaryChart .summary-bar')];
  const loadSummary = async response => {
    chrome.runtime.sendMessage.mockReset();
    if (response instanceof Error) chrome.runtime.sendMessage.mockRejectedValue(response);
    else chrome.runtime.sendMessage.mockResolvedValue(response);
    return global.popupModule.loadPopupVocabSummary(NOW);
  };

  describe('今日摘要', () => {
    it('有資料：日期、今天收幾個、幾個待複習，向背景讀 list', async () => {
      await loadSummary({ ok: true, items: SAMPLE });
      expect(chrome.runtime.sendMessage).toHaveBeenCalledWith({ type: 'VOCABULARY_STORE', action: 'list' });
      expect(text('summaryDate')).toBe('12 月 2 日 星期三');
      expect(text('summaryTitle')).toBe('今天收了 4 個字');
      expect(text('summarySub')).toBe('3 個等你複習');
    });

    it('長條高度跟數量成比例，最大值滿高、0 留 2px，今天那根有標記，且不被 role="img" 遮蔽子元素說明', async () => {
      await loadSummary({ ok: true, items: SAMPLE });
      const chart = document.getElementById('summaryChart');
      expect(chart.hidden).toBe(false);
      expect(chart.getAttribute('role')).toBe('list');
      expect(chart.getAttribute('aria-label')).toBe('近 7 天新收單字：共 7 個，今天 4 個');
      const cols = [...chart.querySelectorAll('.summary-bar-col')];
      expect(cols.every(col => col.getAttribute('role') === 'listitem')).toBe(true);
      expect(cols[3].getAttribute('aria-label')).toBe('星期日，1 個');
      expect(bars().map(bar => bar.style.height)).toEqual(['2px', '2px', '2px', '9px', '2px', '18px', '36px']);
      expect(bars().map(bar => bar.classList.contains('is-today'))).toEqual([false, false, false, false, false, false, true]);
      expect([...chart.querySelectorAll('.summary-day')].map(el => el.textContent)).toEqual(['四', '五', '六', '日', '一', '二', '三']);
      expect(bars()[3].getAttribute('aria-label')).toBe('星期日，1 個');
      expect(bars()[3].title).toBe('星期日，1 個');
    });

    it('缺 createdAt 的舊單字，今日標題與 7 天長條圖今天那根數字一致', async () => {
      const legacy = [{ id: 'en:old', word: 'old', status: 'learning', lastSeenAt: '2026-12-02T03:00:00.000Z' }];
      await loadSummary({ ok: true, items: legacy });
      expect(text('summaryTitle')).toBe('今天收了 1 個字');
      const chart = document.getElementById('summaryChart');
      expect(chart.hidden).toBe(false);
      expect(chart.getAttribute('aria-label')).toBe('近 7 天新收單字：共 1 個，今天 1 個');
    });

    it('今天沒收、沒有到期：換成對應文案；近 7 天全 0 不畫圖', async () => {
      await loadSummary({ ok: true, items: [word('old', '2026-11-01', FUTURE)] });
      expect(text('summaryTitle')).toBe('今天還沒收新的字');
      expect(text('summarySub')).toBe('沒有待複習的字');
      expect(document.getElementById('summaryChart').hidden).toBe(true);
      expect(bars()).toHaveLength(0);
    });

    it('空單字本：說明怎麼收，不畫圖', async () => {
      await loadSummary({ ok: true, items: [] });
      expect(text('summaryTitle')).toBe('還沒有收藏單字');
      expect(text('summarySub')).toBe('查單字時按結果卡上的「收藏」就會收進來');
      expect([...document.querySelectorAll('#summarySub span')].map(span => span.textContent))
        .toEqual(['查單字時按結果卡上的', '「收藏」就會收進來']);
      expect(document.getElementById('summaryChart').hidden).toBe(true);
    });

    it.each([
      ['訊息 reject', new Error('no receiver')],
      ['ok 不是 true', { ok: false, error: '請求來源不正確' }],
      ['沒有回應', undefined]
    ])('讀取失敗（%s）：顯示讀不到，摘要區沒有任何數字', async (_label, response) => {
      await loadSummary({ ok: true, items: SAMPLE });
      await loadSummary(response);
      expect(text('summaryTitle')).toBe('單字資料暫時讀不到');
      expect(summaryText()).not.toMatch(/\d/);
      expect(document.getElementById('summaryChart').hidden).toBe(true);
    });

    it('sendMessage 同步丟例外也當讀取失敗', async () => {
      chrome.runtime.sendMessage.mockReset().mockImplementation(() => { throw new Error('context invalidated'); });
      await global.popupModule.loadPopupVocabSummary(NOW);
      expect(text('summaryTitle')).toBe('單字資料暫時讀不到');
    });

    it('讀取中：只顯示讀取中，沒有數字', () => {
      global.popupModule.renderVocabSummary({ status: 'loading' });
      expect(text('summaryTitle')).toBe('讀取中…');
      expect(summaryText()).not.toMatch(/\d/);
    });
  });

  // ── 模型收合列（4-1）────────────────────────────────
  describe('模型收合列', () => {
    const list = () => document.getElementById('modelList');
    const toggle = () => document.getElementById('toggleModelList');
    const flush = () => new Promise(resolve => setTimeout(resolve, 0));

    it('預設收合，列上顯示目前模型名稱；按「更換」展開', () => {
      global.popupModule.renderModels('groq:openai/gpt-oss-120b');
      global.popupModule.setModelListExpanded(false);
      expect(list().hidden).toBe(true);
      expect(toggle().getAttribute('aria-expanded')).toBe('false');
      expect(text('currentModelName')).toBe(global.popupModule.MODELS[0].name);
      toggle().click();
      expect(list().hidden).toBe(false);
      expect(toggle().getAttribute('aria-expanded')).toBe('true');
      expect(list().querySelector('[aria-checked="true"]')).not.toBeNull();
    });

    it('展開後依 Chrome 實際高度縮短清單，PDF 與停用提示也計入，收合時還原留白', () => {
      const popup = global.popupModule;
      popup.renderModels(popup.MODELS[0].id);
      popup.setPdfOptionsExpanded(false);
      const originalHeight = window.innerHeight;
      const resize = height => {
        window.innerHeight = height;
        window.dispatchEvent(new Event('resize'));
      };
      // 重播 1280×600 的實測值。jsdom 不排版，模擬清單與其他區塊所占的高度。
      let notice = 0;
      const modelHeight = jest.spyOn(list(), 'offsetHeight', 'get')
        .mockImplementation(() => parseInt(list().style.maxHeight, 10) || 240);
      const item = jest.spyOn(list().firstElementChild, 'getBoundingClientRect').mockReturnValue({ height: 53 });
      const bodyHeight = jest.spyOn(document.body, 'offsetHeight', 'get').mockImplementation(() =>
        374 + list().offsetHeight + notice + (document.getElementById('pdfOptions').hidden ? 0 : 32)
        - (document.body.classList.contains('compact-models') ? 24 : 0));
      try {
        window.innerHeight = 372;
        popup.setModelListExpanded(true);
        expect(list().style.maxHeight).toBe('222px');
        resize(498);
        expect(list().style.maxHeight).toBe('124px');
        popup.setPdfOptionsExpanded(true);
        expect(list().style.maxHeight).toBe('92px');
        notice = 50;
        resize(498);
        expect(list().offsetHeight).toBeGreaterThanOrEqual(53);
        expect(document.body.offsetHeight).toBeLessThanOrEqual(498);
        expect(document.body.classList.contains('compact-models')).toBe(true);
        popup.setModelListExpanded(false);
        expect(document.body.classList.contains('compact-models')).toBe(false);
        popup.setModelListExpanded(true);
        resize(596);
        expect(list().style.maxHeight).toBe('140px');
      } finally {
        resize(originalHeight);
        popup.setModelListExpanded(false);
        popup.setPdfOptionsExpanded(false);
        bodyHeight.mockRestore();
        item.mockRestore();
        modelHeight.mockRestore();
      }
    });

    it('放大文字時依最高選項決定捲動區，收合前就超高也能切換回單層捲動', () => {
      const popup = global.popupModule;
      popup.renderModels(popup.MODELS[0].id);
      popup.setModelListExpanded(false);
      const originalHeight = window.innerHeight;
      const models = list().querySelectorAll('.model-item');
      const first = jest.spyOn(models[0], 'getBoundingClientRect').mockReturnValue({ height: 72 });
      const wrapped = jest.spyOn(models[2], 'getBoundingClientRect').mockReturnValue({ height: 128 });
      const body = jest.spyOn(document.body, 'offsetHeight', 'get').mockReturnValue(400);
      const initial = jest.spyOn(document.body, 'scrollHeight', 'get').mockReturnValue(400);
      models[0].scrollIntoView = jest.fn();
      try {
        window.innerHeight = 378;
        popup.setModelListExpanded(true);
        expect(list().style.maxHeight).toBe('none');
        expect(models[0].scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });

        // 剩 98px，第一列放得下，但第三列換行後仍會被裁切。
        window.innerHeight = 498;
        window.dispatchEvent(new Event('resize'));
        expect(list().style.maxHeight).toBe('none');
        window.innerHeight = 596;
        window.dispatchEvent(new Event('resize'));
        expect(list().style.maxHeight).toBe('196px');
      } finally {
        window.innerHeight = originalHeight;
        window.dispatchEvent(new Event('resize'));
        popup.setModelListExpanded(false);
        initial.mockRestore();
        body.mockRestore();
        first.mockRestore();
        wrapped.mockRestore();
      }
    });

    it('方向鍵切換且清單只留一個 Tab 停靠點，Esc 回到更換', async () => {
      global.popupModule.renderModels(global.popupModule.MODELS[0].id);
      global.popupModule.setModelListExpanded(true);
      const first = list().querySelector('[aria-checked="true"]');
      first.focus();
      first.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      await flush();
      const next = list().querySelector('[aria-checked="true"]');
      expect(next).not.toBe(first);
      expect([...list().querySelectorAll('[tabindex="0"]')]).toEqual([next]);
      expect(document.activeElement).toBe(next);
      expect(list().hidden).toBe(false);
      next.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      expect(document.activeElement).toBe(toggle());
      expect(list().hidden).toBe(true);
    });

    it('選完自動收起，名稱跟著更新', async () => {
      global.popupModule.renderModels('groq:openai/gpt-oss-120b');
      toggle().click();
      const target = global.popupModule.MODELS[1];
      const item = [...list().querySelectorAll('.model-item')]
        .find(el => el.querySelector('.model-name').textContent === target.name);
      item.click();
      await flush();
      expect(chrome.storage.sync.set).toHaveBeenCalledWith({ model: target.id }, expect.any(Function));
      expect(list().hidden).toBe(true);
      expect(toggle().getAttribute('aria-expanded')).toBe('false');
      expect(text('currentModelName')).toBe(target.name);
      expect(item.getAttribute('aria-checked')).toBe('true');
    });
  });

  // ── 開 PDF 收合（4-1）───────────────────────────────
  describe('開 PDF', () => {
    it('預設收合，展開後兩個選項可按', async () => {
      const toggle = document.getElementById('pdfToggle');
      const options = document.getElementById('pdfOptions');
      global.popupModule.setPdfOptionsExpanded(false);
      expect(options.hidden).toBe(true);
      toggle.click();
      expect(options.hidden).toBe(false);
      expect(toggle.getAttribute('aria-expanded')).toBe('true');

      chrome.runtime.getURL = jest.fn(file => `chrome-extension://id/${file}`);
      chrome.tabs.create.mockReset().mockResolvedValue({});
      document.getElementById('openLocalPdf').click();
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(chrome.tabs.create).toHaveBeenCalledWith({ url: 'chrome-extension://id/reader/pdf.html' });

      chrome.tabs.query.mockReset().mockResolvedValue([{ id: 9 }]);
      chrome.runtime.sendMessage.mockReset().mockResolvedValue({ ok: true });
      document.getElementById('openCurrentPdf').click();
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(chrome.runtime.sendMessage).toHaveBeenCalledWith({ type: 'OPEN_CURRENT_PDF', tabId: 9 });

      toggle.click();
      expect(options.hidden).toBe(true);
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
    });
  });

  // ── 版面：全彈窗只有一顆實心主按鈕（4-1）────────────
  describe('popup.html 版面', () => {
    const html = readRepoFile('popup.html');
    const doc = new DOMParser().parseFromString(html, 'text/html');

    it('只有「翻譯這一頁」是實心主按鈕', () => {
      const primary = [...doc.querySelectorAll('.primary-button')];
      expect(primary.map(el => el.id)).toEqual(['pageTranslationAction']);
      // 實心綠底只能出現在 .primary-button 的規則裡
      const css = [...doc.querySelectorAll('style')].map(el => el.textContent).join('\n');
      const solidRules = css.split('}').filter(rule => /background:\s*var\(--accent-solid/.test(rule));
      expect(solidRules.length).toBeGreaterThan(0);
      solidRules.forEach(rule => expect(rule.split('{')[0]).toContain('.primary-button'));
    });

    it('PDF 與模型清單預設收合，展開鈕帶 aria-expanded／aria-controls', () => {
      expect(doc.getElementById('pdfOptions').hidden).toBe(true);
      expect(doc.getElementById('pdfToggle').getAttribute('aria-expanded')).toBe('false');
      expect(doc.getElementById('modelList').hidden).toBe(true);
      expect(doc.getElementById('modelList').getAttribute('role')).toBe('radiogroup');
      expect(doc.getElementById('toggleModelList').getAttribute('aria-controls')).toBe('modelList');
      expect(doc.getElementById('toggleModelList').getAttribute('aria-expanded')).toBe('false');
    });

    it('先載入 content/vocabulary.js 與 shortcuts.js 再載入 popup.js，且快捷鍵區為單列', () => {
      const scripts = [...doc.querySelectorAll('script[src]')].map(el => el.getAttribute('src'));
      expect(scripts.indexOf('content/vocabulary.js')).toBeGreaterThan(-1);
      expect(scripts.indexOf('content/vocabulary.js')).toBeLessThan(scripts.indexOf('popup.js'));
      expect(scripts.indexOf('shortcuts.js')).toBeGreaterThan(-1);
      expect(scripts.indexOf('shortcuts.js')).toBeLessThan(scripts.indexOf('popup.js'));
      // 快捷鍵區塊為單列（無 .section-head 分行包裝），且 #summaryChart 用 role="list"
      expect(doc.querySelector('.shortcuts .section-head')).toBeNull();
      expect(doc.getElementById('summaryChart').getAttribute('role')).toBe('list');
      expect(doc.getElementById('openLibraryStatus')).not.toBeNull();
    });
  });

  // ── 「複習」鈕（4-3）────────────────────────────────
  describe('複習鈕', () => {
    const button = () => document.getElementById('openLibrary');
    const idle = { documentKey: 'document-1', active: false };
    let pageStatus;
    let vocabResponse;
    let libraryResponse;
    let closeSpy;
    const flush = () => new Promise(resolve => setTimeout(resolve, 0));

    beforeEach(() => {
      document.body.insertAdjacentHTML('beforeend', `
        <div id="libraryFixture">
          <button id="pageTranslationAction" disabled></button>
          <p id="pageTranslationRoute"></p><p id="pageTranslationStatus" role="status"></p>
        </div>`);
      pageStatus = idle;
      vocabResponse = { ok: true, items: SAMPLE };
      libraryResponse = { ok: true };
      chrome.tabs.query.mockReset().mockResolvedValue([{ id: 7 }]);
      chrome.runtime.sendMessage.mockReset().mockImplementation(async message =>
        message.type === 'VOCABULARY_STORE' ? vocabResponse : { model: 'groq:openai/gpt-oss-120b' });
      chrome.tabs.sendMessage.mockReset().mockImplementation(async (_tab, message) => {
        if (message.action === 'status') {
          if (pageStatus instanceof Error) throw pageStatus;
          return pageStatus;
        }
        return message.action === 'open-library' ? libraryResponse : null;
      });
      closeSpy = jest.spyOn(window, 'close').mockImplementation(() => {});
    });

    afterEach(() => {
      closeSpy.mockRestore();
      document.getElementById('libraryFixture').remove();
    });

    const prepare = async () => {
      await global.popupModule.loadPopupVocabSummary(NOW);
      await global.popupModule.refreshPopupPageTranslation();
    };

    it('有待複習：寫「複習 N」，按下開複習分頁並關掉彈窗', async () => {
      await prepare();
      expect(button().textContent).toBe('複習 3');
      expect(button().disabled).toBe(false);
      button().click();
      await flush();
      expect(chrome.tabs.sendMessage).toHaveBeenCalledWith(7,
        { type: 'FFB_POPUP_PAGE', action: 'open-library', tab: 'review' }, { frameId: 0 });
      expect(closeSpy).toHaveBeenCalled();
    });

    it('沒有待複習：寫「單字本」，開單字本分頁', async () => {
      vocabResponse = { ok: true, items: [word('c', '2026-12-02', FUTURE)] };
      await prepare();
      expect(button().textContent).toBe('單字本');
      button().click();
      await flush();
      expect(chrome.tabs.sendMessage).toHaveBeenCalledWith(7,
        { type: 'FFB_POPUP_PAGE', action: 'open-library', tab: 'vocabulary' }, { frameId: 0 });
      expect(closeSpy).toHaveBeenCalled();
    });

    it('內容腳本沒開成（回 ok:false）時不關彈窗，狀態文字說明', async () => {
      libraryResponse = { ok: false, paused: true };
      await prepare();
      button().click();
      await flush();
      expect(closeSpy).not.toHaveBeenCalled();
      expect(text('pageTranslationStatus')).toContain('無法在這個分頁開啟單字本');
    });

    it('目前分頁收不到訊息就停用，按鈕下方顯示原因', async () => {
      pageStatus = new Error('Could not establish connection');
      await prepare();
      expect(button().disabled).toBe(true);
      expect(document.getElementById('openLibraryStatus').hidden).toBe(false);
      expect(text('openLibraryStatus')).toContain('目前無法在這個分頁開啟單字本');
    });

    it('網站已停用時停用，按鈕下方顯示停用原因', async () => {
      pageStatus = { documentKey: 'document-1', paused: true };
      await prepare();
      expect(button().disabled).toBe(true);
      expect(document.getElementById('openLibraryStatus').hidden).toBe(false);
      expect(text('openLibraryStatus')).toContain('停用');
    });

    it('單字本讀不到時寫「單字本」，仍可按且隱藏停用原因', async () => {
      vocabResponse = { ok: false };
      await prepare();
      expect(button().textContent).toBe('單字本');
      expect(button().disabled).toBe(false);
      expect(document.getElementById('openLibraryStatus').hidden).toBe(true);
    });
  });

  // ── content/main.js 的 open-library（4-3）──────────
  describe('content/main.js：FFB_POPUP_PAGE open-library', () => {
    const flush = () => new Promise(resolve => setTimeout(resolve, 0));

    async function loadMain({ paused = false } = {}) {
      const context = vm.createContext({
        window, document, location, navigator, chrome, console, setTimeout, clearTimeout,
        requestAnimationFrame: cb => cb(),
        FanFanBaModels: {
          DEFAULT_MODEL: 'gemini-3',
          normalizeModel: model => model || 'gemini-3',
          normalizeLanguage: value => value || 'zh-TW',
          normalizeExplanationLanguage: value => value || 'target',
          normalizeTtsLanguageMode: value => value || 'auto'
        }
      });
      context.globalThis = context;
      chrome.storage.local.get = jest.fn(async () => ({}));
      chrome.runtime.onMessage.addListener.mockClear();
      ['content/site-policy.js', 'content/state.js', 'content/main.js']
        .forEach(file => vm.runInContext(readRepoFile(file), context, { filename: file }));
      const listener = chrome.runtime.onMessage.addListener.mock.calls.at(-1)[0];
      context.showFloatingLibraryPanel = jest.fn(async () => {});
      // 等網站設定讀完（它會覆寫 fanFanBaPaused），再設定這次要測的停用狀態
      await flush();
      vm.runInContext(`fanFanBaPaused = ${paused};`, context);
      return { context, listener };
    }

    const send = async (listener, message) => {
      const sendResponse = jest.fn();
      const sender = { id: chrome.runtime.id, url: chrome.runtime.getURL('popup.html') };
      const keepOpen = listener({ type: 'FFB_POPUP_PAGE', action: 'open-library', ...message }, sender, sendResponse);
      await flush();
      return { keepOpen, sendResponse };
    };

    it('tab 為 review 時開複習分頁並回 ok', async () => {
      const { context, listener } = await loadMain();
      const { keepOpen, sendResponse } = await send(listener, { tab: 'review' });
      expect(keepOpen).toBe(true);
      expect(context.showFloatingLibraryPanel).toHaveBeenCalledWith('review');
      expect(sendResponse).toHaveBeenCalledWith({ ok: true });
    });

    it('tab 亂填一律當 vocabulary', async () => {
      const { context, listener } = await loadMain();
      await send(listener, { tab: 'history' });
      await send(listener, { tab: '<img src=x>' });
      expect(context.showFloatingLibraryPanel.mock.calls).toEqual([['vocabulary'], ['vocabulary']]);
    });

    it('網站已停用時不開面板，回 ok:false', async () => {
      const { context, listener } = await loadMain({ paused: true });
      const { sendResponse } = await send(listener, { tab: 'review' });
      expect(context.showFloatingLibraryPanel).not.toHaveBeenCalled();
      expect(sendResponse).toHaveBeenCalledWith({ ok: false, paused: true });
    });

    it('開啟面板拋出例外時不靜默回 ok，改回 ok:false 與錯誤訊息', async () => {
      const { context, listener } = await loadMain();
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      context.showFloatingLibraryPanel = jest.fn(async () => { throw new Error('panel boom'); });
      const { sendResponse } = await send(listener, { tab: 'review' });
      expect(sendResponse).toHaveBeenCalledWith({ ok: false, error: '無法開啟單字本面板' });
      warnSpy.mockRestore();
    });

    it('舊版 Chrome（tabs.sendMessage 未帶 sender.url）只要同擴充 id／origin 仍放行；其他頁面或外部來源一律拒絕', async () => {
      const { context, listener } = await loadMain();
      const okResp = jest.fn();
      const legacySender = { id: chrome.runtime.id, origin: chrome.runtime.getURL('').replace(/\/$/, '') };
      expect(listener({ type: 'FFB_POPUP_PAGE', action: 'open-library', tab: 'review' }, legacySender, okResp)).toBe(true);
      await flush();
      expect(okResp).toHaveBeenCalledWith({ ok: true });

      const otherPage = { id: chrome.runtime.id, url: chrome.runtime.getURL('options.html') };
      expect(listener({ type: 'FFB_POPUP_PAGE', action: 'open-library', tab: 'review' }, otherPage, jest.fn())).toBe(false);

      const badOrigin = { id: chrome.runtime.id, origin: 'https://evil.example' };
      expect(listener({ type: 'FFB_POPUP_PAGE', action: 'open-library', tab: 'review' }, badOrigin, jest.fn())).toBe(false);

      const foreignExt = { id: 'other-extension-id' };
      expect(listener({ type: 'FFB_POPUP_PAGE', action: 'open-library', tab: 'review' }, foreignExt, jest.fn())).toBe(false);
    });
  });
});
