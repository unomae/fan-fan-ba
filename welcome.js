// welcome.js — Onboarding 頁面互動邏輯
'use strict';

const ModelRegistry = globalThis.FanFanBaModels || require('./models');
const Storage = globalThis.FanFanBaStorage || require('./storage');
const Shortcuts = globalThis.FanFanBaShortcuts || require('./shortcuts');

// 手動勾選的狀態存這裡。step 1／2 不存——它們每次都從真實狀態重算，
// 存下來只會多一份會過期的副本。
const ONBOARDING_KEY = 'fanFanBaOnboarding';

// 徽章文字集中在這裡，`computeStepStates` 只回傳布林，避免同一組字散在兩處
// actionDoneText／actionTodoText：步驟動作鈕的文字會跟著完成狀態換（目前只有 step 1）
const STEP_LABELS = {
  apikey:   { doneText: '已設定', todoText: '還沒設定', actionDoneText: '修改金鑰', actionTodoText: '設定金鑰' },
  firstuse: { doneText: '已用過', todoText: '還沒用過' },
  obsidian: { doneText: '已完成', todoText: '標記完成' }
};

const STEP_TOTAL = Object.keys(STEP_LABELS).length;

// 快捷鍵：顯示瀏覽器實際綁定的鍵（預設鍵可能跟其他擴充衝突而沒綁上，使用者也可能改過）
const { SHORTCUT_COMMANDS, SHORTCUTS_PAGE_URL } = Shortcuts;

// 開設定頁並直接跳到指定分類：優先走 background OPEN_OPTIONS 重用已開著的設定分頁，失敗才退回 tabs.create
function openOptionsAt(section) {
  Promise.resolve(chrome.runtime.sendMessage({ type: 'OPEN_OPTIONS', section }))
    .then(res => { if (res?.error) throw new Error(res.error); })
    .catch(() => chrome.tabs.create({ url: chrome.runtime.getURL(`options.html#${section}`) }));
}

async function readManualState() {
  try {
    const stored = await chrome.storage.local.get(ONBOARDING_KEY);
    const value = stored?.[ONBOARDING_KEY];
    return { obsidianDone: Boolean(value && value.obsidianDone) };
  } catch {
    // 讀不到就當沒勾。onboarding 頁壞掉不該擋住使用者。
    return { obsidianDone: false };
  }
}

async function writeManualState(state) {
  try {
    await chrome.storage.local.set({ [ONBOARDING_KEY]: state });
  } catch { /* 存不進去就只影響這次顯示，不值得打斷 */ }
}

/**
 * 算出三個 step 的完成狀態。
 *
 * step 1／2 自動偵測：預設模型是否已填好對應設定、有沒有真的用過一次，都有現成的真實來源
 * （secrets 與 diagnostics 計數），問使用者反而不準。
 *
 * step 3 沒有對應計數器（diagnostics 只記 translate／explain／optimize／pageTranslations，
 * 沒有「存進 Obsidian 幾次」），所以交給使用者自己勾。單字本的 `exported` 旗標理論上可以
 * 當代理指標，但那要向 background 要整份單字本，為一個提示性的勾不划算。
 */
async function computeStepStates() {
  const [secrets, diagnostics, manual, settings] = await Promise.all([
    Storage.getSecrets({ apiKey: '', groqApiKey: '', openrouterApiKey: '', customApiKey: '' }),
    Storage.getDiagnostics(),
    readManualState(),
    chrome.storage.sync.get(['model', 'customApiBase', 'customModelName'])
  ]);

  const model = ModelRegistry.getModel(ModelRegistry.normalizeModel(settings.model));
  const ready = ModelRegistry.isModelConfigured(model, secrets, settings);
  const actions = diagnostics?.actions || {};
  const usedOnce = Number(actions.translate || 0) + Number(actions.explain || 0)
    + Number(actions.optimize || 0) + Number(diagnostics?.pageTranslations || 0) > 0;

  return { apikey: ready, firstuse: usedOnce, obsidian: manual.obsidianDone };
}

