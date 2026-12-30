// options.js — 設定頁入口協調器：載入各領域模組、管理模型／金鑰／語言表單與連線測試

'use strict';

const ModelRegistry = globalThis.FanFanBaModels || require('./models');
const Storage = globalThis.FanFanBaStorage || require('./storage');
const Shortcuts = globalThis.FanFanBaShortcuts || require('./shortcuts');
const CloudSync = globalThis.FanFanBaCloudSync || require('./cloud-sync');
const VocabBackup = globalThis.FanFanBaVocabularyBackup || require('./vocabulary-backup');
const CustomActions = globalThis.FanFanBaCustomActions || require('./custom-actions');
const Glossary = globalThis.FanFanBaGlossary || require('./content/glossary');
// 設定頁與 content 共用 DOM helper 與自訂動作版面（瀏覽器端由 <script> 掛在全域）
const Dom = typeof globalThis.ffbEl === 'function' ? globalThis : require('./content/dom');
const ActionRender = typeof globalThis.buildCustomActionContent === 'function'
  ? globalThis
  : require('./content/custom-action-render');

// Node/Jest 環境優先走 require 以完整支援 jest.isolateModules()；瀏覽器端讀 options.html 預先載入的工廠
function loadOptionsModule(name, relPath) {
  return typeof require === 'function' ? require(relPath) : globalThis.FanFanBaOptionsModules[name];
}

const ctx = {
  ModelRegistry,
  Storage,
  Shortcuts,
  CloudSync,
  VocabBackup,
  CustomActions,
  Glossary,
  Dom,
  ActionRender
};

ctx.shared = loadOptionsModule('shared', './options/shared')(ctx);
const {
  $,
  SYNC_SETTING_KEYS,
  providerName,
  setModelSelectValue,
  showStatus,
  fetchWithTimeout
} = ctx.shared;

// 先建立全部領域模組並掛回 ctx，再進行初始化，杜絕跨模組 TDZ 相依
ctx.vocabulary = loadOptionsModule('vocabularyBackup', './options/vocabulary-backup-ui')(ctx);
ctx.diagnostics = loadOptionsModule('diagnostics', './options/diagnostics')(ctx);
ctx.navigation = loadOptionsModule('navigation', './options/navigation')(ctx);
ctx.backup = loadOptionsModule('backupCrypto', './options/backup-crypto')(ctx);
ctx.cloud = loadOptionsModule('cloudSyncUi', './options/cloud-sync-ui')(ctx);
ctx.glossary = loadOptionsModule('glossaryEditor', './options/glossary-editor')(ctx);
ctx.compare = loadOptionsModule('modelCompare', './options/model-compare')(ctx);
ctx.actions = loadOptionsModule('actionEditor', './options/action-editor')(ctx);

// ── 核心模型／金鑰／語言表單 ──────────────────────────────
function renderModelSelect() {
  const select = $('model');
  if (!select || select.tagName !== 'SELECT') return;

  const providerLabels = {
    groq: 'Groq（需 Groq API Key）',
    gemini: 'Gemini（需 Gemini API Key）',
    openrouter: 'OpenRouter（需 OpenRouter API Key）',
    custom: '自訂端點（需在下方填寫網址、模型與金鑰）'
  };

  // pageTranslationOnly 的模型（瀏覽器內建）刻意不進主選單：它給不出詞典要的結構化 JSON
  Dom.ffbClear(select).append(...['groq', 'gemini', 'openrouter', 'custom'].map(provider => {
    const options = ModelRegistry.MODELS
      .filter(model => model.provider === provider && !model.pageTranslationOnly)
      .map(model => Dom.ffbEl('option', { value: model.id }, `${model.name}（${model.desc}）`));
    return Dom.ffbEl('optgroup', { label: providerLabels[provider] }, options);
  }));
}

function renderPageTranslationModelSelect() {
  const select = $('pageTranslationModel');
  if (!select || select.tagName !== 'SELECT') return;

  Dom.ffbClear(select).append(
    Dom.ffbEl('option', { value: '' }, '跟隨主模型'),
    ...ModelRegistry.MODELS.map(model => Dom.ffbEl('option', { value: model.id }, `${model.name}（${model.desc}）`))
  );
}

function buildFeatureModelOptions(defaultValue) {
  return [
    Dom.ffbEl('option', { value: defaultValue }, '跟隨主模型'),
    ...ModelRegistry.MODELS
      .filter(model => !model.pageTranslationOnly)
      .map(model => Dom.ffbEl('option', { value: model.id }, `${model.name}（${providerName(model.provider)}）`))
  ];
}

function renderDictionaryModelSelect() {
  const select = $('dictionaryModel');
  if (select) Dom.ffbClear(select).append(...buildFeatureModelOptions(''));
}

