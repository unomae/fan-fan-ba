'use strict';

const FLOATING_POSITION_KEY = 'fanFanBaFloatingPosition';
const FLOATING_POSITION_MAX_HOSTS = 50; // 僅保留最近使用站點，避免在 local storage 無限累積造訪網域清單
// 浮球與收藏面板的線條圖示（形狀陣列；由 floatingBallIcon 建成 SVG namespace 節點）
const FFB_ICON_NOTEBOOK = [['path', { d: 'M2 6h4' }], ['path', { d: 'M2 10h4' }], ['path', { d: 'M2 14h4' }], ['path', { d: 'M2 18h4' }], ['rect', { x: 4, y: 2, width: 16, height: 20, rx: 2 }], ['path', { d: 'M9.5 8h5' }], ['path', { d: 'M9.5 12H16' }], ['path', { d: 'M9.5 16H14' }]];
const FFB_ICON_HIGHLIGHTER = [['path', { d: 'm9 11-6 6v3h9l3-3' }], ['path', { d: 'm22 12-4.6 4.6a2 2 0 0 1-2.83 0l-5.17-5.17a2 2 0 0 1 0-2.83L16 4' }]];
const FFB_ICON_LANGUAGES = [['path', { d: 'm5 8 6 6' }], ['path', { d: 'm4 14 6-6 2-3' }], ['path', { d: 'M2 5h12' }], ['path', { d: 'M7 2h1' }], ['path', { d: 'm22 22-5-10-5 10' }], ['path', { d: 'M14 18h6' }]];
const FFB_ICON_SETTINGS = [['path', { d: 'M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.52a2 2 0 0 1-1 1.72l-.15.1a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.38a2 2 0 0 0-.73-2.73l-.15-.1a2 2 0 0 1-1-1.72v-.52a2 2 0 0 1 1-1.72l.15-.1a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2Z' }], ['circle', { cx: 12, cy: 12, r: 3 }]];

function floatingBallIcon(shapes) {
  return ffbSvgIcon({ viewBox: '0 0 24 24', 'aria-hidden': 'true' }, shapes);
}

// getPauseStorageKey 已移至 content/site-policy.js（all_frames 都載入）。
// 本檔只在 top frame 載入，靠 site-policy 提供的 helper 取得 per-site 停用 key。

function initFloatingBall() {
  if (window.top !== window.self) return null;
  if (floatingBall && document.body.contains(floatingBall)) return floatingBall;
  floatingBall = createFloatingBall();
  document.body.appendChild(floatingBall);
  restoreFloatingBallPosition();
  updateFloatingBallPausedState();
  globalThis.restoreVocabularyHighlightState?.();
  return floatingBall;
}

function createFloatingBall() {
  const el = document.createElement('div');
  el.id = 'fanfanba-floating';
  const menuItem = ({ action, label, iconClass, labelClass, icon }) => ffbEl('button',
    { class: 'ffb-ball-item', type: 'button', dataset: { action, tooltip: label }, 'aria-label': label }, [
      ffbEl('span', { class: iconClass ? `ffb-ball-icon ${iconClass}` : 'ffb-ball-icon' }, floatingBallIcon(icon)),
      ffbEl('span', { class: labelClass ? `ffb-ball-label ${labelClass}` : 'ffb-ball-label' }, label)
    ]);

  el.append(
    ffbEl('button', { class: 'ffb-ball-main', type: 'button', title: '翻翻吧' },
      ffbEl('img', { src: chrome.runtime.getURL('icons/icon48.png'), alt: '' })),
    ffbEl('button', { class: 'ffb-continue-tip', type: 'button', 'aria-label': '直接翻譯新的可見段落' }, '有新的段落可翻譯'),
    ffbEl('div', { class: 'ffb-ball-menu' }, [
      ffbEl('div', { class: 'ffb-ball-menu-group ffb-ball-menu-top' }, [
        menuItem({ action: 'library', label: '收藏 / 紀錄', icon: FFB_ICON_NOTEBOOK }),
        menuItem({
          action: 'vocab-highlight', label: '開啟單字高亮', icon: FFB_ICON_HIGHLIGHTER,
          iconClass: 'ffb-vocab-highlight-icon', labelClass: 'ffb-vocab-highlight-label'
        })
      ]),
      ffbEl('div', { class: 'ffb-ball-menu-gap', 'aria-hidden': 'true' }),
      ffbEl('div', { class: 'ffb-ball-menu-group ffb-ball-menu-bottom' }, [
        menuItem({
          action: 'page-translate', label: '全文翻譯 Beta', icon: FFB_ICON_LANGUAGES,
          iconClass: 'ffb-translate-icon', labelClass: 'ffb-page-translate-label'
        }),
        menuItem({ action: 'settings', label: '設定', icon: FFB_ICON_SETTINGS, iconClass: 'ffb-settings-icon' })
      ])
    ]),
    ffbEl('button', {
      class: 'ffb-pause-x', type: 'button', dataset: { action: 'pause', tooltip: '在此網站停用' }, 'aria-label': '在此網站停用'
    }, '×')
  );

  const mainBtn = el.querySelector('.ffb-ball-main');
  const menu = el.querySelector('.ffb-ball-menu');
  mainBtn.addEventListener('pointerdown', startFloatingBallPointer);
  mainBtn.addEventListener('click', e => {
    // 選單由 hover/focus 與 pointerup 處理；click 僅阻止事件外溢到宿主頁。
    e.preventDefault();
    e.stopPropagation();
  });

  mainBtn.addEventListener('mouseenter', openFloatingBallMenu);
  mainBtn.addEventListener('mouseleave', scheduleFloatingBallMenuClose);
  mainBtn.addEventListener('focus', openFloatingBallMenu);
  el.addEventListener('mouseleave', scheduleFloatingBallMenuClose);
  el.addEventListener('focusout', scheduleFloatingBallMenuClose);
  el.addEventListener('click', e => e.stopPropagation());
  menu.addEventListener('mouseenter', () => {
    if (el.classList.contains('ffb-menu-open')) clearFloatingBallMenuTimer();
  });
  menu.addEventListener('mouseleave', scheduleFloatingBallMenuClose);
  el.querySelector('.ffb-continue-tip')?.addEventListener('click', e => {
    e.preventDefault();
    e.stopPropagation();
    if (floatingBall?.classList.contains('ffb-page-running')) return;
    el.classList.remove('ffb-menu-open');
    startPageTranslationBeta?.();
  });
  menu.addEventListener('mousedown', e => e.stopPropagation());
  el.querySelector('[data-action="library"]').addEventListener('click', e => {
    e.stopPropagation();
    el.classList.remove('ffb-menu-open');
    showFloatingLibraryPanel(undefined, e.detail === 0);
  });
  el.querySelector('[data-action="vocab-highlight"]').addEventListener('click', async e => {
    e.stopPropagation();
    el.classList.remove('ffb-menu-open');
    try {
      // 高亮 helper 在 vocabulary-highlighter.js（manifest 第一組先載入），
      // 切換完會自己回呼 updateFloatingBallVocabularyHighlightState 更新按鈕文字
      await globalThis.toggleVocabularyHighlightForSite?.();
    } catch {
      // 切換失敗就維持原狀（按鈕文字沒變＝沒開起來），不在宿主頁丟 unhandled rejection
    }
  });
  el.querySelector('[data-action="page-translate"]').addEventListener('click', e => {
    e.stopPropagation();
    el.classList.remove('ffb-menu-open');
    startPageTranslationBeta?.();
  });
  el.querySelector('[data-action="settings"]').addEventListener('click', e => {
    e.stopPropagation();
    el.classList.remove('ffb-menu-open');
    chrome.runtime.sendMessage({ type: 'OPEN_OPTIONS' }).catch(() => {});
  });
  el.querySelector('[data-action="pause"]').addEventListener('click', e => {
    e.stopPropagation();
    toggleFanFanBaPaused();
  });
  return el;
}

