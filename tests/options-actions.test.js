// 設定頁「自訂動作」：清單、編輯器、預覽、設定檔匯出匯入
// 用真的 options.html 內容建 DOM，順便鎖住 HTML 與 options.js 之間的 id 對應。
const fs = require('fs');
const path = require('path');

Object.assign(global, require('../content/dom'));
Object.assign(global, require('../content/custom-action-render'));

const html = fs.readFileSync(path.join(__dirname, '../options.html'), 'utf8');
const bodyHtml = html.slice(html.indexOf('<body'), html.lastIndexOf('</body>'))
  .replace(/^<body[^>]*>/, '')
  .replace(/<script[\s\S]*?<\/script>/g, '');

const flush = () => new Promise(resolve => setTimeout(resolve, 0));
const $ = id => document.getElementById(id);

let store;
let options;

function mockLocalStorage(initial = {}) {
  store = { ...initial };
  chrome.storage.local.get.mockImplementation(async keys => {
    if (keys && typeof keys === 'object' && !Array.isArray(keys)) {
      return Object.fromEntries(Object.entries(keys).map(([key, fallback]) => [key, key in store ? store[key] : fallback]));
    }
    if (typeof keys === 'string') return keys in store ? { [keys]: store[keys] } : {};
    return { ...store };
  });
  chrome.storage.local.set.mockImplementation(async data => { Object.assign(store, data); });
}

async function loadOptions(initialStore = {}) {
  jest.resetModules();
  document.body.innerHTML = bodyHtml;
  mockLocalStorage(initialStore);
  chrome.storage.sync.get.mockResolvedValue({});
  options = require('../options');
  await flush();
  await flush();
  // 載入時的單字本快照查詢不算；之後的操作才檢查有沒有送請求
  chrome.runtime.sendMessage.mockClear();
  return options;
}

const listNames = () => [...document.querySelectorAll('#actionList .action-row .action-row-name > span:not(.action-badge):not(.feature-badge)')]
  .map(el => el.textContent);
const row = name => [...document.querySelectorAll('#actionList .action-row')]
  .find(item => item.querySelector('.action-row-name').textContent.startsWith(name));
const rowButton = (name, text) => [...row(name).querySelectorAll('button')].find(button => button.textContent === text);

function fillField(index, { key, label, description = '' }) {
  const fieldRow = document.querySelectorAll('#actionFields .action-field-row')[index];
  fieldRow.querySelector('.action-field-key').value = key;
  fieldRow.querySelector('.action-field-label').value = label;
  fieldRow.querySelector('.action-field-description').value = description;
}

async function submitEditor() {
  $('actionEditor').dispatchEvent(new Event('submit', { cancelable: true }));
  await flush();
  await flush();
}

const storedCustoms = () => (store.actionList || []).filter(action => !action.builtin);

// 第一次 require options.js 要轉譯＋插樁，全套平行、快取冷時可能超過 5 秒預設逾時；
// 先在這裡載入一次，成本不算進第一條測試
beforeAll(() => loadOptions(), 30000);