function renderLanguageSelects() {
  const targetSelect = $('targetLanguage');
  const explanationSelect = $('explanationLanguage');
  const ttsSelect = $('ttsLanguageMode');
  if (targetSelect) {
    Dom.ffbClear(targetSelect).append(...ModelRegistry.LANGUAGE_OPTIONS.map(lang => Dom.ffbEl('option', { value: lang.id }, lang.name)));
  }
  if (explanationSelect) {
    Dom.ffbClear(explanationSelect).append(...ModelRegistry.EXPLANATION_LANGUAGE_OPTIONS.map(lang => Dom.ffbEl('option', { value: lang.id }, lang.name)));
  }
  if (ttsSelect) {
    Dom.ffbClear(ttsSelect).append(...ModelRegistry.TTS_LANGUAGE_OPTIONS.map(mode => Dom.ffbEl('option', { value: mode.id }, mode.name)));
  }
}

// 缺什麼才能用這個模型；回傳 null 表示可用。focusId 是「前往填寫」要聚焦的欄位
function getFeatureModelGap(modelId) {
  if (!modelId || modelId === 'default') return null;
  const model = ModelRegistry.MODELS.find(item => item.id === modelId);
  const provider = model && ModelRegistry.PROVIDERS[model.provider];
  if (!provider || provider.keyless) return null;
  const valueOf = id => String($(id)?.value || '').trim();
  if (provider.userConfigured) {
    const missing = ['customApiBase', 'customModelName', provider.apiKeyName].find(id => !valueOf(id));
    return missing ? { message: '自訂端點的網址、模型名稱或金鑰還沒填', focusId: missing } : null;
  }
  return valueOf(provider.apiKeyName) ? null : { message: `缺 ${provider.label} API Key`, focusId: provider.apiKeyName };
}

function updateFeatureModelHints() {
  document.querySelectorAll('select[data-feature-model]').forEach(select => {
    const hintId = `${select.id}-hint`;
    let hint = $(hintId);
    const gap = getFeatureModelGap(select.value);
    if (!gap) {
      hint?.remove();
      select.removeAttribute('aria-describedby');
      return;
    }
    if (!hint) {
      hint = Dom.ffbEl('div', { id: hintId, class: 'feature-model-hint' });
      select.after(hint);
    }
    const go = Dom.ffbEl('button', { type: 'button' }, '前往填寫');
    go.addEventListener('click', () => {
      const target = $(gap.focusId);
      // 自訂端點的欄位收在「進階」裡，先打開才聚焦得到
      ctx.navigation.openAncestorDetails(target);
      target?.scrollIntoView?.({ block: 'center' });
      target?.focus();
    });
    Dom.ffbClear(hint).append(
      Dom.ffbEl('span', { class: 'diagnostics-dot warn', 'aria-hidden': 'true' }),
      Dom.ffbEl('span', null, [`${gap.message}，這個功能會無法使用。`, go])
    );
    select.setAttribute('aria-describedby', hintId);
  });
  renderProviderKeyStates();
  renderFeatureModelsSummary();
}

// 「各功能使用的模型」收合列的摘要：讀各列的已儲存值（data-saved-model），不讀表單上還沒存的選擇。
// 動作列的 data-saved-model 由 action-editor 寫；字典與全文翻譯由 loadSettings 與儲存成功時寫
let lastFeatureModelsSummary = '';

function featureModelRowName(select) {
  const label = document.querySelector(`label[for="${select.id}"]`);
  // 「字典（20 字以內的翻譯）」只取功能名稱
  return String(label?.textContent || select.id).replace(/（[^）]*）/g, '').trim();
}

function renderFeatureModelsSummary() {
  const summary = $('featureModelsSummary');
  const details = $('featureModelsDetails');
  if (!summary || !details) return;
  const selects = [...document.querySelectorAll('select[data-feature-model]')];
  const overridden = selects.filter(select => {
    const saved = select.dataset.savedModel || '';
    return saved && saved !== 'default';
  });
  const text = overridden.length
    ? `${overridden.length} 個功能另外指定：${overridden.map(featureModelRowName).join('、')}`
    : `${selects.length} 個功能都跟隨預設模型`;
  summary.textContent = text;
  // 已存的指定有變動時才自動展開；使用者自己收起後，重畫同一份摘要不再打開
  if (overridden.length && text !== lastFeatureModelsSummary) details.open = true;
  lastFeatureModelsSummary = text;
}

function getProvidersInUse() {
  const mainModel = $('model')?.value || '';
  const ids = [mainModel, ...[...document.querySelectorAll('select[data-feature-model]')]
    .map(select => (!select.value || select.value === 'default' ? mainModel : select.value))];
  return new Set(ids.map(id => ModelRegistry.MODELS.find(model => model.id === id)?.provider).filter(Boolean));
}

