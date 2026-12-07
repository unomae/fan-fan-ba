'use strict';

// 內建翻譯／解釋／優化的工具列按鈕（提示文字與圖示維持改版前）；
// 長難句分析不在這裡，名稱與圖示取動作清單的 name／icon
const TOOLBAR_BUILTIN_BUTTONS = {
  translate: {
    label: '翻譯',
    shapes: [
      ['path', { d: 'm5 8 6 6' }], ['path', { d: 'm4 14 6-6 2-3' }], ['path', { d: 'M2 5h12' }], ['path', { d: 'M7 2h1' }],
      ['path', { d: 'm22 22-5-10-5 10' }], ['path', { d: 'M14 18h6' }]
    ]
  },
  explain: {
    label: '解釋這個',
    shapes: [['circle', { cx: 12, cy: 12, r: 10 }], ['path', { d: 'M12 16v-4' }], ['path', { d: 'M12 8h.01' }]]
  },
  optimize: {
    label: '優化精進',
    shapes: [
      ['path', { d: 'm12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z' }]
    ]
  }
};
// 工具列上限只認 custom-actions.js 的 MAX_PINNED_ACTIONS（manifest 裡 custom-actions.js 先於本檔載入），
// 設定頁的「工具列 N／4」與擋第 5 個也讀同一個常數；補 ?? 4 防載入順序異常時失去上限保護
const TOOLBAR_MAX_PINNED = globalThis.FanFanBaCustomActions?.MAX_PINNED_ACTIONS ?? 4;
// 選單裡前 9 個動作有數字鍵帽，選單開著時按 1–9 直接執行
const ACTION_MENU_KEY_COUNT = 9;
const ACTION_MENU_EDIT_SHAPES = [
  ['path', { d: 'M12 20h9' }],
  ['path', { d: 'M16.376 3.622a1 1 0 0 1 3.002 3.002L7.368 18.635a2 2 0 0 1-.855.506l-2.872.838a.5.5 0 0 1-.62-.62l.838-2.872a2 2 0 0 1 .506-.854z' }]
];
const TOOLBAR_MORE_SHAPES = [['circle', { cx: 5, cy: 12, r: 1 }], ['circle', { cx: 12, cy: 12, r: 1 }], ['circle', { cx: 19, cy: 12, r: 1 }]];

let toolbarActionList = null; // 動作清單（main.js 讀 storage 後設定）；還沒讀到時用內建三個

function toolbarIcon(shapes, size = 16) {
  return ffbSvgIcon({
    width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
    'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round'
  }, shapes);
}

function getAllToolbarActions() {
  if (Array.isArray(toolbarActionList)) return toolbarActionList;
  // 還沒讀到清單：用內建動作的預設值（長難句分析等預設不釘選的只出現在「⋯」選單）
  const defaults = globalThis.FanFanBaCustomActions?.normalizeActionList([]);
  if (Array.isArray(defaults)) return defaults;
  return Object.keys(TOOLBAR_BUILTIN_BUTTONS).map((id, order) => ({ id, builtin: true, enabled: true, pinned: true, order }));
}

function getEnabledToolbarActions() {
  return getAllToolbarActions().filter(action => action.enabled);
}

// 工具列只放釘選且啟用的動作，最多 4 個
function getPinnedToolbarActions() {
  return getEnabledToolbarActions().filter(action => action.pinned).slice(0, TOOLBAR_MAX_PINNED);
}

function getToolbarActionLabel(action) {
  return action.builtin ? (TOOLBAR_BUILTIN_BUTTONS[action.id]?.label || action.name || action.id) : action.name;
}

function buildToolbarActionIcon(action, size = 16) {
  if (action.builtin && TOOLBAR_BUILTIN_BUTTONS[action.id]) return toolbarIcon(TOOLBAR_BUILTIN_BUTTONS[action.id].shapes, size);
  return typeof buildCustomActionIcon === 'function' ? buildCustomActionIcon(action.icon, size) : toolbarIcon(TOOLBAR_MORE_SHAPES, size);
}

// 內建動作走 triggerAction；自訂動作走 runCustomAction（兩者都在 main.js，click 時已載入）
function runToolbarAction(action) {
  closeActionMenu();
  if (action.builtin) triggerAction(action.id);
  else runCustomAction(action);
}