describe('設定頁：自訂動作清單', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    global.fetch = jest.fn();
  });

  it('預設列出四個內建動作，標示內建、只有「以此為範本」、沒有編輯與刪除', async () => {
    await loadOptions();
    expect(listNames()).toEqual(['翻譯', '解釋', '優化', '長難句分析']);
    const translate = row('翻譯');
    expect(translate.querySelector('.action-badge').textContent).toBe('內建');
    const texts = [...translate.querySelectorAll('button')].map(button => button.textContent);
    expect(texts).toEqual(['↑', '↓', '以此為範本']);
    expect(rowButton('翻譯', '↑').disabled).toBe(true);
    expect(rowButton('長難句分析', '↓').disabled).toBe(true);
  });

  it('新增：填名稱、prompt、欄位後儲存，寫進 storage 並出現在清單最後', async () => {
    await loadOptions();
    $('btnNewAction').click();
    expect($('actionEditor').hidden).toBe(false);
    expect(document.activeElement).toBe($('actionName'));
    expect($('btnDeleteAction').hidden).toBe(true);

    $('actionName').value = '重點摘要';
    $('actionUserPrompt').value = '摘要：{{selection}}';
    fillField(0, { key: 'summary', label: '摘要' });
    $('actionIconPicker').querySelector('input[value="list"]').checked = true;
    $('actionSaveTo').value = 'obsidian';
    await submitEditor();

    expect($('actionEditor').hidden).toBe(true);
    expect(listNames()).toEqual(['翻譯', '解釋', '優化', '長難句分析', '重點摘要']);
    const [saved] = storedCustoms();
    expect(saved).toEqual(expect.objectContaining({
      name: '重點摘要', icon: 'list', userPrompt: '摘要：{{selection}}', saveTo: 'obsidian',
      layout: 'fields', model: 'default', fields: [{ key: 'summary', label: '摘要', description: '' }]
    }));
    expect(saved.id).toMatch(/^custom-[a-z0-9-]+$/);
    expect($('actionListStatus').textContent).toContain('已儲存');
  });

  it('驗證不過：顯示原因、不寫 storage、編輯器保持開啟', async () => {
    await loadOptions();
    $('btnNewAction').click();
    fillField(0, { key: '1bad', label: '壞代號' });
    await submitEditor();
    expect($('actionEditorError').textContent).toContain('英文字母開頭');
    expect($('actionEditor').hidden).toBe(false);
    expect(chrome.storage.local.set).not.toHaveBeenCalled();

    fillField(0, { key: 'ok', label: '好' });
    $('actionUserPrompt').value = '{{unknown}}';
    await submitEditor();
    expect($('actionEditorError').textContent).toContain('不支援的變數');
  });

  it('欄位最多 8 個：第 9 個加不進去並提示', async () => {
    await loadOptions();
    $('btnNewAction').click();
    for (let i = 0; i < 10; i++) $('btnAddActionField').click();
    expect(document.querySelectorAll('#actionFields .action-field-row')).toHaveLength(8);
    expect($('actionEditorError').textContent).toBe('輸出欄位最多 8 個');
  });

  // 編輯器開著時，網頁「⋯」選單把同一個動作釘選上工具列；回編輯器存 prompt 不能把釘選撤銷
  it('編輯器開著時別處改了釘選／啟用／順序：存檔保留別處的改動，只套編輯器的欄位', async () => {
    const custom = {
      id: 'custom-a', name: '動作甲', icon: 'pen', builtin: false, enabled: true, pinned: false, order: 3,
      model: 'default', systemPrompt: '', userPrompt: '{{selection}}',
      fields: [{ key: 'result', label: '結果', description: '' }], layout: 'fields', saveTo: 'none'
    };
    chrome.storage.onChanged = { addListener: jest.fn() };
    try {
      await loadOptions({ actionList: [custom] });
      rowButton('動作甲', '編輯').click();

      store.actionList = store.actionList.map(action => (action.id === 'custom-a' ? { ...action, pinned: true, order: 0 } : action));
      chrome.storage.onChanged.addListener.mock.calls.forEach(([listener]) => listener({ actionList: { newValue: store.actionList } }, 'local'));

      $('actionUserPrompt').value = '請改寫：{{selection}}';
      await submitEditor();
      const saved = storedCustoms().find(action => action.id === 'custom-a');
      expect(saved.userPrompt).toBe('請改寫：{{selection}}');
      expect(saved.pinned).toBe(true);
      expect(saved.order).toBe(0);
    } finally {
      delete chrome.storage.onChanged;
    }
  });

  describe('編輯器開著時這個動作在別處被刪了', () => {
    const custom = {
      id: 'custom-a', name: '動作甲', icon: 'pen', builtin: false, enabled: true, pinned: false, order: 3,
      model: 'default', systemPrompt: '', userPrompt: '{{selection}}',
      fields: [{ key: 'result', label: '結果', description: '' }], layout: 'fields', saveTo: 'none'
    };
    async function openThenDeleteElsewhere() {
      chrome.storage.onChanged = { addListener: jest.fn() };
      await loadOptions({ actionList: [custom] });
      rowButton('動作甲', '編輯').click();
      store.actionList = store.actionList.filter(action => action.id !== 'custom-a');
      chrome.storage.onChanged.addListener.mock.calls.forEach(([listener]) => listener({ actionList: { newValue: store.actionList } }, 'local'));
      $('actionUserPrompt').value = '請改寫：{{selection}}';
    }
    afterEach(() => { delete chrome.storage.onChanged; });

    it('選另存：存成新 id 的新動作，舊 id 不會回來', async () => {
      await openThenDeleteElsewhere();
      window.confirm = jest.fn(() => true);
      await submitEditor();
      expect(window.confirm.mock.calls[0][0]).toContain('已在其他分頁刪除');
      const customs = storedCustoms();
      expect(customs).toHaveLength(1);
      expect(customs[0].id).not.toBe('custom-a');
      expect(customs[0].userPrompt).toBe('請改寫：{{selection}}');
      expect($('actionEditor').hidden).toBe(true);
    });

    it('選放棄：清單不變，編輯器關掉', async () => {
      await openThenDeleteElsewhere();
      const before = JSON.stringify(store.actionList);
      chrome.storage.local.set.mockClear();
      window.confirm = jest.fn(() => false);
      await submitEditor();
      expect(storedCustoms()).toHaveLength(0);
      expect(JSON.stringify(store.actionList)).toBe(before);
      expect(chrome.storage.local.set).not.toHaveBeenCalled();
      expect($('actionEditor').hidden).toBe(true);
    });
  });

  it('編輯與刪除：改名後儲存；刪除要確認，取消就不刪', async () => {
    const custom = {
      id: 'custom-a', name: '舊名', icon: 'pen', builtin: false, enabled: true, pinned: false, order: 3,
      model: 'default', systemPrompt: '', userPrompt: '{{selection}}',
      fields: [{ key: 'result', label: '結果', description: '' }], layout: 'fields', saveTo: 'none'
    };
    await loadOptions({ actionList: [custom] });
    rowButton('舊名', '編輯').click();
    expect($('actionName').value).toBe('舊名');
    expect($('btnDeleteAction').hidden).toBe(false);
    $('actionName').value = '新名';
    await submitEditor();
    expect(storedCustoms().map(action => action.name)).toEqual(['新名']);

    window.confirm = jest.fn(() => false);
    rowButton('新名', '編輯').click();
    $('btnDeleteAction').click();
    await flush();
    expect(storedCustoms()).toHaveLength(1);

    window.confirm = jest.fn(() => true);
    $('btnDeleteAction').click();
    await flush(); await flush();
    expect(storedCustoms()).toHaveLength(0);
    expect(listNames()).toEqual(['翻譯', '解釋', '優化', '長難句分析']);
  });

  it('以內建為範本：產生可編輯的自訂動作，內建動作不變', async () => {
    await loadOptions();
    rowButton('優化', '以此為範本').click();
    expect($('actionName').value).toBe('優化（自訂）');
    expect($('actionLayout').value).toBe('compare');
    await submitEditor();
    expect(listNames()).toEqual(['翻譯', '解釋', '優化', '長難句分析', '優化（自訂）']);
    expect(store.actionList.filter(action => action.builtin).every(action => !('userPrompt' in action))).toBe(true);
  });

  it('長難句分析也能當範本：版面是原文標註，存出的自訂動作通過驗證', async () => {
    await loadOptions();
    rowButton('長難句分析', '以此為範本').click();
    expect($('actionName').value).toBe('長難句分析（自訂）');
    expect($('actionLayout').value).toBe('annotate');
    await submitEditor();
    const [saved] = storedCustoms();
    expect(saved).toEqual(expect.objectContaining({ name: '長難句分析（自訂）', layout: 'annotate', icon: 'list' }));
    expect(saved.fields.map(field => field.key)).toEqual(['marks', 'translation']);
  });

  it('複製自訂動作：新 id、名稱加（副本）', async () => {
    await loadOptions();
    rowButton('翻譯', '以此為範本').click();
    await submitEditor();
    rowButton('翻譯（自訂）', '複製').click();
    await submitEditor();
    const customs = storedCustoms();
    expect(customs.map(action => action.name)).toEqual(['翻譯（自訂）', '翻譯（自訂）（副本）']);
    expect(new Set(customs.map(action => action.id)).size).toBe(2);
  });

  it('排序：上移寫回 storage，焦點留在同一個動作的上移鈕，可以連按', async () => {
    await loadOptions();
    rowButton('優化', '↑').click();
    await flush(); await flush();
    expect(listNames()).toEqual(['翻譯', '優化', '解釋', '長難句分析']);
    expect(store.actionList.map(action => [action.id, action.order]))
      .toEqual([['translate', 0], ['optimize', 1], ['explain', 2], ['analyze', 3]]);
    expect(document.activeElement).toBe(rowButton('優化', '↑'));
    document.activeElement.click();
    await flush(); await flush();
    expect(listNames()).toEqual(['優化', '翻譯', '解釋', '長難句分析']);
    // 到頂了：上移鈕停用，焦點改到下移鈕
    expect(document.activeElement).toBe(rowButton('優化', '↓'));
  });

  it('停用：勾掉後寫回 storage', async () => {
    await loadOptions();
    const checkbox = row('解釋').querySelector('input[type="checkbox"]');
    checkbox.checked = false;
    checkbox.dispatchEvent(new Event('change'));
    await flush(); await flush();
    expect(store.actionList.find(action => action.id === 'explain').enabled).toBe(false);
    expect(row('解釋').classList.contains('is-disabled')).toBe(true);
  });

  it('變數插入鈕：插在游標位置，系統提示不受影響', async () => {
    await loadOptions();
    $('btnNewAction').click();
    const textarea = $('actionUserPrompt');
    textarea.value = '前後';
    textarea.setSelectionRange(1, 1);
    [...$('actionVarButtons').querySelectorAll('button')].find(button => button.textContent === '{{context}}').click();
    expect(textarea.value).toBe('前{{context}}後');
    expect(textarea.selectionStart).toBe('前{{context}}'.length);
    expect($('actionSystemPrompt').value).toBe('');
  });

  it('Esc 關閉編輯器，焦點回到「新增」', async () => {
    await loadOptions();
    $('btnNewAction').click();
    $('actionName').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect($('actionEditor').hidden).toBe(true);
    expect(document.activeElement).toBe($('btnNewAction'));
  });

  // .field 設了 display: grid，會蓋過 hidden 的預設隱藏；套上設定頁真的樣式檢查實際算出的 display
  it('編輯器帶 hidden 時真的看不到：一開始、按 Esc 關閉後都是 display: none', async () => {
    await loadOptions();
    const style = html.match(/<style>([\s\S]*?)<\/style>/)[1];
    const sheet = document.createElement('style');
    sheet.textContent = style;
    document.head.appendChild(sheet);
    try {
      expect(getComputedStyle($('actionEditor')).display).toBe('none');
      $('btnNewAction').click();
      expect(getComputedStyle($('actionEditor')).display).toBe('grid');
      $('actionName').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      expect(getComputedStyle($('actionEditor')).display).toBe('none');
    } finally {
      sheet.remove();
    }
  });
});

