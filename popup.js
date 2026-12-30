// popup.js — 工具列圖示點擊後的快選彈窗

'use strict';

const ModelRegistry = globalThis.FanFanBaModels || require('./models');
const Storage = globalThis.FanFanBaStorage || require('./storage');
const Shortcuts = globalThis.FanFanBaShortcuts || require('./shortcuts');
const MODELS = ModelRegistry.MODELS;

let popupPageTranslation = {};
let pageActionPending = false;
let pageStatusTimer = null;
let pageStatusRevision = 0;
// 單字本摘要的讀取狀態：loading｜ready｜error；ready 時帶 summary
let popupVocabState = { status: 'loading' };

// 先讓 Chrome 依內容展開彈窗，保留 4px 餘裕。矮螢幕另依實際視窗高度縮小上限。
const POPUP_MAX_HEIGHT = 600 - 4;
const MODEL_LIST_MAX_HEIGHT = 240;
let popupHeightLimit = POPUP_MAX_HEIGHT;
// 長條圖可用高度（px）；count 為 0 的那根留 2px 的底
const SUMMARY_BAR_MAX_HEIGHT = 36;
const SUMMARY_BAR_ZERO_HEIGHT = 2;
const SUMMARY_WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

async function initPopup() {
  // 先讓主按鈕與其他區塊畫出來，摘要讀到再補（不 await）
  void refreshPopupPageTranslation();
  void loadPopupVocabSummary();
  const [sync, secrets] = await Promise.all([
    chrome.storage.sync.get(['model']),
    Storage.getSecrets(getKeyDefaults())
  ]);
  const current = ModelRegistry.normalizeModel(sync.model);
  if (sync.model && current !== sync.model) chrome.storage.sync.set({ model: current });
  renderModels(current);
  renderKeyAlert(current, secrets);
  renderShortcuts(await loadShortcuts());
}

function getKeyDefaults() {
  return Object.fromEntries(Object.values(ModelRegistry.PROVIDERS)
    .map(info => info.apiKeyName).filter(Boolean).map(name => [name, '']));
}

// ── 渲染模型列表 ──────────────────────────────────────
function renderModels(currentId) {
  const list = document.getElementById('modelList');
  list.innerHTML = '';

  // 只能全文翻譯的模型（瀏覽器內建）不給選成主模型，否則選字翻譯等功能全部失敗；同設定頁主選單
  MODELS.filter(m => !m.pageTranslationOnly).forEach(m => {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'model-item' + (m.id === currentId ? ' active' : '');
    // radiogroup 語意：鍵盤／螢幕閱讀器使用者也要能切換模型（review 2026-08-26）
    item.setAttribute('role', 'radio');
    item.tabIndex = m.id === currentId ? 0 : -1;
    item.dataset.model = m.id;
    item.addEventListener('keydown', moveModelSelection);
    item.setAttribute('aria-checked', m.id === currentId ? 'true' : 'false');

    item.innerHTML = `
      <span class="model-dot"></span>
      <span class="model-info">
        <span class="model-title">
          <span class="model-name">${m.name}</span>
          <span class="model-badge">${m.badge}</span>
        </span>
        <span class="model-desc">${m.desc}</span>
      </span>
    `;

    item.addEventListener('click', () => selectModel(m.id, item));
    list.appendChild(item);
  });

  if (!list.querySelector('[tabindex="0"]') && list.firstElementChild) list.firstElementChild.tabIndex = 0;
  renderCurrentModelName(currentId);
  scrollActiveModelIntoView(list);
}

// 一次只捲一層。一般情況只捲清單，空間不足時改由彈窗帶出目前選項。
function scrollActiveModelIntoView(list) {
  if (list.hidden) return;
  const active = list.querySelector('.model-item:focus') || list.querySelector('.model-item.active');
  if (!active) return;
  if (list.style.maxHeight === 'none') {
    active.scrollIntoView({ block: 'nearest' });
  } else if (list.scrollHeight > list.clientHeight) {
    const listBox   = list.getBoundingClientRect();
    const activeBox = active.getBoundingClientRect();
    list.scrollTop += activeBox.top - listBox.top - (list.clientHeight - activeBox.height) / 2;
  }
}