function startFloatingBallPointer(e) {
  if (!floatingBall) return;
  e.preventDefault();
  e.stopPropagation();
  const rect = floatingBall.getBoundingClientRect();
  const drag = {
    pointerId: e.pointerId,
    startX: e.clientX,
    startY: e.clientY,
    left: rect.left,
    top: rect.top,
    moved: false
  };

  clearFloatingBallMenuTimer();
  floatingBall.setPointerCapture?.(e.pointerId);
  floatingBall.classList.add('ffb-dragging');

  function move(ev) {
    if (ev.pointerId !== drag.pointerId) return;
    const dx = ev.clientX - drag.startX;
    const dy = ev.clientY - drag.startY;
    if (Math.max(Math.abs(dx), Math.abs(dy)) <= 6 && !drag.moved) return;
    drag.moved = true;
    ev.preventDefault();
    const nextLeft = Math.max(8, Math.min(drag.left + dx, window.innerWidth - floatingBall.offsetWidth - 8));
    const nextTop = clampFloatingBallTop(drag.top + dy);
    floatingBall.style.left = `${nextLeft}px`;
    floatingBall.style.top = `${nextTop}px`;
    floatingBall.style.right = 'auto';
  }

  function end(ev) {
    if (ev.pointerId !== drag.pointerId) return;
    floatingBall.removeEventListener('pointermove', move, true);
    floatingBall.removeEventListener('pointerup', end, true);
    floatingBall.removeEventListener('pointercancel', end, true);
    floatingBall.releasePointerCapture?.(drag.pointerId);
    floatingBall.classList.remove('ffb-dragging');
    if (drag.moved) {
      snapFloatingBallToSide();
      saveFloatingBallPosition();
    } else {
      openFloatingBallMenu();
    }
  }

  floatingBall.addEventListener('pointermove', move, true);
  floatingBall.addEventListener('pointerup', end, true);
  floatingBall.addEventListener('pointercancel', end, true);
}

function openFloatingBallMenu() {
  if (!floatingBall || floatingBall.classList.contains('ffb-dragging')) return;
  clearFloatingBallMenuTimer();
  floatingBall.classList.add('ffb-menu-open');
}

function scheduleFloatingBallMenuClose() {
  if (!floatingBall) return;
  clearFloatingBallMenuTimer();
  floatingBall._menuCloseTimer = setTimeout(() => {
    if (!floatingBall?.matches(':hover') && !floatingBall?.contains(document.activeElement)) {
      floatingBall?.classList.remove('ffb-menu-open');
    }
  }, 220);
}

function clearFloatingBallMenuTimer() {
  if (!floatingBall?._menuCloseTimer) return;
  clearTimeout(floatingBall._menuCloseTimer);
  floatingBall._menuCloseTimer = null;
}

async function restoreFloatingBallPosition() {
  if (!floatingBall) return;
  try {
    const host = location.hostname || 'local-file';
    const { [FLOATING_POSITION_KEY]: positions = {} } = await chrome.storage.local.get(FLOATING_POSITION_KEY);
    const top = positions[host]?.top;
    const side = positions[host]?.side || 'right';
    floatingBall.style.top = `${clampFloatingBallTop(top || Math.round(window.innerHeight * 0.42))}px`;
    setFloatingBallSide(side);
  } catch {
    floatingBall.style.top = '42vh';
    setFloatingBallSide('right');
  }
}

async function saveFloatingBallPosition() {
  if (!floatingBall) return;
  try {
    const host = location.hostname || 'local-file';
    const top = Math.round(floatingBall.getBoundingClientRect().top);
    const side = floatingBall.classList.contains('ffb-side-left') ? 'left' : 'right';
    const { [FLOATING_POSITION_KEY]: positions = {} } = await chrome.storage.local.get(FLOATING_POSITION_KEY);
    const nextPositions = {
      ...positions,
      [host]: { top, side, updatedAt: Date.now() }
    };
    const entries = Object.entries(nextPositions);
    const trimmed = entries.length > FLOATING_POSITION_MAX_HOSTS
      ? Object.fromEntries(
        entries
          .sort((a, b) => Number(b[1]?.updatedAt || 0) - Number(a[1]?.updatedAt || 0))
          .slice(0, FLOATING_POSITION_MAX_HOSTS)
      )
      : nextPositions;
    await chrome.storage.local.set({ [FLOATING_POSITION_KEY]: trimmed });
  } catch { /* 不影響主要功能 */ }
}

// 選單上組往上長、下組往下長；只夾 12px 的話，浮球拖到畫面上下極端時
// 選單會被裁到看不見（上組加了單字高亮鈕後更明顯）。改成預留實際量到的選單高度，
// 量不到（尚未 layout / jsdom）就退回原本的 12px 邊界。
function clampFloatingBallTop(top) {
  const height = floatingBall?.offsetHeight || 46;
  const above = Math.max(12, (floatingBall?.querySelector('.ffb-ball-menu-top')?.offsetHeight || 0) + 8);
  const below = Math.max(12, (floatingBall?.querySelector('.ffb-ball-menu-bottom')?.offsetHeight || 0) + 8);
  const max = Math.max(above, window.innerHeight - height - below);
  return Math.round(Math.max(above, Math.min(Number(top) || 0, max)));
}