// 「放在工具列」開關：對應網頁「⋯」選單原本的釘選行為（寫回 storage、啟用中最多 4 個、超過不寫入並提示）
describe('設定頁：模型被換掉的提示', () => {
  const gone = 'openrouter:gone/model:free';
  const retired = {
    id: 'custom-a', name: '動作甲', icon: 'pen', builtin: false, enabled: true, pinned: false, order: 4,
    model: gone, systemPrompt: '', userPrompt: '{{selection}}',
    fields: [{ key: 'result', label: '結果', description: '' }], layout: 'fields', saveTo: 'none'
  };
  const note = name => row(name).querySelector('.action-model-note');

  beforeEach(() => {
    jest.clearAllMocks();
    global.fetch = jest.fn();
  });

  it('自訂動作的模型已下架：該列顯示原本的模型，其他列不顯示', async () => {
    await loadOptions({ actionList: [retired] });
    expect(note('動作甲').textContent).toContain(`原本指定的模型「${gone}」已不在支援清單，現在改用主模型`);
    expect(note('翻譯')).toBeNull();
  });

  it('調順序等其他存檔不會把提示洗掉', async () => {
    await loadOptions({ actionList: [retired] });
    rowButton('動作甲', '↑').click();
    await flush(); await flush();
    const saved = store.actionList.find(action => action.id === 'custom-a');
    expect(saved.model).toBe('default');
    expect(saved.retiredModel).toBe(gone);
    expect(note('動作甲')).not.toBeNull();
  });

  it('按「知道了」：提示消失、存回去不再帶原本的模型，模型維持跟隨主模型', async () => {
    await loadOptions({ actionList: [retired] });
    [...note('動作甲').querySelectorAll('button')].find(button => button.textContent === '知道了').click();
    await flush(); await flush(); await flush();
    const saved = store.actionList.find(action => action.id === 'custom-a');
    expect(saved.model).toBe('default');
    expect(saved).not.toHaveProperty('retiredModel');
    expect(note('動作甲')).toBeNull();
    expect($('actionListStatus').textContent).toContain('維持用主模型');
  });

  it('複製這個動作：副本不帶提示', async () => {
    await loadOptions({ actionList: [retired] });
    rowButton('動作甲', '複製').click();
    await submitEditor();
    const copy = storedCustoms().find(action => action.id !== 'custom-a');
    expect(copy).toBeDefined();
    expect(copy).not.toHaveProperty('retiredModel');
  });
});