// 收合列上顯示目前選用的模型名稱
function renderCurrentModelName(currentId) {
  const name = document.getElementById('currentModelName');
  if (!name) return;
  name.textContent = MODELS.find(m => m.id === currentId)?.name || '';
}

// ── 模型清單展開／收合 ────────────────────────────────
function setModelListExpanded(expanded) {
  const list = document.getElementById('modelList');
  const toggle = document.getElementById('toggleModelList');
  if (!list || !toggle) return;
  // 收合狀態已經超出視窗時，展開不會再觸發 Chrome 的 resize。
  if (expanded && list.hidden && window.innerHeight && document.body.scrollHeight > window.innerHeight) {
    popupHeightLimit = Math.min(POPUP_MAX_HEIGHT, window.innerHeight);
  }
  // 收起時焦點若還在清單裡（鍵盤選完），移回「更換」鈕，避免焦點掉到看不見的地方
  if (!expanded && list.contains(document.activeElement)) toggle.focus();
  list.hidden = !expanded;
  toggle.setAttribute('aria-expanded', expanded ? 'true' : 'false');
  if (expanded) fitModelListHeight();
  else document.body.classList.remove('compact-models');
}

// 用內容的實際高度扣除清單，不把視窗底部的空白算成其他區塊。
function fitModelListHeight() {
  const list = document.getElementById('modelList');
  if (!list || list.hidden) return;
  const available = () => popupHeightLimit - (document.body.offsetHeight - list.offsetHeight);
  // 每個模型的名稱、供應商和說明換行數不同，第一項不一定最高。
  const tallest = Math.ceil(Math.max(0, ...Array.from(list.children, item => item.getBoundingClientRect().height)));
  document.body.classList.remove('compact-models');
  let room = available();
  if (room < tallest) {
    document.body.classList.add('compact-models');
    room = available();
  }
  // 連最高的一項都放不下時，展開整份清單，讓彈窗成為唯一捲動區。
  list.style.maxHeight = room < tallest ? 'none' : `${Math.min(room, Math.max(tallest, MODEL_LIST_MAX_HEIGHT))}px`;
  scrollActiveModelIntoView(list);
}

// 收合時的 innerHeight 只夠放原有內容。展開後由 Chrome 回報尺寸，才知道是否受限。
window.addEventListener('resize', () => {
  if (document.getElementById('modelList')?.hidden || !window.innerHeight) return;
  if (window.innerHeight < document.body.offsetHeight || window.innerHeight > popupHeightLimit) {
    popupHeightLimit = Math.min(POPUP_MAX_HEIGHT, window.innerHeight);
    fitModelListHeight();
  }
});

// 切換模型、顯示缺金鑰或翻譯狀態時，彈窗達到上限後不一定再觸發 resize。
if (typeof ResizeObserver !== 'undefined') {
  const observer = new ResizeObserver(fitModelListHeight);
  document.querySelectorAll('#vocabSummary, .page-translation, #keyAlert, #openLibraryStatus, #pdfPopupStatus, .model-row, .shortcuts')
    .forEach(el => observer.observe(el));
}

// ── 切換模型 ──────────────────────────────────────────
// 選中狀態本身就是回饋，不另外跳「已切換」；選完收起清單並更新收合列的名稱
function moveModelSelection(event) {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    setModelListExpanded(false);
    return;
  }
  const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
  if (!step) return;
  event.preventDefault();
  const items = [...event.currentTarget.parentElement.children];
  const next = items[(items.indexOf(event.currentTarget) + step + items.length) % items.length];
  next.focus();
  selectModel(next.dataset.model, next, true);
}

let selectionRevision = 0;
function selectModel(id, clickedItem, keepOpen = false) {
  const revision = ++selectionRevision;
  chrome.storage.sync.set({ model: id }, async () => {
    if (revision !== selectionRevision) return;
    document.querySelectorAll('.model-item').forEach(el => {
      el.tabIndex = -1;
      el.classList.remove('active');
      el.setAttribute('aria-checked', 'false');
    });
    clickedItem.tabIndex = 0;
    clickedItem.classList.add('active');
    clickedItem.setAttribute('aria-checked', 'true');
    renderCurrentModelName(id);
    if (!keepOpen) setModelListExpanded(false);
    const secrets = await Storage.getSecrets(getKeyDefaults());
    if (revision !== selectionRevision) return;
    renderKeyAlert(id, secrets);
    void refreshPopupPageTranslation();
  });
}