function snapFloatingBallToSide() {
  if (!floatingBall) return;
  const rect = floatingBall.getBoundingClientRect();
  const side = rect.left + rect.width / 2 < window.innerWidth / 2 ? 'left' : 'right';
  setFloatingBallSide(side);
}

function setFloatingBallSide(side = 'right') {
  if (!floatingBall) return;
  const normalized = side === 'left' ? 'left' : 'right';
  floatingBall.classList.toggle('ffb-side-left', normalized === 'left');
  floatingBall.classList.toggle('ffb-side-right', normalized === 'right');
  if (normalized === 'left') {
    floatingBall.style.left = '0';
    floatingBall.style.right = 'auto';
  } else {
    floatingBall.style.left = 'auto';
    floatingBall.style.right = '0';
  }
}

async function toggleFanFanBaPaused() {
  const next = !fanFanBaPaused;
  fanFanBaPaused = next;
  await chrome.storage.local.set({ [getPauseStorageKey()]: next });
  updateFloatingBallPausedState();
  if (next) hideAll();
}

function updateFloatingBallPausedState() {
  if (!floatingBall) return;
  floatingBall.classList.toggle('ffb-paused', fanFanBaPaused);
  const label = floatingBall.querySelector('.ffb-pause-label');
  const button = floatingBall.querySelector('[data-action="pause"]');
  const text = fanFanBaPaused ? '恢復此網站' : '在此網站停用';
  if (label) label.textContent = text;
  if (button) {
    button.dataset.tooltip = text;
    button.setAttribute('aria-label', text);
  }
}

function updateFloatingBallVocabularyHighlightState(enabled = false) {
  if (!floatingBall) return;
  floatingBall.classList.toggle('ffb-vocab-highlight-on', Boolean(enabled));
  const label = floatingBall.querySelector('.ffb-vocab-highlight-label');
  const button = floatingBall.querySelector('[data-action="vocab-highlight"]');
  const text = enabled ? '關閉單字高亮' : '開啟單字高亮';
  if (label) label.textContent = text;
  if (button) {
    button.dataset.tooltip = text;
    button.setAttribute('aria-label', text);
  }
}

function hideFloatingBallMenu() {
  floatingBall?.classList.remove('ffb-menu-open');
}

function updateFloatingBallPageTranslationState({ running = false, activated = false, canContinue = false } = {}) {
  if (!floatingBall) return;
  const label = floatingBall.querySelector('.ffb-page-translate-label');
  const button = floatingBall.querySelector('[data-action="page-translate"]');
  const continueTip = floatingBall.querySelector('.ffb-continue-tip');
  floatingBall.classList.toggle('ffb-page-running', running);
  floatingBall.classList.toggle('ffb-can-continue', !running && canContinue);
  if (continueTip) {
    continueTip.disabled = running || !canContinue;
    continueTip.setAttribute('aria-label', canContinue ? '直接翻譯新的可見段落' : '目前沒有新的段落');
  }
  if (label) {
    if (running) label.textContent = '翻譯中...';
    else if (activated) label.textContent = '繼續翻譯下個段落';
    else label.textContent = '全文翻譯 Beta';
  }
  if (button) {
    const title = running
      ? '翻譯中...'
      : canContinue
        ? '有新的段落可翻譯'
        : activated
          ? '目前沒有新段落'
          : '翻譯目前可見內容';
    button.setAttribute('aria-description', title);
    button.dataset.tooltip = running
      ? '翻譯中...'
      : activated
        ? '繼續翻譯'
        : '全文翻譯 Beta';
    button.setAttribute('aria-label', button.dataset.tooltip);
  }
}

// 收藏面板（借用結果卡）頂端的三個分頁；data-library-action 也是 e2e 的選取器
const FLOATING_LIBRARY_TABS = [
  ['review', '複習'],
  ['vocabulary', '單字本'],
  ['history', '最近查詢']
];
const FLOATING_VOCABULARY_LOAD_ERROR = '單字資料暫時無法讀取（資料並未被清空）。請重新整理頁面後再試。';

// 懸浮球「收藏 / 紀錄」的進入點。requestedTab 省略時：有到期單字開「複習」，否則開「單字本」。
// 分頁列同步畫出來（卡片先顯示），單字本讀回來後再補內容；讀取中使用者先點了別的分頁就不再自動切換。
async function showFloatingLibraryPanel(requestedTab, fromKeyboard = false) {
  if (!resultCard || !document.body.contains(resultCard)) resultCard = createResultCard();
  setResultCardPanelMode(true);
  userDragged = true;
  resultCard.querySelector('.g-obs-panel')?.classList.remove('g-obs-open');
  resultCard.querySelector('.g-history-panel')?.classList.remove('g-hist-open');
  setResultCardQueryMode?.(false);
  hideAutoSaveToast(resultCard);

  const card = resultCard;
  const body = card.querySelector('.g-rc-body');
  const validTab = FLOATING_LIBRARY_TABS.some(([id]) => id === requestedTab);
  const library = {
    card,
    tab: validTab ? requestedTab : 'vocabulary',
    tabChosen: validTab,
    status: 'loading', // loading｜ready｜error
    items: [],
    pending: null
  };
  library.root = ffbEl('div', { class: 'g-floating-library' }, [
    ffbEl('div', { class: 'g-floating-tabs', role: 'tablist', 'aria-label': '收藏與紀錄' },
      FLOATING_LIBRARY_TABS.map(([id, label]) => ffbEl('button', {
        class: 'g-floating-tab', type: 'button', role: 'tab', id: `ffb-library-tab-${id}`,
        'aria-controls': 'ffb-library-tabpanel', dataset: { libraryAction: id }
      }, label))),
    ffbEl('div', { class: 'g-floating-tabpanel', role: 'tabpanel', id: 'ffb-library-tabpanel' })
  ]);
  library.panel = library.root.querySelector('.g-floating-tabpanel');
  ffbClear(body).appendChild(library.root);
  bindFloatingLibraryTabs(library);
  selectFloatingLibraryTab(library, library.tab);
  card.classList.add('g-show');
  positionResultCardNearFloatingBall();
  const focusSelected = () => library.root.querySelector('[role="tab"][aria-selected="true"]')?.focus({ preventScroll: true });
  if (fromKeyboard) focusSelected();
  library.root.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    if (event.target.type === 'search') return;
    event.preventDefault();
    event.stopPropagation();
    hideResultCard();
  });

  try {
    library.items = typeof listVocabularyItems === 'function' ? await listVocabularyItems() : [];
    library.status = 'ready';
  } catch {
    // A1'''：讀取失敗不得渲染成「空單字本」——使用者會誤以為資料被清空
    // 而恐慌匯入舊備份（那才會真的蓋掉活資料）
    library.status = 'error';
  }
  // 讀取期間面板已被換掉（重開面板、點最近查詢還原結果）就什麼都不做
  if (!library.root.isConnected) return;
  const summary = library.status === 'ready' && typeof summarizeVocabulary === 'function'
    ? summarizeVocabulary(library.items)
    : null;
  if (!library.tabChosen && summary?.due > 0) {
    library.tab = 'review';
  }
  const onTab = library.root.querySelector('[role="tablist"]').contains(document.activeElement);
  if (library.tab !== 'history') selectFloatingLibraryTab(library, library.tab);
  if (onTab) focusSelected();
  await library.pending;
  if (library.root.isConnected) refitFloatingLibraryPanel();
}

