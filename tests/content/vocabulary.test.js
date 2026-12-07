const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { createVocabularyStoreResponder } = require('./vocab-store-responder');

function runContentScript(file, context) {
  const source = fs.readFileSync(path.join(__dirname, '../../', file), 'utf8');
  vm.runInContext(source, context, { filename: file });
}

function createVocabularyContext({ syncStore = {} } = {}) {
  const localStore = {};
  // A1'''：直寫 fallback 已移除，harness 改為忠實模擬 background store 的訊息回應者
  const runtimeSendMessage = jest.fn(createVocabularyStoreResponder(localStore));

  const context = vm.createContext({
    window,
    document,
    location,
    console,
    Date,
    targetLanguage: 'zh-TW',
    obsidianSaving: false,
    setTimeout: jest.fn(fn => {
      if (typeof fn === 'function') fn();
      return 1;
    }),
    chrome: {
      storage: {
        local: {
          get: jest.fn(async key => {
            if (typeof key === 'string') return { [key]: localStore[key] };
            if (Array.isArray(key)) {
              return key.reduce((acc, item) => ({ ...acc, [item]: localStore[item] }), {});
            }
            return { ...localStore };
          }),
          set: jest.fn(async values => {
            Object.assign(localStore, values);
          })
        },
        sync: {
          get: jest.fn(async key => {
            if (typeof key === 'string') return { [key]: syncStore[key] };
            if (Array.isArray(key)) {
              return key.reduce((acc, item) => ({ ...acc, [item]: syncStore[item] }), {});
            }
            return { ...syncStore };
          })
        }
      },
      runtime: {
        sendMessage: runtimeSendMessage
      }
    },
    getWeekLabel: () => '2026-W22'
  });

  context.globalThis = context;
  runContentScript('content/vocabulary.js', context);
  return { context, localStore, runtimeSendMessage };
}