function buildToolbarButton(action) {
  const label = getToolbarActionLabel(action);
  const btn = ffbEl('button', {
    class: 'g-btn',
    dataset: { action: action.builtin ? action.id : 'custom', actionId: action.builtin ? null : action.id, tooltip: label },
    'aria-label': label
  }, buildToolbarActionIcon(action));
  btn.addEventListener('click', e => {
    e.stopPropagation();
    runToolbarAction(action);
  });
  return btn;
}

function createToolbar() {
  const el = ffbEl('div', { id: 'gemini-ai-toolbar' });
  const more = ffbEl('button', {
    class: 'g-btn g-more', type: 'button', dataset: { tooltip: '更多動作' },
    'aria-label': '更多動作', 'aria-haspopup': 'true', 'aria-expanded': 'false'
  }, toolbarIcon(TOOLBAR_MORE_SHAPES));
  more.addEventListener('click', e => {
    e.stopPropagation();
    if (el.querySelector('.g-action-menu')) closeActionMenu({ restoreFocus: true });
    else openActionMenu();
  });
  el.append(ffbEl('span', { class: 'g-sep g-more-sep' }), more);
  renderToolbarButtons(el);
  document.body.appendChild(el);
  return el;
}

// 只換掉動作按鈕，「⋯」與開著的選單保留
function renderToolbarButtons(el = toolbar) {
  if (!el) return;
  el.querySelectorAll(':scope > .g-btn:not(.g-more), :scope > .g-sep:not(.g-more-sep)').forEach(node => node.remove());
  const buttons = getPinnedToolbarActions().flatMap((action, index) => [
    index > 0 && ffbEl('span', { class: 'g-sep' }),
    buildToolbarButton(action)
  ]).filter(Boolean);
  el.querySelector('.g-more-sep').before(...buttons);
  el.querySelector('.g-more-sep').hidden = buttons.length === 0;
}

// main.js 讀到（或 storage 變更後）的新清單
function setToolbarActionList(list) {
  toolbarActionList = Array.isArray(list) ? list : null;
  renderToolbarButtons();
  renderActionMenu();
}

// ── 「⋯」選單：全部已啟用動作，可執行；排序與釘選在設定頁「自訂動作」 ────

function openActionMenu() {
  if (!toolbar) return;
  closeActionMenu();
  const edit = ffbEl('button', { type: 'button', class: 'g-am-edit', dataset: { role: 'edit' } }, [
    toolbarIcon(ACTION_MENU_EDIT_SHAPES, 15),
    ffbEl('span', { class: 'g-am-name' }, '編輯動作…')
  ]);
  edit.addEventListener('click', e => {
    e.stopPropagation();
    openActionEditor();
  });
  const menu = ffbEl('div', { class: 'g-action-menu', role: 'dialog', 'aria-label': '更多動作' }, [
    ffbEl('ul', { class: 'g-am-list' }),
    ffbEl('div', { class: 'g-am-footer' }, edit)
  ]);
  menu.addEventListener('keydown', onActionMenuKeydown);
  menu.addEventListener('keyup', onActionMenuKeyup);
  menu.addEventListener('click', e => e.stopPropagation());
  toolbar.appendChild(menu);
  toolbar.querySelector('.g-more')?.setAttribute('aria-expanded', 'true');
  renderActionMenu();
  positionActionMenu(menu);
  (menu.querySelector('.g-am-run') || menu.querySelector('.g-am-edit'))?.focus();
}

function closeActionMenu({ restoreFocus = false } = {}) {
  const menu = toolbar?.querySelector('.g-action-menu');
  if (!menu) return;
  menu.remove();
  toolbar.querySelector('.g-more')?.setAttribute('aria-expanded', 'false');
  if (restoreFocus) toolbar.querySelector('.g-more')?.focus();
}

// 「編輯動作…」：開設定頁的「自訂動作」分類（background 只接受白名單內的分類）
async function openActionEditor() {
  const editName = toolbar?.querySelector('.g-action-menu .g-am-edit .g-am-name');
  try {
    const response = await chrome.runtime.sendMessage({ type: 'OPEN_OPTIONS', section: 'actions' });
    if (response?.error) throw new Error(response.error);
    closeActionMenu();
  } catch (error) {
    // 擴充功能重新載入或背景異常時提供可見回饋，不靜默關閉
    console.warn('[翻翻吧] 無法開啟自訂動作設定頁', error);
    if (editName) editName.textContent = '無法開啟設定頁，請重新整理頁面';
  }
}