// 舊進入點保留給既有呼叫端：直接開指定分頁
function showFloatingHistoryPanel() {
  return showFloatingLibraryPanel('history');
}

function showFloatingVocabularyPanel() {
  return showFloatingLibraryPanel('vocabulary');
}

function bindFloatingLibraryTabs(library) {
  const tablist = library.root.querySelector('.g-floating-tabs');
  const order = FLOATING_LIBRARY_TABS.map(([id]) => id);
  tablist.querySelectorAll('.g-floating-tab').forEach(button => {
    button.addEventListener('click', e => {
      e.stopPropagation();
      library.tabChosen = true;
      selectFloatingLibraryTab(library, button.dataset.libraryAction);
    });
  });
  // 焦點在分頁列時，左右方向鍵（與 Home／End）切換分頁；按鍵不往網頁傳
  tablist.addEventListener('keydown', e => {
    let index = order.indexOf(library.tab);
    if (e.key === 'ArrowRight') index = (index + 1) % order.length;
    else if (e.key === 'ArrowLeft') index = (index - 1 + order.length) % order.length;
    else if (e.key === 'Home') index = 0;
    else if (e.key === 'End') index = order.length - 1;
    else return;
    e.preventDefault();
    e.stopPropagation();
    library.tabChosen = true;
    selectFloatingLibraryTab(library, order[index]);
    tablist.querySelector(`[data-library-action="${order[index]}"]`)?.focus();
  });
}

function selectFloatingLibraryTab(library, tab) {
  const label = (FLOATING_LIBRARY_TABS.find(([id]) => id === tab) || FLOATING_LIBRARY_TABS[1])[1];
  library.tab = tab;
  // 面板名只當標題用；setResultCardPanelMode(true) 已讓它不會被當原文存進 Obsidian
  savedSel = { text: label, range: null };
  library.card.querySelector('.g-rc-tag').textContent = label;
  library.root.querySelectorAll('.g-floating-tab').forEach(button => {
    const selected = button.dataset.libraryAction === tab;
    button.setAttribute('aria-selected', String(selected));
    button.setAttribute('tabindex', selected ? '0' : '-1');
    button.classList.toggle('g-active', selected);
  });
  library.panel.setAttribute('aria-labelledby', `ffb-library-tab-${tab}`);
  library.pending = renderFloatingLibraryTab(library);
  // 非「最近查詢」分頁的內容是同步畫完的，高度已定，馬上放回視窗內（最近查詢讀完紀錄後自己重放）
  if (tab !== 'history') refitFloatingLibraryPanel();
  return library.pending;
}

async function renderFloatingLibraryTab(library) {
  const { panel } = library;
  if (library.tab === 'history') return renderFloatingHistoryTab(library);
  if (library.status === 'loading') {
    ffbClear(panel).appendChild(ffbEl('div', { class: 'g-hist-empty' }, '讀取單字本中...'));
    return;
  }
  if (library.status === 'error') {
    ffbClear(panel).appendChild(ffbEl('div', { class: 'g-hist-empty' }, FLOATING_VOCABULARY_LOAD_ERROR));
    return;
  }
  const onItemsChange = items => { library.items = items; };
  if (library.tab === 'review' && typeof mountVocabularyReviewSession === 'function') {
    // 進入時固定這一輪的佇列（順序同「今日待複習」清單，不受 50 筆上限）
    const queue = (buildVocabularyReviewQueue?.(library.items, { limit: Math.max(library.items.length, 1) }) || [])
      .filter(item => item.due);
    mountVocabularyReviewSession(panel, queue, {
      getWeakQueue: () => buildVocabularyWeakReviewQueue?.(library.items, { limit: 50 }) || [],
      onItemUpdated: updated => onItemsChange(updateVocabularyPanelItems(library.items, updated)),
      onShowAll: () => {
        library.tabChosen = true;
        selectFloatingLibraryTab(library, 'vocabulary');
        library.root.querySelector('[data-library-action="vocabulary"]')?.focus();
      },
      // 翻面、換張、進完成畫面都會改變高度
      onLayoutChange: refitFloatingLibraryPanel
    });
    return;
  }
  renderFloatingVocabularyPanel(panel, library.items, {
    filter: library.tab === 'review' ? 'review' : 'all',
    onItemsChange,
    onLayoutChange: refitFloatingLibraryPanel
  });
}

async function renderFloatingHistoryTab(library) {
  const { panel } = library;
  const history = await loadHistory();
  // 等待期間切走分頁就不覆蓋
  if (library.tab !== 'history' || !library.root.isConnected) return;
  if (!history.length) {
    ffbClear(panel).appendChild(ffbEl('div', { class: 'g-hist-empty' }, '尚無查詢紀錄'));
  } else {
    ffbClear(panel).appendChild(ffbEl('div', { class: 'g-floating-history' }, history.map((item, index) => {
      const label = { translate: '翻譯', explain: '解釋', optimize: '優化' }[item.action] || item.action;
      const preview = item.text.length > 44 ? `${item.text.slice(0, 44)}…` : item.text;
      return ffbEl('button', { class: 'g-floating-history-item', dataset: { index } }, [
        ffbEl('span', null, label),
        ffbEl('strong', null, preview)
      ]);
    })));

    panel.querySelectorAll('.g-floating-history-item').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        const item = history[parseInt(btn.dataset.index, 10)];
        if (!item) return;
        applyHistoryState(item.text, item.action);
        const tagEl = resultCard.querySelector('.g-rc-tag');
        if (typeof setResultCardTag === 'function') setResultCardTag(tagEl, item.action);
        else tagEl.textContent = ({ translate: '翻譯', explain: '解釋', optimize: '優化' }[item.action] || item.action);
        renderResult(item.action, item.result, item.text, { fromHistory: true });
      });
    });
  }
  refitFloatingLibraryPanel();
}