function renderProviderKeyStates() {
  const KEY_STATE_TEXT = { 'in-use': '使用中', missing: '缺 Key', filled: '已填', empty: '未填' };
  const inUse = getProvidersInUse();
  const valueOf = id => String($(id)?.value || '').trim();
  document.querySelectorAll('[data-key-state-for]').forEach(el => {
    const name = el.dataset.keyStateFor;
    const provider = ModelRegistry.PROVIDERS[name];
    if (!provider) return;
    const fieldIds = provider.userConfigured ? ['customApiBase', 'customModelName', provider.apiKeyName] : [provider.apiKeyName];
    const filled = fieldIds.every(id => valueOf(id));
    const state = inUse.has(name) ? (filled ? 'in-use' : 'missing') : (filled ? 'filled' : 'empty');
    el.dataset.state = state;
    el.textContent = KEY_STATE_TEXT[state];
  });
}

function initFeatureModelHints() {
  document.addEventListener('change', event => {
    if (event.target?.matches?.('#model, select[data-feature-model]')) updateFeatureModelHints();
    // 預設模型改選自訂端點時，打開下方的進階區塊讓使用者填網址
    if (event.target?.id === 'model' && ModelRegistry.getProvider(event.target.value) === 'custom' && $('customEndpointCard')) {
      $('customEndpointCard').open = true;
    }
  });
  ['apiKey', 'groqApiKey', 'openrouterApiKey', 'customApiKey', 'customApiBase', 'customModelName'].forEach(id => {
    $(id)?.addEventListener('input', updateFeatureModelHints);
  });
}

// 每個欄位以最後一次讀入的值為準。外部更新只接手未編輯的欄位。
const secretFields = ['apiKey', 'groqApiKey', 'openrouterApiKey', 'customApiKey', 'ttsApiKey'];
const formFields = [...SYNC_SETTING_KEYS, ...secretFields];
const baseline = {};
let settingsReady = false;
let editRevision = 0;
let testRevision = 0;

function normalizedField(id, value) {
  switch (id) {
    case 'model': return ModelRegistry.normalizeModel(value);
    case 'targetLanguage': return ModelRegistry.normalizeLanguage(value, 'zh-TW');
    case 'explanationLanguage': return ModelRegistry.normalizeExplanationLanguage(value, 'target');
    case 'ttsLanguageMode': return ModelRegistry.normalizeTtsLanguageMode(value, 'auto');
    case 'vocabularyHighlightMode': return value === 'auto' ? 'auto' : 'off';
    default: return String(value || '').trim();
  }
}

function applyField(id, value) {
  const field = $(id);
  if (!field) return;
  const next = normalizedField(id, value);
  if (['model', 'dictionaryModel', 'pageTranslationModel'].includes(id)) setModelSelectValue(field, next);
  else field.value = next;
  baseline[id] = field.value;
  if (field.hasAttribute('data-feature-model')) field.dataset.savedModel = field.value;
}

async function readSettings() {
  const [sync, local] = await Promise.all([chrome.storage.sync.get(SYNC_SETTING_KEYS), Storage.getSecrets({})]);
  return { ...sync, ...local };
}

async function loadSettings() {
  const values = await readSettings();
  for (const id of formFields) applyField(id, values[id]);
  settingsReady = true;
  ctx.compare.invalidateComparison();
  if (values.customApiBase && $('customEndpointCard')) $('customEndpointCard').open = true;
  updateFeatureModelHints();
  ctx.navigation.clearSettingsDirty(['model', 'language', 'obsidian']);
}

function invalidateTest() {
  testRevision++;
  $('btnTest').disabled = false;
  if ($('btnTestCustom')) $('btnTestCustom').disabled = false;
  if ($('status')?.dataset.connection || $('status')?.className === 'ok') showStatus('', '');
}

function showTestStatus(revision, type, text) {
  if (revision !== testRevision) return;
  showStatus(type, text);
  $('status').dataset.connection = 'true';
}

function syncExternalFields(changes, area) {
  if (!settingsReady || !['local', 'sync'].includes(area)) return;
  if (area === 'local' ? secretFields.some(id => id !== 'ttsApiKey' && changes[id])
                       : changes.customApiBase || changes.customModelName) {
    ctx.compare.invalidateComparison();
    if (document.querySelector('[data-panel-content="compare"]:not([hidden])')) ctx.compare.renderCompareModels();
  }
  let refreshed = false;
  for (const id of area === 'local' ? secretFields : SYNC_SETTING_KEYS) {
    if (!changes[id] || !$(id) || $(id).value !== baseline[id]) continue;
    if (normalizedField(id, changes[id].newValue) === baseline[id]) continue;
    applyField(id, changes[id].newValue);
    if (id === 'targetLanguage') ctx.compare.invalidateComparison();
    refreshed = true;
  }
  if (refreshed) {
    invalidateTest();
    updateFeatureModelHints();
  }
}