describe('設定頁：放在工具列', () => {
  const customA = {
    id: 'custom-a', name: '動作甲', icon: 'pen', builtin: false, enabled: true, pinned: false, order: 4,
    model: 'default', systemPrompt: '', userPrompt: '{{selection}}',
    fields: [{ key: 'result', label: '結果', description: '' }], layout: 'fields', saveTo: 'none'
  };
  const pinInput = name => row(name).querySelector('.action-pin-input');
  const stored = id => store.actionList.find(action => action.id === id);
  async function togglePin(name, checked) {
    const input = pinInput(name);
    input.checked = checked;
    input.dispatchEvent(new Event('change'));
    await flush(); await flush();
  }

  beforeEach(() => {
    jest.clearAllMocks();
    global.fetch = jest.fn();
  });

  it('開關反映 pinned 並寫回 storage，其他欄位與順序不變', async () => {
    await loadOptions({ actionList: [customA] });
    expect(['翻譯', '解釋', '優化', '長難句分析', '動作甲'].map(name => pinInput(name).checked))
      .toEqual([true, true, true, false, false]);
    expect(pinInput('動作甲').getAttribute('aria-label')).toBe('放在工具列：動作甲');

    await togglePin('動作甲', true);
    expect(stored('custom-a')).toEqual({ ...customA, pinned: true });
    expect(store.actionList.map(action => [action.id, action.order]))
      .toEqual([['translate', 0], ['explain', 1], ['optimize', 2], ['analyze', 3], ['custom-a', 4]]);
    expect(listNames()).toEqual(['翻譯', '解釋', '優化', '長難句分析', '動作甲']);
    expect(pinInput('動作甲').checked).toBe(true);
    expect(document.activeElement).toBe(pinInput('動作甲')); // 重畫後焦點留在同一個開關

    await togglePin('動作甲', false);
    expect(stored('custom-a')).toEqual(customA);
  });

  it('第 5 個被擋下：不寫入、開關彈回、顯示說明', async () => {
    await loadOptions({ actionList: [{ ...customA, pinned: true }] });
    expect($('actionPinnedCount').textContent).toBe('工具列 4／4');
    expect($('actionPinNotice').getAttribute('role')).toBe('status');
    expect($('actionPinNotice').textContent).toBe('');

    const before = JSON.stringify(store.actionList);
    chrome.storage.local.set.mockClear();
    await togglePin('長難句分析', true);
    expect(chrome.storage.local.set).not.toHaveBeenCalled();
    expect(JSON.stringify(store.actionList)).toBe(before);
    expect(pinInput('長難句分析').checked).toBe(false);
    expect($('actionPinNotice').textContent).toBe('工具列最多放 4 個動作，請先取消一個');
    expect($('actionPinnedCount').textContent).toBe('工具列 4／4');

    // 取消一個後就能放上去，提示也清掉
    await togglePin('翻譯', false);
    await togglePin('長難句分析', true);
    expect(stored('analyze').pinned).toBe(true);
    expect($('actionPinNotice').textContent).toBe('');
  });

  it('停用的動作不占名額，仍可切換並保留 pinned，旁邊註明不會出現在工具列', async () => {
    await loadOptions({ actionList: [{ id: 'explain', builtin: true, enabled: false }, { ...customA, pinned: true }] });
    // 翻譯、優化、動作甲＝3；解釋雖然釘選但停用，不算
    expect($('actionPinnedCount').textContent).toBe('工具列 3／4');
    expect(pinInput('解釋').checked).toBe(true);
    expect(row('解釋').querySelector('.action-pin-note').textContent).toBe('停用中，不會出現在工具列');
    expect(row('翻譯').querySelector('.action-pin-note')).toBeNull();

    await togglePin('長難句分析', true);
    expect(stored('analyze').pinned).toBe(true);
    expect($('actionPinnedCount').textContent).toBe('工具列 4／4');

    // 已滿 4 個，停用中的動作照樣能取消、再放回，而且不顯示上限提示
    await togglePin('解釋', false);
    expect(stored('explain')).toEqual(expect.objectContaining({ pinned: false, enabled: false }));
    await togglePin('解釋', true);
    expect(stored('explain')).toEqual(expect.objectContaining({ pinned: true, enabled: false }));
    expect($('actionPinNotice').textContent).toBe('');
    expect($('actionPinnedCount').textContent).toBe('工具列 4／4');
  });

  it('「工具列 N／4」隨切換與啟用狀態更新', async () => {
    await loadOptions();
    expect($('actionPinnedCount').textContent).toBe('工具列 3／4');
    await togglePin('長難句分析', true);
    expect($('actionPinnedCount').textContent).toBe('工具列 4／4');
    await togglePin('優化', false);
    expect($('actionPinnedCount').textContent).toBe('工具列 3／4');

    const enabled = row('翻譯').querySelector('input[type="checkbox"]');
    enabled.checked = false;
    enabled.dispatchEvent(new Event('change'));
    await flush(); await flush();
    expect($('actionPinnedCount').textContent).toBe('工具列 2／4');
  });

  it('重新啟用一個已放在工具列的動作、工具列已滿：照樣啟用但先不放上工具列，計數維持 4／4', async () => {
    await loadOptions({ actionList: [{ id: 'explain', builtin: true, enabled: false }, { ...customA, pinned: true }] });
    await togglePin('長難句分析', true);
    expect($('actionPinnedCount').textContent).toBe('工具列 4／4');

    const enabled = row('解釋').querySelector('input[type="checkbox"]');
    enabled.checked = true;
    enabled.dispatchEvent(new Event('change'));
    await flush(); await flush();
    expect(stored('explain')).toEqual(expect.objectContaining({ enabled: true, pinned: false }));
    expect(pinInput('解釋').checked).toBe(false);
    expect($('actionPinnedCount').textContent).toBe('工具列 4／4');
    expect($('actionPinNotice').textContent).toBe('工具列最多放 4 個動作，「解釋」已啟用，但先不放上工具列');

    // 還有空位時重新啟用，pinned 照舊保留：先停用、放回工具列（停用中保留釘選），空出一格再啟用
    const setEnabled = async (name, checked) => {
      const input = row(name).querySelector('input[type="checkbox"]');
      input.checked = checked;
      input.dispatchEvent(new Event('change'));
      await flush(); await flush();
    };
    await setEnabled('解釋', false);
    await togglePin('解釋', true);
    await togglePin('翻譯', false);
    await setEnabled('解釋', true);
    expect(stored('explain')).toEqual(expect.objectContaining({ enabled: true, pinned: true }));
    expect($('actionPinnedCount').textContent).toBe('工具列 4／4');
  });

  it('內建動作也能切換，只改 pinned', async () => {
    await loadOptions();
    await togglePin('翻譯', false);
    expect(stored('translate')).toEqual({ id: 'translate', builtin: true, enabled: true, pinned: false, order: 0, model: 'default' });
    expect(store.actionList.filter(action => action.id !== 'translate').map(action => [action.id, action.pinned]))
      .toEqual([['explain', true], ['optimize', true], ['analyze', false]]);
    expect(pinInput('翻譯').checked).toBe(false);
    expect($('actionListStatus').textContent).toContain('已從工具列移除');

    await togglePin('翻譯', true);
    expect(stored('translate').pinned).toBe(true);
    expect($('actionListStatus').textContent).toContain('已放上工具列');
  });
});