// 三格數字：同時也是篩選鈕（沿用 .g-vocab-tab[data-filter]）；key 對應 summarizeVocabulary 的欄位
const VOCAB_PANEL_STATS = [['review', '今日待複習', 'due'], ['learning', '還不熟', 'learning'], ['known', '已記得', 'known']];
const VOCAB_PANEL_MORE_FILTERS = [['weak', '錯題回看'], ['recent', '最近遇到'], ['frequent', '最常遇到']];
// 單字本清單一批畫幾列、離底部多近就預先補下一批（清單高 140–360px，一列約 80–130px）
const VOCAB_PANEL_BATCH = 200;
const VOCAB_PANEL_PREFETCH_PX = 600;

// 單字本清單。options.filter：初始篩選（預設 all）；options.onItemsChange(items)：刪除／評分／切熟悉度後通知面板
function renderFloatingVocabularyPanel(body, initialItems, options = {}) {
  let items = Array.isArray(initialItems) ? initialItems : [];
  let filter = options.filter || 'all';
  let query = '';

  const filterButton = (value, label) => ffbEl('button',
    { type: 'button', class: 'g-vocab-tab', dataset: { filter: value }, 'aria-pressed': 'false' }, label);
  const menuToggle = (name, label) => ffbEl('button',
    { type: 'button', class: 'g-vocab-menu-toggle', dataset: { vocabMenu: name }, 'aria-expanded': 'false' }, [
      ffbEl('span', { class: 'g-vocab-menu-label' }, label),
      ffbEl('span', { class: 'g-vocab-caret', 'aria-hidden': 'true' }, '▾')
    ]);

  ffbClear(body).appendChild(ffbEl('div', { class: 'g-vocab-panel' }, [
    ffbEl('div', { class: 'g-vocab-stats' }, VOCAB_PANEL_STATS.map(([value, label]) => ffbEl('button',
      { type: 'button', class: 'g-vocab-tab g-vocab-stat', dataset: { filter: value }, 'aria-pressed': 'false' }, [
        ffbEl('strong', { class: 'g-vocab-stat-num' }, '0'),
        ffbEl('span', { class: 'g-vocab-stat-label' }, label)
      ]))),
    // 三段比例條：對應「今日待複習／還不熟／已記得」，每段附螢幕閱讀器文字替代，不只靠顏色傳意
    ffbEl('div', { class: 'g-vocab-ratio', role: 'group', 'aria-label': '單字熟練度分布' }, [
      ffbEl('span', { class: 'g-vocab-ratio-due' }, ffbEl('span', { class: 'g-sr-only' }, '今日待複習 0 個')),
      ffbEl('span', { class: 'g-vocab-ratio-learning' }, ffbEl('span', { class: 'g-sr-only' }, '還不熟 0 個')),
      ffbEl('span', { class: 'g-vocab-ratio-known' }, ffbEl('span', { class: 'g-sr-only' }, '已記得 0 個'))
    ]),
    ffbEl('input', { class: 'g-vocab-search', type: 'search', placeholder: '搜尋單字', 'aria-label': '搜尋單字' }),
    ffbEl('div', { class: 'g-vocab-panel-toolbar' }, [
      filterButton('all', '全部'),
      filterButton('today', '今日新增'),
      menuToggle('more', '更多篩選'),
      menuToggle('export', '匯出')
    ]),
    ffbEl('div', { class: 'g-vocab-menu', role: 'group', 'aria-label': '更多篩選', dataset: { vocabMenuPanel: 'more' }, hidden: '' },
      VOCAB_PANEL_MORE_FILTERS.map(([value, label]) => filterButton(value, label))),
    ffbEl('div', { class: 'g-vocab-menu', role: 'group', 'aria-label': '匯出', dataset: { vocabMenuPanel: 'export' }, hidden: '' }, [
      ffbEl('button', { type: 'button', class: 'g-vocab-export', dataset: { vocabExport: 'markdown' } }, '複製今日 Markdown'),
      ffbEl('button', { type: 'button', class: 'g-vocab-export', dataset: { vocabExport: 'csv' } }, '複製今日 CSV')
    ]),
    ffbEl('div', { class: 'g-vocab-panel-list' })
  ]));

  const panelEl = body.querySelector('.g-vocab-panel');
  const listEl = body.querySelector('.g-vocab-panel-list');
  const searchEl = body.querySelector('.g-vocab-search');
  const moreLabel = body.querySelector('[data-vocab-menu="more"] .g-vocab-menu-label');

  // 摘要只在資料變動時重算（一次走訪），搜尋輸入不重算
  const renderStats = () => {
    const summary = typeof summarizeVocabulary === 'function' ? summarizeVocabulary(items) : null;
    VOCAB_PANEL_STATS.forEach(([value, , key]) => {
      const num = panelEl.querySelector(`.g-vocab-stat[data-filter="${value}"] .g-vocab-stat-num`);
      if (num) num.textContent = String(summary?.[key] || 0);
    });
    const due = summary?.due || 0;
    const learning = summary?.learning || 0;
    const known = summary?.known || 0;
    const ratio = panelEl.querySelector('.g-vocab-ratio');
    ratio?.classList.toggle('g-empty', due + learning + known === 0);
    ratio?.setAttribute('aria-label', `單字熟練度分布：今日待複習 ${due} 個、還不熟 ${learning} 個、已記得 ${known} 個`);
    const updateSegment = (selector, count, label) => {
      const seg = panelEl.querySelector(selector);
      if (!seg) return;
      seg.style.setProperty('flex-grow', String(count), 'important');
      const sr = seg.querySelector('.g-sr-only');
      if (sr) sr.textContent = `${label} ${count} 個`;
    };
    updateSegment('.g-vocab-ratio-due', due, '今日待複習');
    updateSegment('.g-vocab-ratio-learning', learning, '還不熟');
    updateSegment('.g-vocab-ratio-known', known, '已記得');
  };

  const syncFilterButtons = () => {
    panelEl.querySelectorAll('.g-vocab-tab').forEach(button => {
      const active = button.dataset.filter === filter;
      button.classList.toggle('g-active', active);
      button.setAttribute('aria-pressed', String(active));
    });
    // 選到「更多篩選」裡的項目時，收合後按鈕上仍看得到目前篩選
    const moreActive = VOCAB_PANEL_MORE_FILTERS.find(([value]) => value === filter);
    if (moreLabel) moreLabel.textContent = moreActive ? moreActive[1] : '更多篩選';
    panelEl.querySelector('[data-vocab-menu="more"]')?.classList.toggle('g-active', Boolean(moreActive));
  };

  // 清單高度上限 360px，約 4 筆就頂到；筆數在 8 筆以上變來變去時外框高度不會變，不必重新量版面
  const LAYOUT_ROWS = 8;
  let lastLayoutRows = -1;
  // 分批顯示：一次畫 5,000 列約 9.5 萬個節點，Windows 實測開面板 14–18 秒（2026-12-08）。
  // 先畫一批，捲到接近底部再補下一批；清單尾端的「再顯示」按鈕給鍵盤與報讀器使用者。
  // 篩選與搜尋仍針對全部資料，只是畫面上的列分批出現。
  let visibleItems = [];
  let renderedCount = 0;
  const appendRows = count => {
    listEl.querySelector('.g-vocab-more')?.remove();
    const next = visibleItems.slice(renderedCount, renderedCount + count);
    renderedCount += next.length;
    const rest = visibleItems.length - renderedCount;
    listEl.append(...next.map(item => buildVocabularyPanelItem(item)),
      ...(rest > 0 ? [ffbEl('button', { type: 'button', class: 'g-vocab-more', dataset: { vocabMore: '1' } },
        `再顯示 ${Math.min(rest, VOCAB_PANEL_BATCH)} 筆（還有 ${rest} 筆）`)] : []));
  };
  // keepCount：資料更新（刪除、切熟悉度）時保留已展開的列數，捲動位置才不會被拉回頂端
  const renderList = ({ keepCount = false } = {}) => {
    const keep = keepCount ? renderedCount : 0;
    visibleItems = filterVocabularyPanelItems(items, filter, query);
    renderedCount = 0;
    ffbClear(listEl);
    if (visibleItems.length) appendRows(Math.max(keep, VOCAB_PANEL_BATCH));
    else listEl.append(ffbEl('div', { class: 'g-hist-empty' }, getVocabularyPanelEmptyText(items, filter, query)));
    const rows = Math.min(visibleItems.length, LAYOUT_ROWS);
    if (rows !== lastLayoutRows) {
      lastLayoutRows = rows;
      options.onLayoutChange?.();
    }
  };

  // Tab 會讓瀏覽器自動捲到焦點。此時保留「再顯示」，避免使用者按 Enter 前按鈕就被換掉。
  let tabbing = false;
  listEl.addEventListener('keydown', e => { tabbing = e.key === 'Tab'; });
  for (const type of ['wheel', 'pointerdown', 'touchstart']) {
    listEl.addEventListener(type, () => { tabbing = false; }, { passive: true });
  }
  listEl.addEventListener('scroll', () => {
    if (renderedCount >= visibleItems.length) return;
    if (tabbing && listEl.contains(document.activeElement)) return;
    if (listEl.scrollTop + listEl.clientHeight >= listEl.scrollHeight - VOCAB_PANEL_PREFETCH_PX) appendRows(VOCAB_PANEL_BATCH);
  }, { passive: true });

  const commitItems = nextItems => {
    items = nextItems;
    options.onItemsChange?.(items);
    renderStats();
    renderList({ keepCount: true });
  };

  // 清單按鈕改用事件委派：5,000 筆時不必每次重繪都綁上萬個監聽器
  listEl.addEventListener('click', async e => {
    const button = e.target?.closest?.('button');
    if (!button || !listEl.contains(button)) return;
    e.stopPropagation();
    if (button.dataset.vocabMore) {
      // 焦點移到新出現的第一列，鍵盤使用者不會掉回清單外
      const firstNew = renderedCount;
      appendRows(VOCAB_PANEL_BATCH);
      listEl.querySelectorAll('.g-vocab-panel-item')[firstNew]?.querySelector('button')?.focus();
      return;
    }
    const { vocabDelete, vocabCopy, vocabStatus, vocabReview } = button.dataset;
    if (vocabDelete) {
      try {
        await deleteVocabularyEntry?.(vocabDelete);
      } catch {
        // 刪除失敗要讓使用者看見，不能讓項目留在列表卻零回饋（WS-E A1'''）
        button.textContent = '刪除失敗';
        setTimeout(() => { button.textContent = '刪除'; }, 1500);
        return;
      }
      commitItems(items.filter(item => item.id !== vocabDelete));
    } else if (vocabCopy) {
      const item = items.find(entry => entry.id === vocabCopy);
      const markdown = buildVocabularyMarkdownExport?.(item ? [item] : []) || '';
      await copyVocabularyPanelText(markdown, button, '已複製');
    } else if (vocabStatus || vocabReview) {
      try {
        const updated = vocabStatus
          ? await updateVocabularyEntryStatus?.(vocabStatus, button.dataset.nextStatus === 'known' ? 'known' : 'learning')
          : await reviewVocabularyEntry?.(vocabReview, button.dataset.reviewGrade);
        // 直接在記憶體更新剛回傳的單筆資料，避免每次切換都透過 IPC 重拉整份單字本
        if (updated) commitItems(updateVocabularyPanelItems(items, updated));
      } catch {
        button.textContent = '更新失敗';
        setTimeout(() => renderList({ keepCount: true }), 1500); // 由 items 重建按鈕文字（WS-E A1'''）
      }
    }
  });

  searchEl.addEventListener('input', e => {
    query = e.currentTarget.value.trim().toLowerCase();
    renderList();
  });

  const setMenuOpen = (name, open) => {
    const toggle = panelEl.querySelector(`[data-vocab-menu="${name}"]`);
    const menu = panelEl.querySelector(`[data-vocab-menu-panel="${name}"]`);
    if (!toggle || !menu) return;
    toggle.setAttribute('aria-expanded', String(open));
    menu.toggleAttribute('hidden', !open);
    options.onLayoutChange?.();
  };
  const openMenuName = () => panelEl.querySelector('.g-vocab-menu-toggle[aria-expanded="true"]')?.dataset.vocabMenu;

  panelEl.querySelectorAll('.g-vocab-menu-toggle').forEach(toggle => {
    toggle.addEventListener('click', e => {
      e.stopPropagation();
      const name = toggle.dataset.vocabMenu;
      const willOpen = toggle.getAttribute('aria-expanded') !== 'true';
      panelEl.querySelectorAll('.g-vocab-menu-toggle').forEach(other => setMenuOpen(other.dataset.vocabMenu, false));
      setMenuOpen(name, willOpen);
    });
  });
  // Esc 收合展開中的選單，焦點回到它的按鈕；沒有展開的選單就不攔
  panelEl.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    const name = openMenuName();
    if (!name) return;
    e.preventDefault();
    e.stopPropagation();
    setMenuOpen(name, false);
    panelEl.querySelector(`[data-vocab-menu="${name}"]`)?.focus();
  });

  panelEl.querySelectorAll('.g-vocab-tab').forEach(button => {
    button.addEventListener('click', e => {
      e.stopPropagation();
      const next = button.dataset.filter || 'all';
      // 從「更多篩選」選完就收合，焦點回到「更多篩選」按鈕
      if (button.closest('[data-vocab-menu-panel="more"]')) {
        setMenuOpen('more', false);
        panelEl.querySelector('[data-vocab-menu="more"]')?.focus();
      }
      // 點目前已選的篩選不重繪（5,000 筆時重建整份清單要好幾百毫秒）
      if (next === filter) return;
      filter = next;
      syncFilterButtons();
      renderList();
    });
  });

  panelEl.querySelectorAll('[data-vocab-export]').forEach(button => {
    button.addEventListener('click', async e => {
      e.stopPropagation();
      const todayItems = items.filter(item => isVocabularyItemFromToday?.(item));
      const type = button.dataset.vocabExport;
      const text = type === 'csv'
        ? buildVocabularyCsvExport?.(todayItems)
        : buildVocabularyMarkdownExport?.(todayItems);
      const fallback = type === 'csv' ? '複製今日 CSV' : '複製今日 Markdown';
      await copyVocabularyPanelText(text || '', button, '已複製', fallback);
    });
  });

  renderStats();
  syncFilterButtons();
  renderList();
}