ctx.core = {
  buildFeatureModelOptions,
  updateFeatureModelHints,
  loadSettings,
  invalidateTest
};

// ── 顯示 / 隱藏 API Key 共用函式 ─────────────────────
function bindToggleVis(btnId, inputId, showId, hideId) {
  $(btnId).addEventListener('click', () => {
    const input = $(inputId);
    const isHidden = input.type === 'password';
    input.type = isHidden ? 'text' : 'password';
    $(showId).style.display = isHidden ? 'none' : '';
    $(hideId).style.display = isHidden ? '' : 'none';
  });
}

// ── 自訂 OpenAI 相容端點 ─────────────────────────────
async function prepareCustomEndpointSettings({ apiBase = '', modelName = '', required = false } = {}) {
  const rawBase = String(apiBase || '').trim();
  const customModelName = String(modelName || '').trim();
  if (!rawBase) {
    if (required) return { ok: false, error: '使用自訂端點請先填寫 API 網址與模型名稱' };
    return { ok: true, settings: { customApiBase: '', customModelName } };
  }
  let endpoint;
  try {
    endpoint = ModelRegistry.normalizeCustomEndpoint(rawBase);
  } catch (error) {
    return { ok: false, error: error.message };
  }
  if (!customModelName) return { ok: false, error: '請填寫自訂端點的模型名稱' };
  const granted = await requestCustomEndpointPermission(endpoint.originPattern);
  if (!granted) return { ok: false, error: formatCustomEndpointTestResult({ kind: 'permission' }).message };
  return { ok: true, settings: { customApiBase: endpoint.base, customModelName } };
}

async function requestCustomEndpointPermission(originPattern) {
  try {
    return await chrome.permissions.request({ origins: [originPattern] });
  } catch {
    return false;
  }
}

function classifyCustomEndpointResponse({ status = 0, ok = false, body = null, modelName = '' } = {}) {
  if (status === 401 || status === 403) return formatCustomEndpointTestResult({ kind: 'auth' });
  if (!ok && status >= 500) return formatCustomEndpointTestResult({ kind: 'server', status });
  if (!ok) return formatCustomEndpointTestResult({ kind: 'incompatible', status });
  const models = Array.isArray(body?.data) ? body.data : null;
  if (!models) return formatCustomEndpointTestResult({ kind: 'incompatible' });
  const found = !modelName || models.some(item => item?.id === modelName);
  return formatCustomEndpointTestResult({ kind: found ? 'ok' : 'model-missing', modelName });
}

function formatCustomEndpointTestResult({ kind, status = 0, modelName = '' }) {
  const messages = {
    network: '連線失敗（網路）：無法連到自訂端點，請檢查網址是否正確、網路是否正常',
    permission: '連線失敗（權限不足）：沒有取得連到這個網域的權限，請在瀏覽器詢問時選擇「允許」',
    auth: '連線失敗（認證失敗）：自訂端點拒絕這把 API Key，請檢查金鑰或帳號權限',
    server: `連線失敗：自訂端點暫時無法回應（HTTP ${status}），請稍後再試`,
    incompatible: status
      ? `連線失敗（回應格式不相容）：端點回應 HTTP ${status}，請確認網址是 OpenAI 相容 API 的根路徑（通常以 /v1 結尾）`
      : '連線失敗（回應格式不相容）：/models 沒有回傳模型清單，請確認這是 OpenAI 相容的 API',
    'model-missing': `已連上自訂端點，但模型清單裡找不到「${modelName}」，請確認模型名稱`,
    ok: `✓ 連線成功！模型：${modelName || '（未填模型名稱）'}`
  };
  const level = kind === 'ok' ? 'ok' : kind === 'model-missing' ? 'info' : 'err';
  return { kind, level, message: messages[kind] };
}