function getApiKeyStatus(model, secrets) {
  const provider = ModelRegistry.getProvider(model);
  // key 欄位名單一來源：ModelRegistry.PROVIDERS（WS-E M3''）
  // keyless provider（瀏覽器內建）沒有 key 可言，一律視為就緒，否則會顯示假的「缺 key」
  const info = ModelRegistry.PROVIDERS[provider] || ModelRegistry.PROVIDERS.gemini;
  const hasKey = info.keyless ? true : !!secrets[info.apiKeyName];
  return { provider, hasKey };
}

// ── 缺金鑰提醒：只有選的模型用不了時才出現 ──────────────
function renderKeyAlert(model, secrets = {}) {
  const alert = document.getElementById('keyAlert');
  const text = document.getElementById('keyAlertText');
  if (!alert || !text) return;
  const { provider, hasKey } = getApiKeyStatus(model, secrets);
  alert.hidden = hasKey;
  text.textContent = hasKey ? '' : `選字等功能缺少 ${ModelRegistry.PROVIDERS[provider]?.label || ''} API Key`;
}

// ── 目前分頁的全文翻譯 ────────────────────────────────
const activeTabId = async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.id;

async function readPopupPageTranslation() {
  const tabId = await activeTabId();
  if (!Number.isInteger(tabId)) return {};
  const status = await chrome.tabs.sendMessage(tabId, { type: 'FFB_POPUP_PAGE', action: 'status' }, { frameId: 0 })
    .catch(() => null);
  if (!status || status.paused || status.active) return { tabId, status };
  const route = await chrome.runtime.sendMessage({ type: 'POPUP_PAGE_TRANSLATION_ROUTE' });
  return { tabId, status, route };
}

function renderPopupPageTranslation(target, notice = '') {
  popupPageTranslation = target;
  const { status, route } = target;
  const action = document.getElementById('pageTranslationAction');
  const routeText = document.getElementById('pageTranslationRoute');
  const statusText = document.getElementById('pageTranslationStatus');
  const model = status?.active ? status.model : route?.model;
  const provider = model && ModelRegistry.PROVIDERS[ModelRegistry.getProvider(model)];
  action.textContent = status?.active ? '還原原文' : '翻譯這一頁';
  action.disabled = !status || status.paused || (!status.active && (!route?.model || !!route.error));
  routeText.textContent = provider?.keyless ? '裝置端：瀏覽器內建翻譯' : (provider ? `雲端：${provider.label}` : '');
  let detail = route?.error || '';
  if (!status) detail = '目前無法在這個分頁翻譯。一般網頁可重新整理後再試。';
  else if (status.paused) detail = '翻翻吧已在這個網站停用。';
  else if (status.active) detail = status.message;
  else if (!route?.model && !detail) detail = '無法讀取翻譯設定，請重開彈窗。';
  const nextStatus = [notice, detail].filter(Boolean).join(' ');
  if (statusText.textContent !== nextStatus) statusText.textContent = nextStatus;
  renderLibraryButton();
}

// ── 今日摘要 ──────────────────────────────────────────
// 向背景讀整份單字本（只在記憶體裡算，不另存），交給 content/vocabulary.js 的 summarizeVocabulary
async function loadPopupVocabSummary(now = Date.now()) {
  let next = { status: 'error' };
  try {
    const response = await chrome.runtime.sendMessage({ type: 'VOCABULARY_STORE', action: 'list' });
    if (response?.ok === true && Array.isArray(response.items)) {
      next = { status: 'ready', summary: globalThis.summarizeVocabulary(response.items, now), now };
    }
  } catch {
    // 讀取失敗一律顯示「暫時讀不到」，不顯示任何數字
  }
  renderVocabSummary(next);
  return next;
}