function updateVocabularyPanelItems(items, updatedItem) {
  if (!updatedItem?.id) return Array.isArray(items) ? items : [];
  const source = Array.isArray(items) ? items : [];
  let found = false;
  const nextItems = source.map(item => {
    if (item.id !== updatedItem.id) return item;
    found = true;
    return updatedItem;
  });
  return found ? nextItems : [updatedItem, ...nextItems];
}

function filterVocabularyPanelItems(items, filter, query) {
  let source = items;
  if (filter === 'review') {
    // 不設 50 筆上限，與上方「今日待複習」統計數字及複習分頁一致
    source = (buildVocabularyReviewQueue?.(items, { limit: Math.max(items.length, 1) }) || [])
      .filter(item => item.due)
      .map(item => ({ ...item, reviewMode: true }));
  } else if (filter === 'weak') {
    source = (buildVocabularyWeakReviewQueue?.(items, { limit: 50 }) || [])
      .map(item => ({ ...item, reviewMode: true, weakReviewMode: true }));
  }
  const visible = source.filter(item => {
    if (filter === 'today' && !isVocabularyItemFromToday?.(item)) return false;
    if (filter === 'learning' && item.status === 'known') return false;
    if (filter === 'known' && item.status !== 'known') return false;
    if (!query) return true;
    return getVocabularyPanelHaystack(item).includes(query);
  });

  if (filter === 'frequent') {
    return visible.slice().sort((a, b) => {
      const countDiff = Number(b.count || 1) - Number(a.count || 1);
      if (countDiff) return countDiff;
      return getVocabularyItemTime(b) - getVocabularyItemTime(a);
    });
  }
  if (filter === 'review' || filter === 'weak') return visible;
  return visible.slice().sort((a, b) => getVocabularyItemTime(b) - getVocabularyItemTime(a));
}