// 預設在工具列下方靠右；下方放不下改往上，左右超出就貼齊視窗邊
function positionActionMenu(menu) {
  const margin = 8;
  menu.classList.remove('g-am-up');
  menu.style.left = '';
  menu.style.right = '';
  const rect = menu.getBoundingClientRect();
  const toolbarRect = toolbar.getBoundingClientRect();
  if (rect.bottom > window.innerHeight - margin && toolbarRect.top - rect.height - margin >= margin) {
    menu.classList.add('g-am-up');
  }
  if (rect.left < margin) {
    menu.style.right = 'auto';
    menu.style.left = `${margin - toolbarRect.left}px`;
  } else if (rect.right > window.innerWidth - margin) {
    menu.style.right = `${toolbarRect.right - (window.innerWidth - margin)}px`;
  }
}

// 每列：圖示、名稱、右邊鍵帽（前 9 個）
function renderActionMenu() {
  const menu = toolbar?.querySelector('.g-action-menu');
  if (!menu) return;
  // 清單在選單開著時被 storage 變更重畫：記下焦點在哪個動作，重畫後還原
  const focused = menu.contains(document.activeElement) ? document.activeElement : null;
  const focusId = focused?.closest('.g-am-row')?.dataset.id;

  const list = menu.querySelector('.g-am-list');
  ffbClear(list).append(...getEnabledToolbarActions().map((action, index) => {
    const label = getToolbarActionLabel(action);
    const keyName = index < ACTION_MENU_KEY_COUNT ? String(index + 1) : '';
    const run = ffbEl('button', {
      type: 'button', class: 'g-am-run', dataset: { role: 'run' },
      'aria-keyshortcuts': keyName || null
    }, [
      buildToolbarActionIcon(action, 15),
      ffbEl('span', { class: 'g-am-name' }, label),
      keyName && ffbEl('kbd', { class: 'g-am-key', 'aria-hidden': 'true' }, keyName)
    ].filter(Boolean));
    run.addEventListener('click', e => {
      e.stopPropagation();
      runToolbarAction(action);
    });
    return ffbEl('li', { class: 'g-am-row', dataset: { id: action.id } }, run);
  }));

  if (focusId) {
    const row = [...list.querySelectorAll('.g-am-row')].find(item => item.dataset.id === focusId);
    (row?.querySelector('.g-am-run') || list.querySelector('.g-am-run') || menu.querySelector('.g-am-edit'))?.focus();
  }
}

// 數字鍵 1–9：執行選單裡第 N 個動作並關閉選單。焦點在選單裡才會收到（監聽掛在選單上），
// 按鍵不往網頁傳；帶 Ctrl／Alt／⌘ 的組合鍵（瀏覽器切分頁等）不攔。
function getActionMenuDigit(e) {
  if (e.altKey || e.ctrlKey || e.metaKey) return 0;
  return /^[1-9]$/.test(e.key) ? Number(e.key) : 0;
}

// 方向鍵在動作與「編輯動作…」之間上下移動焦點，到底從頭；Esc 關閉並把焦點還給「⋯」
function onActionMenuKeydown(e) {
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    closeActionMenu({ restoreFocus: true });
    return;
  }
  const digit = getActionMenuDigit(e);
  if (digit) {
    e.preventDefault();
    e.stopPropagation();
    const action = getEnabledToolbarActions()[digit - 1];
    if (!action) return;
    // 選單關掉後焦點離開選單，放開按鍵的 keyup 會落到網頁上；擋掉這一次
    swallowNextKeyup(e.key);
    runToolbarAction(action);
    return;
  }
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  const items = [...toolbar.querySelectorAll('.g-action-menu .g-am-run, .g-action-menu .g-am-edit')];
  const index = items.indexOf(e.target);
  const next = items[(index + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length];
  if (!next) return;
  e.preventDefault();
  next.focus();
}

// 數字鍵放開時也不往網頁傳（例如按了超出動作數的數字，選單還開著）
function onActionMenuKeyup(e) {
  if (getActionMenuDigit(e)) e.stopPropagation();
}

