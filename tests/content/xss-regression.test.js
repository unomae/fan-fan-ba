const fs = require('fs');
const path = require('path');
const vm = require('vm');

// utils 的格式化函式在執行時才找 ffbEl 等 DOM helper（瀏覽器端由 dom.js 提供），測試端掛到 global
Object.assign(global, require('../../content/dom'));
const { escapeHtml, getPosClass, formatMarkdown, highlightExample, normalizeCefr } = require('../../content/utils');

function runContentScript(file, context) {
  const source = fs.readFileSync(path.join(__dirname, '../../', file), 'utf8');
  vm.runInContext(source, context, { filename: file });
}

// 用真實的 escapeHtml 載入 result-card.js，驗證 AI 字典輸出的每個欄位
// 即使塞入 XSS payload，也只會被當文字渲染，不會產生可執行標籤。
function loadResultCard() {
  const context = vm.createContext({
    window,
    document,
    navigator,
    chrome,
    console,
    setTimeout,
    clearTimeout,
    FanFanBaModels: {
      MODELS: [{ id: 'gemini-3', name: 'Gemini 3' }],
      normalizeModel: model => model || 'gemini-3'
    },
    activeModel: 'gemini-3',
    userDragged: false,
    resultCardAnchorRect: null,
    responseCache: new Map(),
    escapeHtml,
    getPosClass,
    formatMarkdown,
    highlightExample,
    normalizeCefr,
    loadRecentFolders: jest.fn(async () => []),
    hideAutoSaveToast: jest.fn()
  });
  context.globalThis = context;
  runContentScript('content/dom.js', context);
  runContentScript('content/result-card.js', context);
  return context;
}

describe('XSS regression — AI dictionary card render', () => {
  const PAYLOAD = '<img src=x onerror=alert(1)><script>alert(2)</script>';

  it('renders malicious AI fields as inert text only', () => {
    const ctx = loadResultCard();
    const content = ctx.buildDictContent({
      word: PAYLOAD,
      phonetic: PAYLOAD,
      pos: PAYLOAD,
      definition: PAYLOAD,
      usage: PAYLOAD,
      translations: [PAYLOAD],
      synonym: { word: PAYLOAD, diff: PAYLOAD },
      examples: [{ type: 'context', src: PAYLOAD, zh: PAYLOAD }]
    });

    const wrapper = document.createElement('div');
    wrapper.appendChild(content);

    // 不可生出任何可執行 / 可觸發事件的元素
    expect(wrapper.querySelector('img')).toBeNull();
    expect(wrapper.querySelector('script')).toBeNull();
    expect(wrapper.querySelector('[onerror]')).toBeNull();

    // payload 仍以文字形式存在（代表有被渲染、只是被中和）
    expect(wrapper.textContent).toContain('onerror=alert(1)');
  });

  it('keeps an attribute-breakout payload inside the data-term attribute', () => {
    const ctx = loadResultCard();
    // word 內含可能想跳出屬性的引號 payload
    const content = ctx.buildDictContent({ word: '" onload="alert(1)', definition: 'x' });
    const wrapper = document.createElement('div');
    wrapper.appendChild(content);

    expect(wrapper.querySelector('[onload]')).toBeNull();
    expect(wrapper.querySelector('.g-dict-word').textContent).toContain('onload="alert(1)');
  });
});

// 複習卡把例句裡的單字切成 <mark>：切法走 DOM 節點，惡意單字與例句只能以文字出現
describe('XSS regression — vocabulary review card', () => {
  const PAYLOAD = '<img src=x onerror=alert(1)>';

  function loadReviewCard() {
    const context = vm.createContext({ window, document, chrome, console, Date, setTimeout, clearTimeout });
    context.globalThis = context;
    runContentScript('content/dom.js', context);
    runContentScript('content/vocabulary.js', context);
    runContentScript('content/vocabulary-review-card.js', context);
    return context;
  }

  it('renders a malicious word, example, translation and definition as inert text on both sides', () => {
    const ctx = loadReviewCard();
    const container = document.createElement('div');
    document.body.appendChild(container);
    ctx.mountVocabularyReviewSession(container, [{
      id: 'en:evil', word: PAYLOAD, pos: PAYLOAD, status: 'learning', due: true,
      translations: [PAYLOAD], definition: PAYLOAD,
      examples: [{ src: `before ${PAYLOAD} after`, zh: PAYLOAD }]
    }]);

    const check = () => {
      expect(container.querySelector('img')).toBeNull();
      expect(container.querySelector('script')).toBeNull();
      expect(container.querySelector('[onerror]')).toBeNull();
    };
    check();
    // 例句中的單字被標成 mark，內容是原樣文字
    expect(container.querySelector('.g-review-example mark.g-review-hit').textContent).toBe(PAYLOAD);
    expect(container.querySelector('.g-review-example').textContent).toBe(`before ${PAYLOAD} after`);

    container.querySelector('.g-review-card').click();
    check();
    expect(container.querySelector('.g-review-meaning').textContent).toBe(PAYLOAD);
    expect(container.querySelector('.g-review-def').textContent).toBe(PAYLOAD);
    container.remove();
  });
});