// 搜尋用的小寫字串依條目物件快取：條目一更新就是新物件，快取自然失效；5,000 筆打字時不必每鍵重組字串
const VOCAB_PANEL_HAYSTACK_CACHE = new WeakMap();

function getVocabularyPanelHaystack(item) {
  let haystack = VOCAB_PANEL_HAYSTACK_CACHE.get(item);
  if (haystack === undefined) {
    haystack = [
      item.word,
      item.pos,
      item.definition,
      ...(item.translations || [])
    ].join(' ').toLowerCase();
    VOCAB_PANEL_HAYSTACK_CACHE.set(item, haystack);
  }
  return haystack;
}

function getVocabularyPanelEmptyText(items, filter, query) {
  if (query) return '沒有符合搜尋的單字';
  if (!items.length) return '單字本是空的';
  if (filter === 'review') return '今天沒有到期複習的單字';
  if (filter === 'weak') return '目前沒有還不熟的單字';
  if (filter === 'today') return '今天還沒有新增單字';
  return '沒有符合的單字';
}

function getVocabularyItemTime(item) {
  return Date.parse(item?.lastSeenAt || item?.createdAt || 0) || 0;
}

function buildVocabularyPanelItem(item) {
  const translations = Array.isArray(item.translations) ? item.translations.slice(0, 3).join('；') : '';
  const count = Number(item.count || 1);
  const isKnown = item.status === 'known';
  const statusButton = (attrs, title, label) => ffbEl('button', { class: 'g-vocab-status', type: 'button', ...attrs, title }, label);
  // 複習模式：四級評分另起一列；其餘分頁維持單顆熟悉度切換
  const statusActions = item.reviewMode
    ? []
    : [statusButton({ dataset: { vocabStatus: item.id, nextStatus: isKnown ? 'learning' : 'known' } }, '更新熟悉度', isKnown ? '還不熟' : '我記得了')];
  const intervals = item.reviewMode ? (previewVocabularyReviewIntervals?.(item) || {}) : null;
  const gradeButton = (grade, label) => statusButton(
    { dataset: { vocabReview: item.id, reviewGrade: grade } },
    intervals?.[grade] ? `${intervals[grade]} 天後再複習` : label,
    label
  );

  return ffbEl('div', { class: 'g-vocab-panel-item' }, [
    ffbEl('div', { class: 'g-vocab-panel-main' }, [
      ffbEl('div', { class: 'g-vocab-panel-word' }, item.word || ''),
      ffbEl('div', { class: 'g-vocab-panel-meta' }, [
        item.pos && ffbEl('span', null, item.pos),
        ffbEl('span', null, item.lang || 'und'),
        ffbEl('span', null, `遇到 ${count} 次`),
        isKnown ? ffbEl('span', { class: 'g-vocab-known' }, '已記得') : ffbEl('span', { class: 'g-vocab-learning' }, '還不熟'),
        item.obsidianExportedAt && ffbEl('span', null, '已匯出'),
        item.weakReviewMode && ffbEl('span', null, '錯題回看'),
        item.reviewMode && ffbEl('span', null, `${item.due ? '到期' : '下次'} ${formatVocabularyReviewDate(item.nextReviewAt)}`)
      ]),
      translations && ffbEl('div', { class: 'g-vocab-panel-meaning' }, translations),
      item.definition && ffbEl('div', { class: 'g-vocab-panel-def' }, item.definition)
    ]),
    ffbEl('div', { class: 'g-vocab-panel-item-actions' }, [
      ...statusActions,
      ffbEl('button', { class: 'g-vocab-copy', type: 'button', dataset: { vocabCopy: item.id }, title: '複製 Markdown' }, '複製'),
      ffbEl('button', { class: 'g-vocab-delete', type: 'button', dataset: { vocabDelete: item.id }, title: '刪除' }, '刪除')
    ]),
    item.reviewMode && ffbEl('div', { class: 'g-vocab-review-grades' },
      (typeof VOCABULARY_REVIEW_GRADES !== 'undefined'
        ? VOCABULARY_REVIEW_GRADES
        : [['again', '忘了'], ['hard', '吃力'], ['good', '記得'], ['easy', '很熟']]
      ).map(([grade, label]) => gradeButton(grade, label))
    )
  ]);
}