// 「12 月 2 日 星期三」：用台北時區切日，中文與數字間留半形空格
function formatSummaryDate(now) {
  const parts = new Intl.DateTimeFormat('zh-TW', {
    timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric', weekday: 'long'
  }).formatToParts(new Date(now));
  const get = type => parts.find(part => part.type === type)?.value || '';
  return `${get('month')} 月 ${get('day')} 日 ${get('weekday')}`;
}

// 'YYYY-MM-DD' → 星期幾的單字；日期本身已是台北日，用 UTC 算星期避免本機時區干擾
function getSummaryWeekday(dateKey) {
  const [year, month, day] = String(dateKey).split('-').map(Number);
  return SUMMARY_WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()] || '';
}

function renderVocabSummary(state) {
  popupVocabState = state;
  const date = document.getElementById('summaryDate');
  const title = document.getElementById('summaryTitle');
  const sub = document.getElementById('summarySub');
  const chart = document.getElementById('summaryChart');
  if (!date || !title || !sub || !chart) {
    renderLibraryButton();
    return;
  }

  // 讀取中與讀取失敗都不顯示任何數字（日期也不顯示，免得出現 0）
  chart.textContent = '';
  chart.hidden = true;
  chart.removeAttribute('aria-label');
  date.textContent = '';
  sub.textContent = '';
  if (state.status === 'loading') {
    title.textContent = '讀取中…';
  } else if (state.status !== 'ready') {
    title.textContent = '單字資料暫時讀不到';
  } else {
    const { summary, now } = state;
    date.textContent = formatSummaryDate(now);
    if (summary.total === 0) {
      title.textContent = '還沒有收藏單字';
      // 窄版以完整片語換行，避免「收藏」被拆散。
      for (const part of ['查單字時按結果卡上的', '「收藏」就會收進來']) {
        const span = document.createElement('span');
        span.textContent = part;
        sub.append(span);
      }
    } else {
      title.textContent = summary.today > 0 ? `今天收了 ${summary.today} 個字` : '今天還沒收新的字';
      sub.textContent = summary.due > 0 ? `${summary.due} 個等你複習` : '沒有待複習的字';
      renderSummaryChart(chart, summary.week);
    }
  }
  renderLibraryButton();
}

// 近 7 天長條圖：最大值那根滿高，0 那根留 2px 的底；7 天全 0 不畫
function renderSummaryChart(chart, week = []) {
  const max = Math.max(0, ...week.map(day => day.count || 0));
  if (!week.length || max === 0) return;
  const total = week.reduce((sum, day) => sum + (day.count || 0), 0);
  const todayCount = week[week.length - 1].count || 0;
  week.forEach((day, index) => {
    const count = day.count || 0;
    const isToday = index === week.length - 1;
    const label = `星期${getSummaryWeekday(day.date)}，${count} 個`;
    const col = document.createElement('div');
    col.className = 'summary-bar-col';
    col.setAttribute('role', 'listitem');
    col.setAttribute('aria-label', label);
    const bar = document.createElement('div');
    bar.className = 'summary-bar' + (count === 0 ? ' is-zero' : '') + (isToday ? ' is-today' : '');
    bar.style.height = `${count === 0 ? SUMMARY_BAR_ZERO_HEIGHT : Math.max(SUMMARY_BAR_ZERO_HEIGHT + 1, Math.round(count / max * SUMMARY_BAR_MAX_HEIGHT))}px`;
    bar.title = label;
    bar.setAttribute('aria-label', label);
    const dayLabel = document.createElement('span');
    dayLabel.className = 'summary-day' + (isToday ? ' is-today' : '');
    dayLabel.setAttribute('aria-hidden', 'true');
    dayLabel.textContent = getSummaryWeekday(day.date);
    col.append(bar, dayLabel);
    chart.appendChild(col);
  });
  chart.setAttribute('aria-label', `近 7 天新收單字：共 ${total} 個，今天 ${todayCount} 個`);
  chart.hidden = false;
}