function swallowNextKeyup(key) {
  const handler = event => {
    if (event.key !== key) return;
    event.stopPropagation();
    window.removeEventListener('keyup', handler, true);
  };
  window.addEventListener('keyup', handler, true);
  // 沒等到 keyup（例如切到別的視窗才放開）就不再攔，避免之後吃掉網頁的按鍵
  setTimeout(() => window.removeEventListener('keyup', handler, true), 1000);
}

function showToolbar() {
  if (!toolbar || !document.body.contains(toolbar)) toolbar = createToolbar();
  toolbar.querySelectorAll('.g-btn').forEach(b => b.classList.remove('g-active'));
  positionToolbar();
  toolbar.classList.add('g-show');

  toolbar.style.transformOrigin = '';
  toolbar.animate([
    { opacity: 0, transform: 'translateY(5px)' },
    { opacity: 1, transform: 'translateY(0)' }
  ], { duration: 150, easing: 'ease-out', fill: 'none' });
}

function hideToolbar() {
  closeActionMenu();
  toolbar?.classList.remove('g-show');
}

function positionToolbar() {
  if (!savedSel) return;
  try {
    const rect   = getToolbarAnchorRect(savedSel);
    if (!rect) return;
    const margin = 8;
    const th     = toolbar.offsetHeight || 42;
    const tw     = toolbar.offsetWidth  || 120;

    let top  = rect.top - th - margin;
    let left = rect.right + margin;

    if (rect.top < th + margin) top = rect.bottom + margin;
    if (top + th > window.innerHeight - margin) top = Math.max(margin, rect.top - th - margin);
    if (left + tw > window.innerWidth - margin) left = rect.right - tw;

    left = Math.max(margin, Math.min(left, window.innerWidth - tw - margin));

    toolbar.style.top  = `${top}px`;
    toolbar.style.left = `${left}px`;
  } catch { /* 靜默忽略（跨 iframe 等情境）*/ }
}

function getToolbarAnchorRect(selectionState) {
  if (!selectionState) return null;
  const rangeRect = getRangeViewportRect(selectionState.range);
  if (rangeRect) return rangeRect;
  if (selectionState.rect && isUsableToolbarRect(selectionState.rect)) return normalizeToolbarRect(selectionState.rect);
  if (selectionState.point) {
    return {
      left: selectionState.point.clientX,
      right: selectionState.point.clientX,
      top: selectionState.point.clientY,
      bottom: selectionState.point.clientY,
      width: 0,
      height: 0
    };
  }
  return null;
}

function getRangeViewportRect(range) {
  if (!range) return null;
  const rects = Array.from(range.getClientRects?.() || [])
    .map(normalizeToolbarRect)
    .filter(isUsableToolbarRect)
    .filter(rect => rect.bottom >= 0 && rect.top <= window.innerHeight && rect.right >= 0 && rect.left <= window.innerWidth);

  if (rects.length) return mergeToolbarRects(rects);

  const rect = normalizeToolbarRect(range.getBoundingClientRect?.());
  return isUsableToolbarRect(rect) ? rect : null;
}

function normalizeToolbarRect(rect) {
  if (!rect) return null;
  const left = Number(rect.left);
  const right = Number(rect.right);
  const top = Number(rect.top);
  const bottom = Number(rect.bottom);
  const width = Number.isFinite(Number(rect.width)) ? Number(rect.width) : right - left;
  const height = Number.isFinite(Number(rect.height)) ? Number(rect.height) : bottom - top;
  return { left, right, top, bottom, width, height };
}

function isUsableToolbarRect(rect) {
  return Boolean(rect)
    && [rect.left, rect.right, rect.top, rect.bottom].every(Number.isFinite)
    && rect.width >= 0
    && rect.height >= 0
    && (rect.width > 0 || rect.height > 0);
}

function mergeToolbarRects(rects) {
  const left = Math.min(...rects.map(rect => rect.left));
  const right = Math.max(...rects.map(rect => rect.right));
  const top = Math.min(...rects.map(rect => rect.top));
  const bottom = Math.max(...rects.map(rect => rect.bottom));
  return {
    left,
    right,
    top,
    bottom,
    width: right - left,
    height: bottom - top
  };
}