async function testCustomEndpoint() {
  const revision = ++testRevision;
  const report = (type, text) => showTestStatus(revision, type, text);
  const apiKey = $('customApiKey')?.value.trim() || '';
  const modelName = $('customModelName')?.value.trim() || '';
  let endpoint;
  try {
    endpoint = ModelRegistry.normalizeCustomEndpoint($('customApiBase')?.value);
  } catch (error) {
    report('err', error.message);
    return;
  }
  if (!apiKey) { report('err', '請先輸入自訂端點 API Key'); return; }
  const granted = await requestCustomEndpointPermission(endpoint.originPattern);
  if (revision !== testRevision) return;
  const show = result => report(result.level, result.message);
  if (!granted) { show(formatCustomEndpointTestResult({ kind: 'permission' })); return; }

  report('info', '測試中...');
  const button = $('btnTestCustom');
  if (button) button.disabled = true;
  try {
    let res;
    try {
      res = await fetchWithTimeout(`${endpoint.base}/models`, { headers: { Authorization: `Bearer ${apiKey}` } });
    } catch {
      show(formatCustomEndpointTestResult({ kind: 'network' }));
      return;
    }
    const body = res.ok ? await res.json().catch(() => null) : null;
    show(classifyCustomEndpointResponse({ status: res.status, ok: res.ok, body, modelName }));
  } finally {
    if (button && revision === testRevision) button.disabled = false;
  }
}

// 不把上游錯誤原文直接回顯到 UI（比照 background.js 的 T3 原則）
function formatConnectionTestError(status, providerLabel) {
  const provider = String(providerLabel || '').trim() || 'AI 服務';
  if (status === 401 || status === 403) return `連線失敗：${provider}驗證失敗，請檢查 API Key 或模型存取權限`;
  if (status === 429) return `連線失敗：${provider}請求過於頻繁或額度已達上限，請稍後再試`;
  if (status >= 500) return `連線失敗：${provider}目前忙碌或暫時不可用（HTTP ${status}）`;
  return `連線失敗：${provider}回應錯誤（HTTP ${status}）`;
}

function buildOpenAICompatTestBody(modelId) {
  return JSON.stringify({ model: modelId, messages: [{ role: 'user', content: '回覆 OK 即可' }], max_tokens: 10 });
}

// ── 啟動與事件綁定 ────────────────────────────────────
renderModelSelect();
renderPageTranslationModelSelect();
renderDictionaryModelSelect();
renderLanguageSelects();
ctx.navigation.initSettingsTabs();
ctx.navigation.initSettingsSearch();
initFeatureModelHints();
ctx.navigation.initSettingsDirtyTracking();

chrome.storage.onChanged?.addListener(syncExternalFields);
function onFormEdit(event) {
  if (!event.target.closest?.('.settings-panel') && !formFields.includes(event.target.id)) return;
  editRevision++;
  invalidateTest();
}
document.addEventListener('input', onFormEdit);
document.addEventListener('change', onFormEdit);
loadSettings().catch(() => showStatus('err', '設定讀取失敗，請重新整理後再試。'));
ctx.diagnostics.initDiagnosticsPanel();
ctx.vocabulary.initVocabularyBackup();
ctx.actions.initActionEditor();
ctx.glossary.initGlossaryEditor();
ctx.compare.initModelCompare();
ctx.navigation.initFeatureBadges();
ctx.navigation.initSettingsOverview();
ctx.navigation.initOverviewShortcuts();

bindToggleVis('toggleVis',    'apiKey',           'eye-show',      'eye-hide');
bindToggleVis('toggleGroqVis','groqApiKey',        'groq-eye-show', 'groq-eye-hide');
bindToggleVis('toggleOrVis',  'openrouterApiKey',  'or-eye-show',   'or-eye-hide');
bindToggleVis('toggleTtsVis', 'ttsApiKey',         'tts-eye-show',  'tts-eye-hide');
if ($('toggleCustomVis')) bindToggleVis('toggleCustomVis', 'customApiKey', 'custom-eye-show', 'custom-eye-hide');
$('btnTestCustom')?.addEventListener('click', () => testCustomEndpoint());
ctx.backup.bindBackupControls();
ctx.cloud.bindCloudSyncControls();
ctx.cloud.loadCloudWebAuthClientId();
ctx.cloud.renderCloudSyncStatus();

// ── 儲存設定 ─────────────────────────────────────────
$('btnSave').addEventListener('click', async () => {
  if (!settingsReady) { showStatus('err', '設定尚未讀取完成，請重新整理後再試。'); return; }
  const revision = editRevision;
  invalidateTest();
  showStatus('info', '儲存中…');
  $('btnSave').disabled = true;
  try {
    await saveSettings(revision);
  } catch {
    showStatus('err', '無法完成儲存，草稿仍在。請檢查欄位內容或重新嘗試。');
  } finally {
    $('btnSave').disabled = false;
  }
});

