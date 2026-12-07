const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { createVocabularyStoreResponder } = require('./vocab-store-responder');

// 複習分頁的「一次一張」複習卡：走真實的收藏面板進入點，資料經 VOCABULARY_STORE 回應者
const SCRIPTS = ['content/site-policy.js', 'content/state.js', 'content/dom.js', 'content/utils.js',
  'content/vocabulary.js', 'content/result-card.js', 'content/vocabulary-review-card.js', 'content/floating-ball.js'];

function runContentScript(file, context) {
  const source = fs.readFileSync(path.join(__dirname, '../../', file), 'utf8');
  vm.runInContext(source, context, { filename: file });
}

function mount(vocabulary) {
  document.body.innerHTML = '<main id="page-content">Page content</main>';
  const localStore = { fanFanBaVocabularyItems: vocabulary };
  const context = vm.createContext({
    window, document, location, navigator, chrome, console, Date, NodeFilter, setTimeout, clearTimeout,
    requestAnimationFrame: cb => cb(),
    targetLanguage: 'zh-TW',
    obsidianSaving: false,
    getWeekLabel: () => '2026-W22',
    hideAutoSaveToast: jest.fn(),
    FanFanBaModels: {
      DEFAULT_MODEL: 'gemini-3',
      MODEL_NAME_MAP: {},
      MODELS: [{ id: 'gemini-3', name: 'Gemini 3' }],
      normalizeModel: model => model || 'gemini-3'
    }
  });
  context.chrome.storage.local.get = jest.fn(async key => (typeof key === 'string' ? { [key]: localStore[key] } : { ...localStore }));
  context.chrome.storage.local.set = jest.fn(async values => { Object.assign(localStore, values); });
  context.chrome.storage.sync.get = jest.fn(async () => ({}));
  context.chrome.runtime.sendMessage = jest.fn(createVocabularyStoreResponder(localStore));
  context.globalThis = context;
  SCRIPTS.forEach(file => runContentScript(file, context));
  return { context, localStore };
}

async function settle() {
  for (let i = 0; i < 30; i += 1) await Promise.resolve();
}

const entry = (word, fields) => ({ id: `en:${word}`, word, lang: 'en', sources: [], createdAt: '2026-05-01T00:00:00.000Z', ...fields });
// 到期順序：learning 優先、再依 nextReviewAt 由早到晚；known 的 harbor 雖到期仍排在 learning 之後
const VOCAB = {
  'en:harbor': entry('harbor', { status: 'known', nextReviewAt: '2026-05-20T00:00:00.000Z' }),
  'en:tide': entry('tide', { status: 'learning', nextReviewAt: '2026-05-24T00:00:00.000Z',
    translations: ['潮汐'], definition: 'the rise and fall of the sea', pos: 'noun',
    examples: [{ src: 'The Tide turns; the tide waits for no one.', zh: '潮水不等人。', type: 'general' }] }),
  'en:lighthouse': entry('lighthouse', { status: 'learning', nextReviewAt: '2026-05-22T00:00:00.000Z',
    sources: [{ title: 'A', url: 'https://example.com', context: 'The lighthouse stands on a rocky island.' }] }),
  'en:later': entry('later', { status: 'learning', nextReviewAt: '2026-06-30T00:00:00.000Z' })
};

const cardWord = () => document.querySelector('.g-review-card .g-review-word')?.textContent;
const grades = () => [...document.querySelectorAll('.g-review-grade')];