describe('Vocabulary storage helper', () => {
  beforeEach(() => {
    document.title = 'Vocabulary Test Page';
    window.history.pushState({}, '', '/article');
    jest.useFakeTimers().setSystemTime(new Date('2026-05-26T12:00:00+08:00'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('saves dictionary entries with a stable id and deduplicates repeated words', async () => {
    const { context, localStore } = createVocabularyContext();

    const first = await context.saveVocabularyEntry({
      word: '  Harbor  ',
      lang: 'en',
      translations: ['港口'],
      definition: 'A sheltered place for ships.'
    }, 'Harbor context one');
    const second = await context.saveVocabularyEntry({
      word: 'Harbor',
      lang: 'en',
      translations: ['港灣']
    }, 'Harbor context two');

    const items = localStore.fanFanBaVocabularyItems;
    expect(first.isNew).toBe(true);
    expect(second.isNew).toBe(false);
    expect(Object.keys(items)).toEqual(['en:harbor']);
    expect(items['en:harbor']).toMatchObject({
      id: 'en:harbor',
      word: 'Harbor',
      lang: 'en',
      count: 2,
      status: 'learning'
    });
    expect(items['en:harbor'].translations).toEqual(['港灣']);
    expect(items['en:harbor'].sources).toHaveLength(2);
  });

  it('limits source history to five unique source contexts', async () => {
    const { context } = createVocabularyContext();

    for (let index = 0; index < 7; index += 1) {
      await context.saveVocabularyEntry({ word: 'Anchor', lang: 'en' }, `context ${index}`);
    }

    const items = await context.listVocabularyItems();
    expect(items).toHaveLength(1);
    expect(items[0].count).toBe(7);
    expect(items[0].sources).toHaveLength(5);
    expect(items[0].sources.map(source => source.context)).toEqual([
      'context 6',
      'context 5',
      'context 4',
      'context 3',
      'context 2'
    ]);
  });

  it('lists, detects today entries, and deletes entries from local storage', async () => {
    const { context } = createVocabularyContext();

    const saved = await context.saveVocabularyEntry({ word: 'Route', lang: 'en' }, 'Route context');
    expect(await context.isVocabularySaved('route', 'en')).toBe(true);
    expect(context.isVocabularyItemFromToday(saved.item)).toBe(true);

    const deleted = await context.deleteVocabularyEntry(saved.item.id);
    expect(deleted).toBe(true);
    expect(await context.isVocabularySaved('route', 'en')).toBe(false);
  });

  it('updates vocabulary review status without changing the entry identity', async () => {
    const { context } = createVocabularyContext();
    const { item } = await context.saveVocabularyEntry({ word: 'Compass', lang: 'en' }, 'Compass context');

    const known = await context.updateVocabularyEntryStatus(item.id, 'known');
    const learning = await context.updateVocabularyEntryStatus(item.id, 'learning');

    expect(known).toMatchObject({ id: item.id, status: 'known' });
    expect(known.reviewedAt).toBe('2026-05-26T04:00:00.000Z');
    expect(known.nextReviewAt).toBe('2026-06-02T04:00:00.000Z');
    expect(learning).toMatchObject({ id: item.id, status: 'learning' });
    expect(learning.nextReviewAt).toBe('2026-05-27T04:00:00.000Z');
    expect((await context.listVocabularyItems())[0].id).toBe(item.id);
  });

  it('builds a due-first SRS review queue for v1.9.4', () => {
    const { context } = createVocabularyContext();
    const queue = context.buildVocabularyReviewQueue([
      {
        id: 'en:anchor',
        word: 'Anchor',
        status: 'known',
        nextReviewAt: '2026-05-20T00:00:00.000Z',
        createdAt: '2026-05-01T00:00:00.000Z'
      },
      {
        id: 'en:beacon',
        word: 'Beacon',
        status: 'learning',
        nextReviewAt: '2026-05-28T00:00:00.000Z',
        createdAt: '2026-05-02T00:00:00.000Z'
      },
      {
        id: 'en:compass',
        word: 'Compass',
        status: 'learning',
        createdAt: '2026-05-26T00:00:00.000Z'
      }
    ], {
      now: '2026-05-26T12:00:00.000Z'
    });

    expect(queue.map(item => ({
      id: item.id,
      due: item.due,
      reviewReason: item.reviewReason
    }))).toEqual([
      { id: 'en:compass', due: true, reviewReason: 'due' },
      { id: 'en:anchor', due: true, reviewReason: 'due' },
      { id: 'en:beacon', due: false, reviewReason: 'scheduled' }
    ]);
  });

  it('builds a weak-review queue from existing SRS status without a new model', () => {
    const { context } = createVocabularyContext();
    const queue = context.buildVocabularyWeakReviewQueue([
      {
        id: 'en:anchor',
        word: 'Anchor',
        status: 'known',
        nextReviewAt: '2026-05-20T00:00:00.000Z',
        createdAt: '2026-05-01T00:00:00.000Z'
      },
      {
        id: 'en:beacon',
        word: 'Beacon',
        status: 'learning',
        nextReviewAt: '2026-05-28T00:00:00.000Z',
        createdAt: '2026-05-02T00:00:00.000Z'
      },
      {
        id: 'en:compass',
        word: 'Compass',
        status: 'learning',
        nextReviewAt: '2026-05-20T00:00:00.000Z',
        createdAt: '2026-05-03T00:00:00.000Z'
      }
    ], {
      now: '2026-05-26T12:00:00.000Z'
    });

    expect(queue.map(item => ({
      id: item.id,
      status: item.status,
      due: item.due,
      reviewReason: item.reviewReason
    }))).toEqual([
      { id: 'en:compass', status: 'learning', due: true, reviewReason: 'due' },
      { id: 'en:beacon', status: 'learning', due: false, reviewReason: 'scheduled' }
    ]);
  });

  it('builds Markdown export blocks for saved vocabulary', async () => {
    const { context } = createVocabularyContext();
    const { item } = await context.saveVocabularyEntry({
      word: 'Beacon',
      lang: 'en',
      phonetic: '/ˈbiːkən/',
      pos: 'noun',
      translations: ['燈塔', '信標'],
      definition: 'A signal light.',
      examples: [{ src: 'The beacon guided ships.', zh: '信標引導船隻。' }]
    }, 'Beacon context');

    const markdown = context.buildVocabularyMarkdownExport([item]);

    expect(markdown).toContain('### Beacon');
    expect(markdown).toContain('- 音標：/ˈbiːkən/');
    expect(markdown).toContain('- 涵義：燈塔；信標');
    expect(markdown).toContain('- 來源：[Vocabulary Test Page]');
    expect(markdown).toContain('- Tags：#翻翻吧 #vocab/en');
  });

  it('builds Excel-compatible CSV exports with escaped cells', async () => {
    const { context } = createVocabularyContext();
    const { item } = await context.saveVocabularyEntry({
      word: 'Signal, flare',
      lang: 'en',
      translations: ['信號彈', '照明彈'],
      definition: 'A bright, "visible" signal.'
    }, 'Signal context');

    const csv = context.buildVocabularyCsvExport([item]);

    expect(csv.startsWith('\ufeff')).toBe(true);
    expect(csv).toContain('word,lang,translations,definition,sourceTitle,sourceUrl,createdAt,count');
    expect(csv).toContain('"Signal, flare",en,信號彈；照明彈,"A bright, ""visible"" signal."');
    expect(csv).toContain('Vocabulary Test Page');
  });

  it('prefixes formula-leading CSV cells so spreadsheets keep them as text', async () => {
    const { context } = createVocabularyContext();
    const { item } = await context.saveVocabularyEntry({
      word: "=cmd|' /C calc'!A0",
      lang: 'en',
      translations: ['@SUM(1+1)*cmd'],
      definition: '-2+3, plus a comma'
    }, 'Hostile context');

    const csv = context.buildVocabularyCsvExport([item]);

    // 公式字元開頭一律補 '；含逗號者先補前綴再包引號
    expect(csv).toContain("'=cmd|' /C calc'!A0");
    expect(csv).toContain("'@SUM(1+1)*cmd");
    expect(csv).toContain(`"'-2+3, plus a comma"`);
    // 反向：一般值不得被亂加前綴
    expect(csv).not.toContain("'en");
  });

  it('appends a configured vocabulary entry to the exact Obsidian folder once', async () => {
    const { context, runtimeSendMessage } = createVocabularyContext({
      syncStore: {
        obsidianDefaultFolder: 'Learning',
        obsidianVault: 'Main Vault'
      }
    });
    const { item } = await context.saveVocabularyEntry({
      word: 'Compass',
      lang: 'en',
      translations: ['指南針']
    }, 'Compass context');

    const result = await context.exportVocabularyEntryToObsidianIfConfigured(item);
    const updated = (await context.listVocabularyItems())[0];

    expect(result).toEqual({ exported: true, folder: 'Learning' });
    expect(updated.obsidianExportedAt).toBe('2026-05-26T04:00:00.000Z');
    const obsidianCall = runtimeSendMessage.mock.calls.find(call => call[0]?.type === 'OBSIDIAN_URI');
    expect(obsidianCall).toBeTruthy();
    const url = obsidianCall[0].url;
    expect(url).toContain('obsidian://advanced-uri?');
    expect(decodeURIComponent(url)).toContain('filepath=Learning/2026-W22.md');
    expect(decodeURIComponent(url)).toContain('vault=Main Vault');
    expect(decodeURIComponent(url)).toContain('### Compass');
  });

  it('does not mark entry exported when Obsidian URI fails', async () => {
    const { context, runtimeSendMessage } = createVocabularyContext({
      syncStore: { obsidianDefaultFolder: 'Learning' }
    });
    const { item } = await context.saveVocabularyEntry({
      word: 'Fiasco',
      lang: 'en',
      translations: ['慘敗']
    }, 'Fiasco context');

    // 存入時的自動匯出（sendMessage 回 undefined＝成功）已蓋過一次章，先記下時間戳
    const before = await context.getVocabularyEntry(item.id);

    runtimeSendMessage.mockImplementationOnce(async request => {
      if (request?.type === 'OBSIDIAN_URI') return { ok: false, error: '無法開啟 Obsidian URI' };
      return undefined;
    });

    const result = await context.exportVocabularyEntryToObsidianIfConfigured(item);
    const updated = (await context.listVocabularyItems())[0];

    expect(result.exported).toBe(false);
    // 明確失敗不得更新 obsidianExportedAt，之後才能重試
    expect(updated.obsidianExportedAt).toBe(before.obsidianExportedAt);
  });
});

// 單字卡四級評分：簡化 SM-2（ease／intervalDays／reps）。
// 舊資料只有 status，讀取時才推導初始值、不批次改寫 storage；第一次評分才寫回。
describe('Vocabulary four-grade review scheduling', () => {
  const DAY_MS = 24 * 60 * 60 * 1000;
  const NOW = '2026-05-26T04:00:00.000Z';

  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date(NOW));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  const state = (context, item) => ({ ...context.getVocabularySrsState(item) });

  it('migrates legacy status into initial SRS values without touching storage', () => {
    const { context } = createVocabularyContext();
    expect(state(context, { id: 'en:a', word: 'a', status: 'learning' })).toEqual({ ease: 2.5, intervalDays: 1, reps: 0 });
    expect(state(context, { id: 'en:b', word: 'b', status: 'known' })).toEqual({ ease: 2.5, intervalDays: 7, reps: 1 });
    // 沒有 status（很舊的條目）視同 learning
    expect(state(context, { id: 'en:c', word: 'c' })).toEqual({ ease: 2.5, intervalDays: 1, reps: 0 });
    // 欄位壞掉（字串、負數、低於 ease 下限）一律退回 status 對照
    expect(state(context, { id: 'en:d', word: 'd', status: 'known', ease: 'x', intervalDays: -3, reps: 1.5 }))
      .toEqual({ ease: 2.5, intervalDays: 7, reps: 1 });
  });

  it('trusts stored SRS fields only when they still match the stored review dates', () => {
    const { context } = createVocabularyContext();
    const consistent = {
      id: 'en:a', word: 'a', status: 'known', ease: 2.2, intervalDays: 18, reps: 3,
      reviewedAt: '2026-05-01T00:00:00.000Z', nextReviewAt: '2026-05-19T00:00:00.000Z'
    };
    expect(state(context, consistent)).toEqual({ ease: 2.2, intervalDays: 18, reps: 3 });

    // 舊版裝置只改 status／reviewedAt／nextReviewAt、把新欄位原樣留著：日期對不上 → 以 status 為準、保留 ease
    const touchedByOldVersion = {
      ...consistent, status: 'learning',
      reviewedAt: '2026-05-20T00:00:00.000Z', nextReviewAt: '2026-05-21T00:00:00.000Z'
    };
    expect(state(context, touchedByOldVersion)).toEqual({ ease: 2.2, intervalDays: 1, reps: 0 });
  });

  it('schedules the four grades from a migrated learning entry', () => {
    const { context } = createVocabularyContext();
    const item = { id: 'en:a', word: 'a', status: 'learning' };
    const pick = grade => {
      const next = context.scheduleVocabularyReview(item, grade, NOW);
      return { status: next.status, ease: next.ease, intervalDays: next.intervalDays, reps: next.reps };
    };
    expect(pick('again')).toEqual({ status: 'learning', ease: 2.3, intervalDays: 1, reps: 0 });
    expect(pick('hard')).toEqual({ status: 'learning', ease: 2.35, intervalDays: 1, reps: 1 });
    expect(pick('good')).toEqual({ status: 'known', ease: 2.5, intervalDays: 1, reps: 1 });
    expect(pick('easy')).toEqual({ status: 'known', ease: 2.65, intervalDays: 4, reps: 1 });
  });

  it('schedules the four grades from a migrated known entry', () => {
    const { context } = createVocabularyContext();
    const item = { id: 'en:b', word: 'b', status: 'known' };
    const pick = grade => {
      const next = context.scheduleVocabularyReview(item, grade, NOW);
      return { status: next.status, ease: next.ease, intervalDays: next.intervalDays, reps: next.reps };
    };
    expect(pick('again')).toEqual({ status: 'learning', ease: 2.3, intervalDays: 1, reps: 0 });
    expect(pick('hard')).toEqual({ status: 'learning', ease: 2.35, intervalDays: 8, reps: 2 });
    expect(pick('good')).toEqual({ status: 'known', ease: 2.5, intervalDays: 18, reps: 2 });
    expect(pick('easy')).toEqual({ status: 'known', ease: 2.65, intervalDays: 23, reps: 2 });
  });

  it('keeps ease above the floor and intervals under the cap', () => {
    const { context } = createVocabularyContext();
    const low = {
      id: 'en:low', word: 'low', status: 'learning', ease: 1.35, intervalDays: 1, reps: 0,
      reviewedAt: '2026-05-25T04:00:00.000Z', nextReviewAt: '2026-05-26T04:00:00.000Z'
    };
    expect(context.scheduleVocabularyReview(low, 'again', NOW).ease).toBe(1.3);
    expect(context.scheduleVocabularyReview({ ...low, ease: 1.3 }, 'hard', NOW).ease).toBe(1.3);

    const long = {
      id: 'en:long', word: 'long', status: 'known', ease: 3, intervalDays: 300, reps: 6,
      reviewedAt: '2025-07-30T04:00:00.000Z', nextReviewAt: '2026-05-26T04:00:00.000Z'
    };
    expect(context.scheduleVocabularyReview(long, 'easy', NOW).intervalDays).toBe(365);
    expect(context.scheduleVocabularyReview(long, 'good', NOW).intervalDays).toBe(365);
  });

  it('writes the graded entry back with nextReviewAt = reviewedAt + intervalDays', async () => {
    const { context, localStore } = createVocabularyContext();
    const { item } = await context.saveVocabularyEntry({ word: 'Harbor', lang: 'en' }, 'Harbor context');

    const reviewed = await context.reviewVocabularyEntry(item.id, 'easy');

    expect(reviewed).toMatchObject({ id: item.id, word: 'Harbor', count: 1, status: 'known', ease: 2.65, intervalDays: 4, reps: 1 });
    expect(reviewed.reviewedAt).toBe(NOW);
    expect(Date.parse(reviewed.nextReviewAt) - Date.parse(reviewed.reviewedAt)).toBe(4 * DAY_MS);
    expect(localStore.fanFanBaVocabularyItems[item.id]).toMatchObject({ ease: 2.65, intervalDays: 4, reps: 1 });
    // 寫回後再讀，欄位與日期一致 → 直接信任，不會被退回 status 對照
    expect(state(context, localStore.fanFanBaVocabularyItems[item.id])).toEqual({ ease: 2.65, intervalDays: 4, reps: 1 });

    await expect(context.reviewVocabularyEntry(item.id, 'perfect')).rejects.toThrow();
    expect(await context.reviewVocabularyEntry('en:missing', 'good')).toBeNull();
  });

  it('keeps the list-view status toggle consistent with the SRS fields', async () => {
    const { context, localStore } = createVocabularyContext();
    const { item } = await context.saveVocabularyEntry({ word: 'Tide', lang: 'en' }, 'Tide context');
    await context.reviewVocabularyEntry(item.id, 'hard'); // ease 2.35

    const known = await context.updateVocabularyEntryStatus(item.id, 'known');
    expect(known).toMatchObject({ status: 'known', ease: 2.35, intervalDays: 7, reps: 1 });
    expect(known.nextReviewAt).toBe('2026-06-02T04:00:00.000Z');

    const learning = await context.updateVocabularyEntryStatus(item.id, 'learning');
    expect(learning).toMatchObject({ status: 'learning', ease: 2.35, intervalDays: 1, reps: 0 });
    expect(state(context, localStore.fanFanBaVocabularyItems[item.id])).toEqual({ ease: 2.35, intervalDays: 1, reps: 0 });
  });

  it('previews the next interval of each grade for the button hints', () => {
    const { context } = createVocabularyContext();
    expect({ ...context.previewVocabularyReviewIntervals({ id: 'en:b', word: 'b', status: 'known' }) })
      .toEqual({ again: 1, hard: 8, good: 18, easy: 23 });
  });
});

// 面板三格數字與 popup 共用的摘要：純函式、一次走訪
describe('summarizeVocabulary', () => {
  // 台北 2026-05-26 12:00（UTC 04:00）
  const NOW = Date.parse('2026-05-26T12:00:00+08:00');
  const summarize = (items, now = NOW) => {
    const { context } = createVocabularyContext();
    return JSON.parse(JSON.stringify(context.summarizeVocabulary(items, now)));
  };
  const entry = (id, fields = {}) => ({ id: `en:${id}`, word: id, ...fields });

  it('returns zeros and an empty seven-day week for an empty list', () => {
    const summary = summarize([]);
    expect(summary).toMatchObject({ total: 0, due: 0, learning: 0, known: 0, today: 0 });
    expect(summary.week.map(day => day.date)).toEqual([
      '2026-05-20', '2026-05-21', '2026-05-22', '2026-05-23', '2026-05-24', '2026-05-25', '2026-05-26'
    ]);
    expect(summary.week.every(day => day.count === 0)).toBe(true);
    expect(summarize(undefined).total).toBe(0);
  });

  it('counts learning／known by status and due with the same rule as the review queue', () => {
    const items = [
      entry('a', { status: 'learning', createdAt: '2026-05-26T01:00:00.000Z', nextReviewAt: '2026-05-25T00:00:00.000Z' }),
      entry('b', { status: 'known', createdAt: '2026-05-20T01:00:00.000Z', nextReviewAt: '2026-06-20T00:00:00.000Z' }),
      entry('c', { createdAt: '2026-05-24T01:00:00.000Z' }) // 沒有 status：跟清單一樣算還不熟
    ];
    const { context } = createVocabularyContext();
    const queueDue = context.buildVocabularyReviewQueue(items, { now: NOW, limit: 50 }).filter(item => item.due).length;
    const summary = summarize(items);
    expect(summary).toMatchObject({ total: 3, learning: 2, known: 1, due: queueDue });
    expect(queueDue).toBe(2);
  });

  it('counts every due item even past the 50-item review list limit', () => {
    const items = Array.from({ length: 60 }, (_, i) => entry(`w${i}`, {
      status: 'learning', createdAt: '2026-05-01T00:00:00.000Z', nextReviewAt: '2026-05-02T00:00:00.000Z'
    }));
    expect(summarize(items).due).toBe(60);
  });

  it('reports all-known lists without learning entries', () => {
    const items = [entry('a', { status: 'known' }), entry('b', { status: 'known' })];
    expect(summarize(items)).toMatchObject({ total: 2, known: 2, learning: 0 });
  });

  it('splits days at Taipei midnight, matching isVocabularyItemFromToday', () => {
    const items = [
      entry('before', { createdAt: '2026-05-25T15:59:59.000Z' }), // 台北 05-25 23:59:59
      entry('after', { createdAt: '2026-05-25T16:00:00.000Z' }), // 台北 05-26 00:00:00
      entry('legacy', { lastSeenAt: '2026-05-26T02:00:00.000Z' }) // 沒有 createdAt：today 與 week 統一回退 lastSeenAt，避免標題與長條圖矛盾
    ];
    const summary = summarize(items);
    expect(summary.today).toBe(2);
    expect(summary.week.at(-2)).toEqual({ date: '2026-05-25', count: 1 });
    expect(summary.week.at(-1)).toEqual({ date: '2026-05-26', count: 2 });
    expect(summary.week.reduce((sum, day) => sum + day.count, 0)).toBe(3);

    // 與 isVocabularyItemFromToday 逐筆一致（系統時間固定在 NOW）
    jest.useFakeTimers().setSystemTime(new Date(NOW));
    const { context } = createVocabularyContext();
    expect(items.filter(item => context.isVocabularyItemFromToday(item))).toHaveLength(summary.today);
    jest.useRealTimers();
  });

  it('ignores createdAt outside the seven-day window and unparsable dates', () => {
    const items = [
      entry('old', { createdAt: '2026-05-19T03:00:00.000Z' }), // 台北 05-19：第 8 天前
      entry('bad', { createdAt: 'not-a-date' }),
      entry('edge', { createdAt: '2026-05-19T16:00:00.000Z' }) // 台北 05-20 00:00：窗格第一天
    ];
    const summary = summarize(items);
    expect(summary.week[0]).toEqual({ date: '2026-05-20', count: 1 });
    expect(summary.week.reduce((sum, day) => sum + day.count, 0)).toBe(1);
    expect(summary.total).toBe(3);
  });
});