async function saveSettings(revision) {
  const draft = {};
  for (const id of formFields) {
    if ($(id) && $(id).value !== baseline[id]) draft[id] = normalizedField(id, $(id).value);
  }
  const model = normalizedField('model', $('model').value);
  // 需要端點權限時必須在使用者點擊後立刻呼叫，避免無關欄位引發授權。
  if ('customApiBase' in draft || 'customModelName' in draft || 'customApiKey' in draft ||
      ('model' in draft && ModelRegistry.getProvider(model) === 'custom')) {
    const custom = await prepareCustomEndpointSettings({
      apiBase: $('customApiBase')?.value, modelName: $('customModelName')?.value,
      required: ModelRegistry.getProvider(model) === 'custom'
    });
    if (!custom.ok) { showStatus('err', custom.error); return; }
    if ('customApiBase' in draft) draft.customApiBase = custom.settings.customApiBase;
  }

  const glossaryState = ctx.glossary.getGlossaryState();
  const glossaryDraft = glossaryState.loaded ? ctx.glossary.readGlossaryEditor() : null;
  if (glossaryDraft?.errors.length) {
    ctx.navigation.activateSettingsPanel('glossary');
    showStatus('err', `術語表：${glossaryDraft.errors[0]}`);
    return;
  }

  // 讀回與寫入在同一把鎖內，讓同一台電腦的設定分頁能偵測彼此的變更。
  const write = async () => {
    const latest = await readSettings();
    const sync = {}, local = {};
    for (const [id, value] of Object.entries(draft)) {
      const stored = normalizedField(id, latest[id]);
      if (stored !== baseline[id] && stored !== value) {
        showStatus('err', '其他分頁已修改相同欄位。這次未儲存，請保留草稿後重新整理。');
        return false;
      }
      if (value !== stored) (secretFields.includes(id) ? local : sync)[id] = value;
    }
    const info = ModelRegistry.PROVIDERS[ModelRegistry.getProvider(model)];
    const key = info.apiKeyName;
    if (key in local && !local[key] && latest[key]) {
      if (!ctx.backup.confirmRemoveProviderKey(info.label)) {
        showStatus('err', `使用 ${info.label} 模型請輸入 ${info.label} API Key`);
        return false;
      }
      removedProviderLabel = info.label;
    }
    const keyValue = draft[key] ?? latest[key];
    if ((key in draft || 'model' in draft) && keyValue && !keyValue.startsWith(info.keyPrefix)) {
      showStatus('err', `${info.label} API Key 格式不正確，應以 ${info.keyPrefix} 開頭`);
      return false;
    }
    // 一般設定和本機金鑰分開寫。各自成功就更新基準，讓部分失敗後仍能改回原值。
    function rememberSaved(fields) {
      for (const id of fields) {
        if (!(id in draft)) continue;
        const value = draft[id];
        if (revision === editRevision || normalizedField(id, $(id).value) === value) applyField(id, value);
        else {
          baseline[id] = value;
          if ($(id).hasAttribute('data-feature-model')) $(id).dataset.savedModel = value;
        }
      }
    }
    const hasSync = Object.keys(sync).length > 0;
    try {
      if (hasSync) await chrome.storage.sync.set(sync);
    } catch {
      showStatus('err', '同步設定未儲存，草稿仍在。請檢查欄位長度與儲存空間後重試。');
      return false;
    }
    rememberSaved(SYNC_SETTING_KEYS);
    renderFeatureModelsSummary();
    try {
      if (Object.keys(local).length) await Storage.setSecrets(local);
    } catch {
      showStatus('err', (hasSync ? '一般設定已儲存。' : '') + '本機金鑰寫入未完成，請保留草稿並重試。');
      return false;
    }
    rememberSaved(secretFields);
    return true;
  };
  let removedProviderLabel = '';
  if (!(await (navigator.locks ? navigator.locks.request('ffb-settings', write) : write()))) return;
  if (revision !== editRevision) { showStatus('info', '儲存期間有新的變更，請再儲存一次。'); return; }
  try {
    await ctx.actions.saveFeatureActionModels();
  } catch (error) {
    renderFeatureModelsSummary();
    showStatus('err', `各動作的模型沒有存成功：${error.message}`);
    return;
  }
  renderFeatureModelsSummary();
  let glossaryConflict = false;
  if (glossaryDraft && ctx.glossary.isGlossaryDraftChanged(glossaryDraft.glossary)) {
    try {
      const stored = await ctx.glossary.loadStoredGlossary();
      if (JSON.stringify(stored) !== ctx.glossary.getGlossaryState().baseline) glossaryConflict = true;
      else await ctx.glossary.writeGlossary(glossaryDraft.glossary);
    } catch (error) {
      showStatus('err', `術語表沒有存成功：${error.message}`);
      return;
    }
  }
  if (revision !== editRevision) { showStatus('info', '儲存期間有新的變更，請再儲存一次。'); return; }
  const savedText = removedProviderLabel ? `✓ 設定已儲存（${removedProviderLabel} API Key 已移除）` : '✓ 設定已儲存';
  ctx.navigation.clearSettingsDirty(glossaryConflict || glossaryState.loadFailed ? ['model', 'language', 'obsidian'] : undefined);
  if (glossaryConflict) {
    showStatus('err', `${savedText}；但術語表已在其他分頁修改，這頁的術語表沒有存。請先複製需要的內容，重新整理頁面後再改`);
  } else if (glossaryState.loadFailed) {
    showStatus('err', `${savedText}；但術語表讀取失敗，術語表沒有儲存，請重新整理頁面再試`);
  } else {
    showStatus('ok', savedText);
  }
}