describe('設定頁：預覽', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    global.fetch = jest.fn();
  });

  it('依所選版面用範例資料渲染，改版面即時更新；不發任何網路請求', async () => {
    await loadOptions();
    $('btnNewAction').click();
    expect($('actionPreview').querySelector('.g-ca-fields')).not.toBeNull();

    fillField(0, { key: 'marks', label: '標註' });
    $('actionLayout').value = 'annotate';
    $('actionLayout').dispatchEvent(new Event('change', { bubbles: true }));
    const marks = [...$('actionPreview').querySelectorAll('mark')].map(mark => mark.textContent);
    expect(marks).toEqual(['have been', 'since three years']);
    expect($('actionLayoutNote').textContent).toContain('陣列');

    $('actionLayout').value = 'compare';
    $('actionLayout').dispatchEvent(new Event('change', { bubbles: true }));
    expect($('actionPreview').querySelector('.g-ca-before')).not.toBeNull();

    expect(global.fetch).not.toHaveBeenCalled();
    expect(chrome.runtime.sendMessage).not.toHaveBeenCalled();
  });

  it('欄位還沒填時顯示提示；320／500 寬切換', async () => {
    await loadOptions();
    $('btnNewAction').click();
    fillField(0, { key: '', label: '' });
    $('actionEditor').dispatchEvent(new Event('input', { bubbles: true }));
    expect($('actionPreview').textContent).toContain('至少填一個欄位');

    document.querySelector('[data-preview-width="500"]').click();
    expect($('actionPreview').style.width).toBe('500px');
    expect(document.querySelector('[data-preview-width="500"]').getAttribute('aria-pressed')).toBe('true');
    expect(document.querySelector('[data-preview-width="320"]').getAttribute('aria-pressed')).toBe('false');
  });

  it('「用 AI 協助設定」只複製說明文字，不呼叫 API', async () => {
    await loadOptions();
    const writeText = jest.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    $('btnCopyAiGuide').click();
    await flush();
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText.mock.calls[0][0]).toContain('{{selection}}');
    expect(writeText.mock.calls[0][0]).toContain('台灣慣用語');
    expect(global.fetch).not.toHaveBeenCalled();
    expect(chrome.runtime.sendMessage).not.toHaveBeenCalled();
  });
});