function formatVocabularyReviewDate(value) {
  const date = new Date(value || '');
  if (Number.isNaN(date.getTime())) return '尚未排程';
  return date.toLocaleDateString('zh-TW', {
    timeZone: 'Asia/Taipei',
    month: '2-digit',
    day: '2-digit'
  });
}

async function copyVocabularyPanelText(text, button, successText, fallbackText) {
  const originalText = fallbackText || button?.textContent || '';
  if (!text) {
    if (button) {
      button.textContent = '沒有資料';
      setTimeout(() => { button.textContent = originalText; }, 1400);
    }
    return false;
  }

  try {
    await navigator.clipboard.writeText(text);
    if (button) {
      button.textContent = successText || '已複製';
      setTimeout(() => { button.textContent = originalText; }, 1400);
    }
    return true;
  } catch {
    if (button) {
      button.textContent = '複製失敗';
      setTimeout(() => { button.textContent = originalText; }, 1400);
    }
    return false;
  }
}

// knownHeight：呼叫端剛算好的卡片高度（省一次強制排版）；省略就自己量
function positionResultCardNearFloatingBall(knownHeight) {
  if (!floatingBall || !resultCard) return;
  const ballRect = floatingBall.getBoundingClientRect();
  const cardW = resultCard.offsetWidth || Math.min(500, window.innerWidth - 16);
  const cardH = knownHeight || resultCard.offsetHeight || 180;
  const left = Math.max(8, Math.min(ballRect.left - cardW - 12, window.innerWidth - cardW - 8));
  const top = Math.max(8, Math.min(ballRect.top - 20, window.innerHeight - cardH - 8));
  resultCard.style.left = `${left}px`;
  resultCard.style.top = `${top}px`;
  // 記下這次放的位置，之後判斷使用者有沒有拖走過
  resultCard._ffbPlacedAt = `${resultCard.style.left}|${resultCard.style.top}`;
}

// 收藏面板外框高度可能改變時（切分頁、翻面、進完成畫面、展開選單、清單筆數跨過門檻）重新放進視窗。
// 一畫格最多做一次：每次都要強制排版量高度，5,000 列的清單量一次就是一次完整 layout。
const FLOATING_LIBRARY_LIST_MAX = 360; // 同 content.css 的 .g-vocab-panel-list max-height
const FLOATING_LIBRARY_LIST_MIN = 140; // 約一筆半
let floatingLibraryRefitFrame = 0;

function refitFloatingLibraryPanel() {
  if (floatingLibraryRefitFrame) return;
  const schedule = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : fn => setTimeout(fn, 16);
  floatingLibraryRefitFrame = schedule(() => {
    floatingLibraryRefitFrame = 0;
    applyFloatingLibraryFit();
  }) || 0;
}

// 1) 清單高度上限用量到的數字直接算（不靠 flex 鏈讓瀏覽器反覆量 5,000 列）：
//    視窗高 − 上下各 8px − 清單以外的部分，夾在 140–360px 之間。
// 2) 沒被拖過就照浮球旁的規則重算位置；使用者拖過就留在原地，只把超出視窗的部分往內夾。
function applyFloatingLibraryFit() {
  if (!resultCard || !resultCard.querySelector('.g-floating-library')) return;
  let cardH = resultCard.offsetHeight || 0;
  const list = resultCard.querySelector('.g-floating-tabpanel .g-vocab-panel-list');
  const listH = list?.offsetHeight || 0;
  if (list && cardH && listH) {
    // 卡片有 CSS 封頂（100vh − 16px），矮視窗時 offsetHeight 是被截掉後的高度，
    // 直接拿來減會低估「清單以外的部分」，清單縮不夠、多的變成 body 內捲動（600px 高時最後一筆跑出面板）。
    // 改用 body 的完整內容高度（scrollHeight）換算卡片原本該有多高；同一次排版內讀，不多觸發 layout。
    const body = resultCard.querySelector(':scope > .g-rc-body');
    const fullCardH = body ? cardH - body.clientHeight + body.scrollHeight : cardH;
    const other = fullCardH - listH;
    const target = Math.round(Math.max(FLOATING_LIBRARY_LIST_MIN,
      Math.min(FLOATING_LIBRARY_LIST_MAX, window.innerHeight - 16 - other)));
    const current = Number.parseFloat(list.style.getPropertyValue('max-height')) || FLOATING_LIBRARY_LIST_MAX;
    if (target !== current) list.style.setProperty('max-height', `${target}px`, 'important');
    // 上一步已排版過，scrollHeight 不會再觸發一次；直接推算新高度，免得為了定位再量一次
    cardH = other + Math.min(list.scrollHeight || listH, target);
  }
  const placed = resultCard._ffbPlacedAt;
  if (!placed || placed === `${resultCard.style.left}|${resultCard.style.top}`) {
    positionResultCardNearFloatingBall(cardH);
    return;
  }
  const top = Number.parseFloat(resultCard.style.top) || 0;
  resultCard.style.top = `${Math.max(8, Math.min(top, window.innerHeight - (cardH || 180) - 8))}px`;
}

// 子 frame 與敏感網域不生成常駐浮球（避免每個 iframe 都長一顆球、登入頁不擾民）
if (fanFanBaShouldShowFloatingBall()) initFloatingBall();