// ── 「複習」鈕：在目前分頁打開單字本 ──────────────────
// 目前分頁收不到訊息（內部頁、還沒重新整理、網站已停用）就停用，並在按鈕下方寫明原因
function renderLibraryButton() {
  const button = document.getElementById('openLibrary');
  if (!button) return;
  const due = popupVocabState.status === 'ready' ? popupVocabState.summary.due : 0;
  button.textContent = due > 0 ? `複習 ${due}` : '單字本';
  const status = popupPageTranslation.status;
  button.disabled = !status || !!status.paused;

  const reasonEl = document.getElementById('openLibraryStatus');
  if (!reasonEl) return;
  let reason = '';
  if (!status) reason = '目前無法在這個分頁開啟單字本。一般網頁可重新整理後再試。';
  else if (status.paused) reason = '翻翻吧已在這個網站停用，無法開啟單字本。';
  reasonEl.textContent = reason;
  reasonEl.hidden = !reason;
}

async function openLibraryFromPopup() {
  const button = document.getElementById('openLibrary');
  if (!button || button.disabled) return;
  const due = popupVocabState.status === 'ready' ? popupVocabState.summary.due : 0;
  button.disabled = true;
  let response = null;
  try {
    const tabId = await activeTabId();
    if (Number.isInteger(tabId)) {
      response = await chrome.tabs.sendMessage(tabId, {
        type: 'FFB_POPUP_PAGE', action: 'open-library', tab: due > 0 ? 'review' : 'vocabulary'
      }, { frameId: 0 });
    }
  } catch {
    response = null;
  }
  if (response?.ok) {
    window.close();
    return;
  }
  renderPopupPageTranslation(await readPopupPageTranslation().catch(() => ({})), '無法在這個分頁開啟單字本。');
}

function schedulePopupPageStatus() {
  clearTimeout(pageStatusTimer);
  if (popupPageTranslation.status?.active) {
    pageStatusTimer = setTimeout(refreshPopupPageTranslation, 750);
  }
}

async function refreshPopupPageTranslation() {
  if (pageActionPending || !document.getElementById('pageTranslationAction')) return;
  clearTimeout(pageStatusTimer);
  const revision = ++pageStatusRevision;
  const target = await readPopupPageTranslation().catch(() => ({}));
  if (revision !== pageStatusRevision) return;
  renderPopupPageTranslation(target);
  schedulePopupPageStatus();
}

async function runPopupPageTranslation() {
  const button = document.getElementById('pageTranslationAction');
  if (pageActionPending || button.disabled) return;
  pageActionPending = true;
  pageStatusRevision += 1;
  clearTimeout(pageStatusTimer);
  button.setAttribute('aria-busy', 'true');

  const shown = popupPageTranslation;
  try {
    const current = await readPopupPageTranslation();
    const { status, route, tabId } = current;
    if (!status || status.paused || (await activeTabId()) !== tabId
      || tabId !== shown.tabId || status.documentKey !== shown.status.documentKey
      || status.active !== shown.status.active || route?.model !== shown.route?.model || route?.error) {
      renderPopupPageTranslation(current, '分頁或翻譯設定已變更，請再確認。');
      return;
    }
    const updated = await chrome.tabs.sendMessage(tabId, {
      type: 'FFB_POPUP_PAGE',
      action: status.active ? 'restore' : 'start',
      documentKey: status.documentKey,
      model: route?.model
    }, { frameId: 0 });
    if (!updated) {
      renderPopupPageTranslation(await readPopupPageTranslation(), '頁面已變更，請再確認。');
    } else if (updated.active || updated.paused) {
      renderPopupPageTranslation({ tabId, status: updated });
    } else {
      const notice = status.active ? '已還原原文。' : '未能啟動翻譯，請重試。';
      renderPopupPageTranslation(await readPopupPageTranslation(), notice);
    }
  } catch {
    renderPopupPageTranslation(await readPopupPageTranslation().catch(() => ({})), '無法操作目前分頁，請重試。');
  } finally {
    button.removeAttribute('aria-busy');
    pageActionPending = false;
    schedulePopupPageStatus();
  }
}

// ── 快捷鍵 ────────────────────────────────────────────
// 顯示瀏覽器實際綁定的鍵：預設鍵可能跟其他擴充衝突而沒綁上，使用者也可能自己改過
const { SHORTCUT_COMMANDS, SHORTCUTS_PAGE_URL } = Shortcuts;