describe('設定頁：設定檔匯出匯入帶動作清單', () => {
  const custom = {
    id: 'custom-b', name: '摘要', icon: 'list', builtin: false, enabled: true, pinned: false, order: 3,
    model: 'default', systemPrompt: '', userPrompt: '{{selection}}',
    fields: [{ key: 'summary', label: '摘要', description: '' }], layout: 'fields', saveTo: 'none'
  };

  beforeEach(() => jest.clearAllMocks());

  it('匯出帶 actions；雲端同步 payload 不含', async () => {
    await loadOptions({ actionList: [custom] });
    const payload = await options.buildSettingsBackupPayload(false);
    expect(payload.actions).toEqual([custom]);
    const cloud = await options.buildCloudSettingsPayload();
    expect(JSON.stringify(cloud)).not.toContain('custom-b');
  });

  it('沒存過動作清單時不帶 actions 鍵', async () => {
    await loadOptions();
    const payload = await options.buildSettingsBackupPayload(false);
    expect(payload).not.toHaveProperty('actions');
  });

  it('匯入整份取代清單，壞掉的自訂動作略過，狀態列出數量', async () => {
    await loadOptions({ actionList: [custom] });
    const file = {
      text: async () => JSON.stringify({
        app: 'fan-fan-ba', schemaVersion: 1, settings: {},
        actions: [
          { ...custom, id: 'custom-c', name: '新的' },
          { id: 'custom-bad', name: '', fields: [] },
          { id: 'explain', builtin: true, enabled: false, order: 0 }
        ]
      })
    };
    const result = await options.importSettingsBackupFile(file);
    expect(result.actionsCount).toBe(1);
    expect(options.formatImportSettingsStatus(result)).toBe('✓ 設定檔已匯入：動作清單（1 個自訂動作）');
    expect(storedCustoms().map(action => action.id)).toEqual(['custom-c']);
    expect(store.actionList.find(action => action.id === 'explain').enabled).toBe(false);
    // explain 的 order 0 與 translate 預設值相同，維持內建順序
    expect(listNames()).toEqual(['翻譯', '解釋', '優化', '長難句分析', '新的']);
  });
});