describe('vocabulary review card', () => {
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date('2026-05-26T12:00:00+08:00'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  async function openReview(vocabulary = VOCAB) {
    const setup = mount(vocabulary);
    document.getElementById('fanfanba-floating').querySelector('[data-action="library"]').click();
    await settle();
    return setup;
  }

  it('有到期單字時直接進複習分頁，卡片順序與原「今日複習」清單相同、一次只一張', async () => {
    const { context } = await openReview();
    const listOrder = context.filterVocabularyPanelItems(Object.values(VOCAB), 'review', '').map(item => item.word);
    expect(listOrder).toEqual(['lighthouse', 'tide', 'harbor']);

    expect(document.querySelectorAll('.g-review-card')).toHaveLength(1);
    expect(cardWord()).toBe('lighthouse');
    expect(document.querySelector('.g-review-count').textContent).toBe('1／3');
    const bar = document.querySelector('[role="progressbar"]');
    expect([bar.getAttribute('aria-valuenow'), bar.getAttribute('aria-valuemax')]).toEqual(['0', '3']);

    const seen = [];
    for (let i = 0; i < 3; i += 1) {
      seen.push(cardWord());
      document.querySelector('.g-review-card').click();
      document.querySelector('.g-review-grade[data-review-grade="good"]').click();
      await settle();
    }
    expect(seen).toEqual(listOrder);
  });

  it('正面是單字、詞性與例句，例句裡的單字以 DOM 節點標示；沒有例句就用來源段落', async () => {
    await openReview();
    // lighthouse：沒有 examples → 用 sources[0].context
    expect(document.querySelector('.g-review-example').textContent).toBe('The lighthouse stands on a rocky island.');
    expect([...document.querySelectorAll('.g-review-example mark.g-review-hit')].map(node => node.textContent)).toEqual(['lighthouse']);
    expect(document.querySelector('.g-review-hint').textContent).toBe('點一下看釋義');

    document.querySelector('.g-review-card').click();
    document.querySelector('.g-review-grade[data-review-grade="good"]').click();
    await settle();
    // tide：用 examples 第一句原文，不分大小寫標出兩處
    expect(document.querySelector('.g-review-pos').textContent).toBe('noun');
    expect(document.querySelector('.g-review-example').textContent).toBe('The Tide turns; the tide waits for no one.');
    expect([...document.querySelectorAll('.g-review-example mark.g-review-hit')].map(node => node.textContent)).toEqual(['Tide', 'tide']);
  });

  it('翻面前沒有評分鈕；翻面後才出現四顆、每顆寫幾天後，並露出翻譯與釋義', async () => {
    await openReview();
    const card = document.querySelector('.g-review-card');
    expect(card.getAttribute('aria-expanded')).toBe('false');
    expect(grades()).toHaveLength(0);
    expect(document.querySelector('[data-vocab-review]')).toBeNull();

    card.click();
    expect(document.querySelector('.g-review-card').getAttribute('aria-expanded')).toBe('true');
    expect(grades().map(node => [node.dataset.vocabReview, node.dataset.reviewGrade, node.querySelector('.g-review-grade-label').textContent,
      node.querySelector('.g-review-grade-days').textContent])).toEqual([
      ['en:lighthouse', 'again', '忘了', '1 天後'],
      ['en:lighthouse', 'hard', '吃力', '1 天後'],
      ['en:lighthouse', 'good', '記得', '1 天後'],
      ['en:lighthouse', 'easy', '很熟', '4 天後']
    ]);
  });

  it('評分以正確的 id／grade 呼叫 reviewVocabularyEntry 一次，成功後換下一張且不重新排序', async () => {
    const { context, localStore } = await openReview();
    const spy = jest.spyOn(context, 'reviewVocabularyEntry');

    document.querySelector('.g-review-card').click();
    document.querySelector('.g-review-grade[data-review-grade="again"]').click();
    await settle();

    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith('en:lighthouse', 'again');
    expect(localStore.fanFanBaVocabularyItems['en:lighthouse']).toMatchObject({ status: 'learning', reps: 0, intervalDays: 1 });
    expect(cardWord()).toBe('tide');
    expect(document.querySelector('.g-review-count').textContent).toBe('2／3');
    expect(document.querySelector('.g-review-card').getAttribute('aria-expanded')).toBe('false');
  });

  it('寫入失敗不換張，按鈕顯示「更新失敗」約 1.5 秒後恢復', async () => {
    const { context } = await openReview();
    context.reviewVocabularyEntry = jest.fn(async () => { throw new Error('quota'); });

    document.querySelector('.g-review-card').click();
    document.querySelector('.g-review-grade[data-review-grade="good"]').click();
    await settle();

    expect(context.reviewVocabularyEntry).toHaveBeenCalledWith('en:lighthouse', 'good');
    expect(cardWord()).toBe('lighthouse');
    expect(document.querySelector('.g-review-grade[data-review-grade="good"]').textContent).toBe('更新失敗');
    jest.advanceTimersByTime(1500);
    expect(document.querySelector('.g-review-grade[data-review-grade="good"] .g-review-grade-label').textContent).toBe('記得');
    expect(document.querySelector('.g-review-count').textContent).toBe('1／3');
  });

  it('最後一張之後進完成畫面：再看一次還不熟的 N 個、看全部單字', async () => {
    await openReview();
    for (const grade of ['again', 'good', 'good']) {
      document.querySelector('.g-review-card').click();
      document.querySelector(`.g-review-grade[data-review-grade="${grade}"]`).click();
      await settle();
    }
    expect(document.querySelector('.g-review-card')).toBeNull();
    expect(document.querySelector('.g-review-done-title').textContent).toBe('今天複習完了');
    // 還不熟：lighthouse（剛按忘了）＋ later（未到期但還不熟）
    expect(document.querySelector('.g-review-weak').textContent).toBe('再看一次還不熟的 2 個');

    const weakBtn = document.querySelector('.g-review-weak');
    weakBtn.focus();
    weakBtn.click();
    expect(cardWord()).toBe('lighthouse');
    expect(document.querySelector('.g-review-count').textContent).toBe('1／2');
    // 重建錯題 session 後焦點留在新複習卡上，不掉回 document.body
    expect(document.activeElement).toBe(document.querySelector('.g-review-card'));

    document.querySelector('.g-review > .g-review-show-all').click();
    await settle();
    expect(document.querySelector('.g-floating-tab[aria-selected="true"]').dataset.libraryAction).toBe('vocabulary');
    expect(document.querySelector('.g-vocab-panel-list')).not.toBeNull();
    // 複習寫回的結果已反映在單字本的數字上
    expect(document.querySelector('.g-vocab-stat[data-filter="known"] .g-vocab-stat-num').textContent).toBe('2');
  });

  it('沒有到期單字時，指定開複習分頁直接顯示完成畫面，不顯示空卡；沒有還不熟就不出現第一顆鈕', async () => {
    const { context } = mount({ 'en:later': entry('later', { status: 'known', nextReviewAt: '2026-06-30T00:00:00.000Z' }) });
    await context.showFloatingLibraryPanel('review');
    await settle();
    expect(document.querySelector('.g-review-card')).toBeNull();
    expect(document.querySelector('.g-review-done-title').textContent).toBe('今天複習完了');
    expect(document.querySelector('.g-review-weak')).toBeNull();
    expect(document.querySelector('.g-review-show-all').textContent).toBe('看全部單字');
  });

  it('焦點在卡片區：空白鍵翻面、未翻面時 1–4 不作用、翻面後 3＝記得；按鍵不往網頁傳', async () => {
    const { context } = await openReview();
    const spy = jest.spyOn(context, 'reviewVocabularyEntry');
    const pageKeydown = jest.fn();
    document.addEventListener('keydown', pageKeydown);
    const press = key => document.activeElement.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));

    document.querySelector('.g-review-card').focus();
    press('1');
    expect(spy).not.toHaveBeenCalled();
    expect(grades()).toHaveLength(0);

    press(' ');
    expect(document.querySelector('.g-review-card').getAttribute('aria-expanded')).toBe('true');
    // 重繪後焦點仍留在卡片上
    expect(document.activeElement).toBe(document.querySelector('.g-review-card'));

    press('3');
    await settle();
    expect(spy).toHaveBeenCalledWith('en:lighthouse', 'good');
    expect(cardWord()).toBe('tide');
    expect(document.activeElement).toBe(document.querySelector('.g-review-card'));

    press('Enter');
    expect(document.querySelector('.g-review-card').getAttribute('aria-expanded')).toBe('true');
    expect(pageKeydown).not.toHaveBeenCalled();
    document.removeEventListener('keydown', pageKeydown);
  });

  it('焦點不在卡片區時完全不攔按鍵', async () => {
    const { context } = await openReview();
    const spy = jest.spyOn(context, 'reviewVocabularyEntry');
    document.querySelector('.g-review-card').click(); // 已翻面
    const pageKeydown = jest.fn();
    document.addEventListener('keydown', pageKeydown);
    const input = document.createElement('input');
    document.getElementById('page-content').appendChild(input);
    input.focus();

    for (const key of [' ', '1', '3', 'Enter']) {
      const event = new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      input.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
    }
    await settle();
    expect(pageKeydown).toHaveBeenCalledTimes(4);
    expect(spy).not.toHaveBeenCalled();
    expect(document.querySelector('.g-review-card').getAttribute('aria-expanded')).toBe('true');
    document.removeEventListener('keydown', pageKeydown);
  });
});