async function loadShortcuts() {
  return Shortcuts.loadShortcuts({ fallback: [] });
}

function renderShortcuts(commands = []) {
  const list = document.getElementById('shortcutList');
  if (!list) return;
  list.textContent = '';
  const byName = new Map(commands.map(command => [command.name, command]));
  SHORTCUT_COMMANDS.forEach(name => {
    const command = byName.get(name);
    if (!command) return;
    const desc = command.description || name;
    const keyText = command.shortcut || '未設定';
    const row = document.createElement('div');
    row.className = 'shortcut-row';
    row.title = `${desc}：${keyText}`;
    const label = document.createElement('span');
    label.className = 'visually-hidden';
    label.textContent = desc;
    const key = document.createElement('span');
    key.className = 'shortcut-key' + (command.shortcut ? '' : ' unset');
    key.textContent = keyText;
    row.append(label, key);
    list.appendChild(row);
  });
}

// chrome:// 頁面不能用一般連結開，要走 tabs.create
document.getElementById('openShortcuts')?.addEventListener('click', () => {
  Shortcuts.openShortcutsPage();
});

// ── 開啟設定頁 ────────────────────────────────────────
document.getElementById('openOptions').addEventListener('click', () => {
  chrome.runtime.openOptionsPage();
});

// 直接開到「模型與金鑰」分類：優先走 background OPEN_OPTIONS 重用已開著的設定分頁，失敗才退回 tabs.create
document.getElementById('keyAlertAction')?.addEventListener('click', () => {
  Promise.resolve(chrome.runtime.sendMessage({ type: 'OPEN_OPTIONS', section: 'model' }))
    .then(res => { if (res?.error) throw new Error(res.error); })
    .catch(() => chrome.tabs.create({ url: chrome.runtime.getURL('options.html#model') }));
});

async function openPdfFromPopup(current, button) {
  button.disabled = true;
  const status = document.getElementById('pdfPopupStatus');
  status.hidden = true;
  try {
    if (current) {
      const tabId = await activeTabId();
      const response = await chrome.runtime.sendMessage({ type: 'OPEN_CURRENT_PDF', tabId });
      if (!response?.ok) throw new Error('無法開啟目前 PDF');
    } else {
      await chrome.tabs.create({ url: chrome.runtime.getURL('reader/pdf.html') });
    }
  } catch {
    status.textContent = '無法開啟 PDF 閱讀器，請重試。';
    status.hidden = false;
  } finally {
    button.disabled = false;
  }
}

// 「開 PDF」預設收合，點開才顯示兩個選項
function setPdfOptionsExpanded(expanded) {
  const toggle = document.getElementById('pdfToggle');
  const options = document.getElementById('pdfOptions');
  if (!toggle || !options) return;
  options.hidden = !expanded;
  toggle.setAttribute('aria-expanded', expanded ? 'true' : 'false');
  // 清單已展開時，PDF 選項多出的高度要從清單扣掉
  fitModelListHeight();
}

document.getElementById('pdfToggle')?.addEventListener('click', event => {
  setPdfOptionsExpanded(event.currentTarget.getAttribute('aria-expanded') !== 'true');
});
document.getElementById('toggleModelList')?.addEventListener('click', event => {
  setModelListExpanded(event.currentTarget.getAttribute('aria-expanded') !== 'true');
});
document.getElementById('openLibrary')?.addEventListener('click', openLibraryFromPopup);
document.getElementById('openCurrentPdf')?.addEventListener('click', event => openPdfFromPopup(true, event.currentTarget));
document.getElementById('openLocalPdf')?.addEventListener('click', event => openPdfFromPopup(false, event.currentTarget));
document.getElementById('pageTranslationAction')?.addEventListener('click', runPopupPageTranslation);
initPopup();

if (typeof module !== 'undefined' && module.exports) { module.exports = { initPopup, renderModels, selectModel, renderKeyAlert, getApiKeyStatus, renderShortcuts, loadShortcuts, refreshPopupPageTranslation, runPopupPageTranslation, loadPopupVocabSummary, renderVocabSummary, openLibraryFromPopup, setModelListExpanded, setPdfOptionsExpanded, SHORTCUTS_PAGE_URL, MODELS }; }