function renderStepStates(states) {
  Object.entries(STEP_LABELS).forEach(([name, labels]) => {
    const step = document.querySelector(`[data-step="${name}"]`);
    if (!step) return;
    const done = Boolean(states?.[name]);
    step.classList.toggle('is-done', done);
    const badge = step.querySelector('[data-step-state]');
    if (badge) badge.textContent = done ? labels.doneText : labels.todoText;
    // 完成後按鈕仍可點（讓人回去改），只換文字
    const action = step.querySelector('[data-step-action]');
    if (action && labels.actionTodoText) {
      action.textContent = done ? labels.actionDoneText : labels.actionTodoText;
    }
  });
}

// 標題下方的「已完成 N／3」與進度條
function renderProgress(states) {
  const count = Object.keys(STEP_LABELS).filter(name => Boolean(states?.[name])).length;
  const text = count === STEP_TOTAL ? '三個步驟都完成了' : `已完成 ${count}／${STEP_TOTAL}`;

  const label = document.getElementById('progressText');
  if (label) label.textContent = text;

  const bar = document.getElementById('progressBar');
  if (bar) {
    bar.setAttribute('aria-valuenow', String(count));
    bar.setAttribute('aria-valuetext', text);
  }

  const fill = document.getElementById('progressFill');
  if (fill) fill.style.width = `${(count / STEP_TOTAL) * 100}%`;
}

async function refreshSteps() {
  let states;
  try {
    states = await computeStepStates();
  } catch {
    // 讀不到真實狀態就全部顯示未完成。這是提示性的清單，不該因為 storage 抖一下
    // 就讓整頁停在「檢查中…」或丟出未處理的 rejection（頁面載入時就會炸）。
    states = {};
  }
  renderStepStates(states);
  renderProgress(states);
}

// 讀不到（API 不存在或丟例外）回傳 null，讓表格整欄「目前綁定」不顯示；
// 跟 popup 不同，這裡要分得出「讀不到」與「讀到但沒綁」。
async function loadShortcuts() {
  return Shortcuts.loadShortcuts({ fallback: null });
}

function renderShortcuts(commands) {
  const available = Array.isArray(commands);
  document.querySelectorAll('[data-shortcut-current-col]').forEach(header => {
    header.hidden = !available;
  });
  document.querySelectorAll('[data-shortcut-current]').forEach(cell => {
    cell.hidden = !available;
    cell.textContent = '';
    if (!available) return;
    const name = cell.dataset.shortcutCurrent;
    const command = SHORTCUT_COMMANDS.includes(name) ? commands.find(item => item?.name === name) : null;
    if (command?.shortcut) {
      const key = document.createElement('kbd');
      key.textContent = command.shortcut;
      cell.appendChild(key);
    } else {
      // 沒綁上（例如預設鍵跟其他擴充衝突）寫「未設定」，與 popup 一致
      const unset = document.createElement('span');
      unset.className = 'shortcut-unset';
      unset.textContent = '未設定';
      cell.appendChild(unset);
    }
  });
}

async function refreshShortcuts() {
  renderShortcuts(await loadShortcuts());
}

function wireUp() {
  document.getElementById('btnSettings')?.addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
  });

  document.getElementById('btnClose')?.addEventListener('click', () => {
    window.close();
  });

  document.querySelector('[data-step-toggle]')?.addEventListener('click', async () => {
    const manual = await readManualState();
    await writeManualState({ obsidianDone: !manual.obsidianDone });
    await refreshSteps();
  });

  // 每步的動作鈕：data-step-action 的值就是設定頁的分類錨點
  document.querySelectorAll('[data-step-action]').forEach(button => {
    button.addEventListener('click', () => openOptionsAt(button.dataset.stepAction));
  });

  // chrome:// 頁面不能用一般連結開，要走 tabs.create
  document.getElementById('btnShortcuts')?.addEventListener('click', () => {
    Shortcuts.openShortcutsPage();
  });

  // 使用者按「前往設定」去設 key，再切回這個分頁時要看到 step 1 變成已設定——
  // 沒有這段，閉環就斷在「設完了但這頁還說你沒設」。快捷鍵同理（改完鍵回來要看到新綁定）。
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      refreshSteps();
      refreshShortcuts();
    }
  });

  refreshSteps();
  refreshShortcuts();
}

wireUp();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    computeStepStates, renderStepStates, renderProgress, refreshSteps,
    loadShortcuts, renderShortcuts, refreshShortcuts,
    ONBOARDING_KEY, SHORTCUTS_PAGE_URL
  };
}