// ── 測試連線 ─────────────────────────────────────────
$('btnTest').addEventListener('click', async () => {
  const model = $('model').value || ModelRegistry.DEFAULT_MODEL;
  if (ModelRegistry.getProvider(model) === 'custom') return testCustomEndpoint();
  const revision = ++testRevision;
  const report = (type, text) => showTestStatus(revision, type, text);
  const isGroq = model.startsWith('groq:');
  const isOpenRouter = model.startsWith('openrouter:');
  const P = ModelRegistry.PROVIDERS;

  let apiKey, displayName, providerLabel, fetchUrl, fetchBody, fetchHeaders;

  if (isGroq) {
    apiKey = $('groqApiKey').value.trim();
    providerLabel = P.groq.label;
    displayName = `${ModelRegistry.getModel(model).name} (${P.groq.label})`;
    fetchUrl = `${P.groq.apiBase}/chat/completions`;
    fetchHeaders = { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` };
    fetchBody = buildOpenAICompatTestBody(ModelRegistry.toApiModelId(model));
  } else if (isOpenRouter) {
    apiKey = $('openrouterApiKey').value.trim();
    providerLabel = P.openrouter.label;
    displayName = ModelRegistry.toApiModelId(model);
    fetchUrl = `${P.openrouter.apiBase}/chat/completions`;
    fetchHeaders = { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}`, ...P.openrouter.extraHeaders };
    fetchBody = buildOpenAICompatTestBody(ModelRegistry.toApiModelId(model));
  } else {
    apiKey = $('apiKey').value.trim();
    providerLabel = P.gemini.label;
    displayName = model;
    fetchUrl = `${P.gemini.apiBase}/${model}:generateContent`;
    fetchHeaders = { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey };
    fetchBody = JSON.stringify({ contents: [{ parts: [{ text: '回覆 OK 即可' }] }], generationConfig: { maxOutputTokens: 10 } });
  }

  if (!apiKey) {
    report('err', `請先輸入 ${providerLabel} API Key`);
    return;
  }

  report('info', '測試中...');
  $('btnTest').disabled = true;

  try {
    let res = await fetchWithTimeout(fetchUrl, { method: 'POST', headers: fetchHeaders, body: fetchBody });
    let fallbackUsed = false;
    if ((isGroq || isOpenRouter) && !res.ok) {
      const err = await res.clone().json().catch(() => ({}));
      const fallbackModelId = ModelRegistry.getFallbackModelId(model);
      if (revision === testRevision && ModelRegistry.shouldFallbackModel(model, res.status, err.error?.message)) {
        fallbackUsed = true;
        displayName = fallbackModelId;
        fetchBody = buildOpenAICompatTestBody(fallbackModelId);
        res = await fetchWithTimeout(fetchUrl, { method: 'POST', headers: fetchHeaders, body: fetchBody });
      }
    }
    if (res.ok) {
      report('ok', `✓ 連線成功！模型：${displayName}${fallbackUsed ? '（備援）' : ''}`);
    } else {
      report('err', formatConnectionTestError(res.status, providerLabel));
    }
  } catch (e) {
    report('err', e?.name === 'AbortError' ? '連線失敗：請求逾時，請稍後重試' : '網路錯誤：無法連線到 AI 服務');
  } finally {
    if (revision === testRevision) $('btnTest').disabled = false;
  }
});

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    showStatus,
    bindToggleVis,
    renderModelSelect,
    renderPageTranslationModelSelect,
    renderDictionaryModelSelect,
    renderFeatureActionModelRows: ctx.actions.renderFeatureActionModelRows,
    updateFeatureModelHints,
    renderOverviewShortcuts: ctx.navigation.renderOverviewShortcuts,
    getFeatureModelGap,
    renderLanguageSelects,
    initSettingsTabs: ctx.navigation.initSettingsTabs,
    activateSettingsPanel: ctx.navigation.activateSettingsPanel,
    settingsPanelTitle: ctx.navigation.settingsPanelTitle,
    showSettingsOverview: ctx.navigation.showSettingsOverview,
    routeSettingsFromHash: ctx.navigation.routeSettingsFromHash,
    buildSettingsOverview: ctx.navigation.buildSettingsOverview,
    renderSettingsOverview: ctx.navigation.renderSettingsOverview,
    markSettingsDirty: ctx.navigation.markSettingsDirty,
    clearSettingsDirty: ctx.navigation.clearSettingsDirty,
    readGlossaryEditor: ctx.glossary.readGlossaryEditor,
    renderCompareModels: ctx.compare.renderCompareModels,
    runModelCompare: ctx.compare.runModelCompare,
    loadGlossaryEditor: ctx.glossary.loadGlossaryEditor,
    importGlossaryCsvFile: ctx.glossary.importGlossaryCsvFile,
    exportGlossaryCsv: ctx.glossary.exportGlossaryCsv,
    searchSettings: ctx.navigation.searchSettings,
    jumpToSettingsSearchResult: ctx.navigation.jumpToSettingsSearchResult,
    markFeatureSeen: ctx.navigation.markFeatureSeen,
    initFeatureBadges: ctx.navigation.initFeatureBadges,
    loadSettings,
    buildSettingsBackupPayload: ctx.backup.buildSettingsBackupPayload,
    encryptBackupSecrets: ctx.backup.encryptBackupSecrets,
    decryptBackupSecrets: ctx.backup.decryptBackupSecrets,
    pickBackupSettings: ctx.backup.pickBackupSettings,
    pickBackupSecrets: ctx.backup.pickBackupSecrets,
    buildSettingsBackupFilename: ctx.backup.buildSettingsBackupFilename,
    parseSettingsBackup: ctx.backup.parseSettingsBackup,
    normalizeImportedSettings: ctx.backup.normalizeImportedSettings,
    importSettingsBackupFile: ctx.backup.importSettingsBackupFile,
    resolveImportedBackupSecrets: ctx.backup.resolveImportedBackupSecrets,
    formatImportSettingsStatus: ctx.backup.formatImportSettingsStatus,
    confirmSecretsExport: ctx.backup.confirmSecretsExport,
    confirmRemoveProviderKey: ctx.backup.confirmRemoveProviderKey,
    prepareCustomEndpointSettings,
    classifyCustomEndpointResponse,
    formatCustomEndpointTestResult,
    testCustomEndpoint,
    confirmCloudUploadOverwrite: ctx.backup.confirmCloudUploadOverwrite,
    confirmCloudDownloadOverwrite: ctx.backup.confirmCloudDownloadOverwrite,
    bindCloudSyncControls: ctx.cloud.bindCloudSyncControls,
    loadCloudWebAuthClientId: ctx.cloud.loadCloudWebAuthClientId,
    buildCloudSettingsPayload: ctx.cloud.buildCloudSettingsPayload,
    renderCloudSyncStatus: ctx.cloud.renderCloudSyncStatus,
    formatCloudSyncTime: ctx.cloud.formatCloudSyncTime,
    renderDiagnostics: ctx.diagnostics.renderDiagnostics,
    renderDiagnosticsSelfCheck: ctx.diagnostics.renderDiagnosticsSelfCheck,
    formatDiagnosticsSummary: ctx.diagnostics.formatDiagnosticsSummary,
    buildDiagnosticsChecklist: ctx.diagnostics.buildDiagnosticsChecklist,
    getVocabularyItemsMap: ctx.vocabulary.getVocabularyItemsMap,
    importVocabularyBackup: ctx.vocabulary.importVocabularyBackup,
    formatVocabularyBackupReminder: ctx.vocabulary.formatVocabularyBackupReminder,
    formatSnapshotLabel: ctx.vocabulary.formatSnapshotLabel,
    renderVocabularySnapshots: ctx.vocabulary.renderVocabularySnapshots,
    restoreVocabularySnapshot: ctx.vocabulary.restoreVocabularySnapshot,
    initActionEditor: ctx.actions.initActionEditor,
    loadActionEditorList: ctx.actions.loadActionEditorList,
    moveAction: ctx.actions.moveAction,
    setActionEnabled: ctx.actions.setActionEnabled,
    openActionEditor: ctx.actions.openActionEditor,
    saveActionFromEditor: ctx.actions.saveActionFromEditor,
    deleteActionFromEditor: ctx.actions.deleteActionFromEditor,
    createBlankCustomAction: ctx.actions.createBlankCustomAction,
    createActionFromBuiltin: ctx.actions.createActionFromBuiltin,
    duplicateCustomAction: ctx.actions.duplicateCustomAction,
    insertActionVariable: ctx.actions.insertActionVariable,
    buildActionAiGuideText: ctx.actions.buildActionAiGuideText,
    copyActionAiGuide: ctx.actions.copyActionAiGuide,
    setActionPreviewWidth: ctx.actions.setActionPreviewWidth
  };
}
