'use strict';

// 全文翻譯 Beta：面板 UI、事件綁定、watcher、生命週期、配對高亮與複製

function startPageTranslationBeta({ modelOverride = '' } = {}) {
  bindPageTranslationNavigationWatcher();
  pageTranslationLocationKey = getPageTranslationLocationKey();

  if (pageTranslationState.running) {
    updatePageTranslationPanel();
    return;
  }

  // 保留既有仍連線且未取消的已譯段落（例如先 Alt+T 翻單段、或捲動後再點繼續翻譯），
  // 避免覆寫 items 與計數導致複製譯文／學習摘要遺失先前段落
  const existingItems = (pageTranslationState.items || [])
    .filter(item => item && item.status !== 'cancelled' && item.el?.isConnected);
  const knownElements = new Set(existingItems.map(item => item.el));
  const newItems = collectVisibleTranslatableBlocks().filter(item => !knownElements.has(item.el));
  const items = [...existingItems, ...newItems];
  const prevUsage = existingItems.length && pageTranslationState.usage
    ? pageTranslationState.usage
    : createPageTranslationUsageSummary(0);
  const usage = {
    ...prevUsage,
    paragraphs: existingItems.length + newItems.length
  };
  const done = existingItems.filter(item => item.status === 'done').length;
  const errors = existingItems.filter(item => item.status === 'error').length;
  const embeddedSummary = detectEmbeddedTranslationTargets();
  const embeddedTargets = collectEmbeddedTranslationTargets();
  ensurePageTranslationPanel();
  pageTranslationState = {
    running: newItems.length > 0,
    stopped: false,
    stopping: false,
    activated: true,
    fullPage: true,
    autoContinue: true,
    canContinue: false,
    scrollBound: pageTranslationState.scrollBound,
    scrollTimer: pageTranslationState.scrollTimer,
    selectionBound: pageTranslationState.selectionBound,
    activePairId: pageTranslationState.activePairId,
    modelOverride: modelOverride || pageTranslationState.modelOverride || '',
    mode: pageTranslationState.mode || 'bilingual',
    density: pageTranslationState.density || 'compact',
    items,
    embeddedSummary,
    embeddedTargets,
    usage,
    done,
    errors,
    total: items.length
  };
  setPageTranslationMode(pageTranslationState.mode);
  setPageTranslationDensity(pageTranslationState.density);
  bindPageTranslationScrollWatcher();
  bindPageTranslationContentWatcher();
  bindPageTranslationSelectionWatcher();
  updateFloatingBallPageTranslationState?.(pageTranslationState);

  if (!newItems.length) {
    updatePageTranslationPanel('目前沒有新段落');
    schedulePageTranslationAvailabilityCheck();
    return;
  }

  updatePageTranslationPanel();
  runPageTranslationQueue();
}

function handlePageTranslationPopupAction({ action, documentKey, model }) {
  resetPageTranslationIfLocationChanged();
  const key = `${window.performance.timeOrigin}:${getPageTranslationLocationKey()}`;
  if (fanFanBaPaused) return { documentKey: key, paused: true };
  if (action !== 'status' && documentKey !== key) return null;

  // 跟切換快捷鍵同一個判斷：只用 Alt+T 翻過單段不算「已開全文翻譯」
  if (action === 'start' && !pageTranslationState.fullPage && typeof model === 'string' && model) {
    startPageTranslationBeta({ modelOverride: model });
  } else if (action === 'restore' && pageTranslationState.fullPage) {
    restorePageTranslationBeta();
  }

  const activated = !!pageTranslationState.fullPage;
  const { running, total, errors } = pageTranslationState;
  const progress = pageTranslationPanel?.querySelector('.ffb-page-panel-progress');
  const message = progress && !progress.hidden
    ? progress.querySelector('.ffb-page-panel-progress-label')?.textContent
    : errors ? `${errors} 段翻譯失敗，可在頁面查看原因並重試。`
      : total ? getPageTranslationStatusText(pageTranslationState) : '目前沒有可翻譯的段落。';
  return {
    documentKey: key, active: activated, running,
    model: activated ? getPageTranslationModel() : '',
    message: activated ? message : ''
  };
}

function cancelActivePageTranslationRequest() {
  if (!pageTranslationActivePort) return;
  try { pageTranslationActivePort.disconnect(); } catch {}
  pageTranslationActivePort = null;
}

function buildPageTranslationUsageSummaryText(summary = pageTranslationState.usage) {
  if (!summary?.paragraphs) return '';
  const requestParts = [
    summary.batchRequests ? `批次 ${summary.batchRequests}` : '',
    summary.singleRequests ? `單段 ${summary.singleRequests}` : '',
    summary.fallbackRequests ? `重試 ${summary.fallbackRequests}` : ''
  ].filter(Boolean);
  const main = [
    `本次全文翻譯：段落 ${summary.paragraphs}`,
    `成功 ${summary.succeeded}`,
    `失敗 ${summary.failed}`,
    `request 約 ${summary.requests}`
  ].join('，');
  return requestParts.length ? `${main}（${requestParts.join('、')}）` : main;
}

function ensurePageTranslationPanel() {
  if (pageTranslationPanel && document.body.contains(pageTranslationPanel)) return pageTranslationPanel;
  pageTranslationPanel = document.createElement('div');
  pageTranslationPanel.className = 'ffb-page-translation-panel';
  const button = (attrs, text) => ffbEl('button', { type: 'button', ...attrs }, text);
  pageTranslationPanel.append(
    ffbEl('div', { class: 'ffb-page-panel-head' }, [
      ffbEl('div', { class: 'ffb-page-panel-title' }, ['全文翻譯 ', ffbEl('span', null, 'Beta')]),
      ffbEl('div', { class: 'ffb-page-panel-count' }, '0/0')
    ]),
    ffbEl('div', { class: 'ffb-page-panel-status' }),
    ffbEl('div', {
      class: 'ffb-page-panel-progress', hidden: '', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100
    }, [
      ffbEl('div', { class: 'ffb-page-panel-progress-label' }),
      ffbEl('div', { class: 'ffb-page-panel-progress-track' }, ffbEl('div', { class: 'ffb-page-panel-progress-bar' }))
    ]),
    ffbEl('div', { class: 'ffb-page-embedded-summary', hidden: '' }),
    ffbEl('div', { class: 'ffb-page-usage-summary', hidden: '' }),
    ffbEl('div', { class: 'ffb-page-learning-summary', hidden: '' }),
    ffbEl('div', { class: 'ffb-page-panel-controls' }, [
      ffbEl('div', { class: 'ffb-page-panel-modes', 'aria-label': '全文翻譯顯示模式' }, [
        // 三段切換直接寫出模式名稱；data-mode 與 aria-label 是既有掛點，不改
        button({ 'data-mode': 'bilingual', title: '雙語', 'aria-label': '顯示雙語' }, '雙語'),
        button({ 'data-mode': 'translation', title: '只看譯文', 'aria-label': '只看譯文' }, '譯文'),
        button({ 'data-mode': 'original', title: '只看原文', 'aria-label': '只看原文' }, '原文')
      ]),
      ffbEl('div', { class: 'ffb-page-panel-actions' }, [
        button({ 'data-action': 'copy-translation', title: '複製譯文', 'aria-label': '複製全文翻譯譯文' }, '複製譯文'),
        button({ 'data-action': 'copy-bilingual', title: '複製雙語', 'aria-label': '複製全文翻譯雙語對照' }, '複製雙語'),
        button({ 'data-action': 'stop', title: '停止', 'aria-label': '停止全文翻譯' }, '■'),
        button({ 'data-action': 'restore', title: '還原', 'aria-label': '還原全文翻譯' }, '↺')
      ])
    ])
  );
  pageTranslationPanel.addEventListener('mousedown', e => e.stopPropagation());
  pageTranslationPanel.addEventListener('click', e => {
    e.stopPropagation();
    const button = e.target.closest('button');
    if (!button) return;
    if (button.dataset.mode) {
      setPageTranslationMode(button.dataset.mode);
      updatePageTranslationPanel();
    } else if (button.dataset.density) {
      setPageTranslationDensity(button.dataset.density);
      updatePageTranslationPanel();
    } else if (button.dataset.action === 'stop') {
      stopPageTranslationBeta();
    } else if (button.dataset.action === 'restore') {
      restorePageTranslationBeta();
    } else if (button.dataset.action === 'copy-translation') {
      copyPageTranslationText('translation', button);
    } else if (button.dataset.action === 'copy-bilingual') {
      copyPageTranslationText('bilingual', button);
    }
  });
  document.body.appendChild(pageTranslationPanel);
  return pageTranslationPanel;
}

// 內建模型首次使用要下載語言包，過程中頁面沒有任何回饋（實測 4.8–14.8 秒）。
// 100% 時收起進度條，狀態列交還原本的翻譯進度，不留一條停在 100% 的殘影。
function renderPageTranslationDownloadProgress(percent) {
  const panel = ensurePageTranslationPanel();
  const wrap = panel.querySelector('.ffb-page-panel-progress');
  const bar = panel.querySelector('.ffb-page-panel-progress-bar');
  if (!wrap || !bar) return;

  const value = Math.max(0, Math.min(100, Math.round(Number(percent) || 0)));
  // content.css 的 width: 0% !important 會壓過一般 inline 值，所以寬度也要以 important 寫入
  bar.style.setProperty('width', `${value}%`, 'important');
  wrap.setAttribute('aria-valuenow', String(value));

  if (value >= 100) {
    wrap.hidden = true;
    return;
  }
  // 百分比寫進進度條自己的標籤，不寫 .ffb-page-panel-status——那個元素是 display:none，
  // 寫進去使用者看不到（2026-09-21 踩到）。
  const label = panel.querySelector('.ffb-page-panel-progress-label');
  if (label) label.textContent = `正在下載翻譯模型 ${value}%`;
  wrap.hidden = false;
}

// 一輪翻譯結束（成功或失敗）就收起下載進度條：失敗時不會有 100% 事件，不收會一直卡在畫面上
function hidePageTranslationDownloadProgress() {
  const wrap = pageTranslationPanel?.querySelector('.ffb-page-panel-progress');
  if (wrap) wrap.hidden = true;
}

function updatePageTranslationPanel(message = '') {
  if (!pageTranslationPanel) return;
  const status = pageTranslationPanel.querySelector('.ffb-page-panel-status');
  const embedded = pageTranslationPanel.querySelector('.ffb-page-embedded-summary');
  const usage = pageTranslationPanel.querySelector('.ffb-page-usage-summary');
  const count = pageTranslationPanel.querySelector('.ffb-page-panel-count');
  const modeButtons = pageTranslationPanel.querySelectorAll('[data-mode]');
  const densityButtons = pageTranslationPanel.querySelectorAll('[data-density]');
  const stopButton = pageTranslationPanel.querySelector('[data-action="stop"]');
  const copyButtons = pageTranslationPanel.querySelectorAll('[data-action="copy-translation"], [data-action="copy-bilingual"]');
  const done = pageTranslationState.done;
  const total = pageTranslationState.total;
  if (count) count.textContent = `${done}/${total}`;
  status.textContent = getPageTranslationStatusText(pageTranslationState, message);
  if (embedded) {
    const embeddedText = buildEmbeddedTranslationSummaryText(
      pageTranslationState.embeddedSummary,
      pageTranslationState.embeddedTargets
    );
    embedded.hidden = !embeddedText;
    embedded.textContent = embeddedText;
    embedded.title = embeddedText;
  }
  if (usage) {
    const usageText = buildPageTranslationUsageSummaryText(pageTranslationState.usage);
    usage.hidden = !usageText;
    usage.textContent = usageText;
    usage.title = usageText;
  }
  renderPageLearningSummary(pageTranslationPanel.querySelector('.ffb-page-learning-summary'));
  modeButtons.forEach(btn => btn.classList.toggle('ffb-page-active', btn.dataset.mode === pageTranslationState.mode));
  densityButtons.forEach(btn => btn.classList.toggle('ffb-page-active', btn.dataset.density === pageTranslationState.density));
  if (stopButton) stopButton.disabled = !pageTranslationState.activated || pageTranslationState.stopped;
  copyButtons.forEach(btn => { btn.disabled = !hasCompletedPageTranslationItems(); });
}

// 全文翻譯跑完後在面板底部給一份本機學習摘要（關鍵句 ＋ 生字候選）。
// 內容來自頁面／譯文文字，一律走 ffbEl/ffbText 建 DOM，不進 innerHTML。
function renderPageLearningSummary(container) {
  if (!container) return;
  const completed = getCompletedPageTranslationItems();
  const summary = !pageTranslationState.running && completed.length
    ? buildPageLearningSummary(completed)
    : null;
  const keySentences = summary?.keySentences || [];
  const vocabulary = summary?.vocabularyCandidates || [];

  ffbClear(container);
  container.hidden = !(keySentences.length || vocabulary.length);
  if (container.hidden) return;

  container.appendChild(ffbEl('div', { class: 'ffb-page-learning-title' }, `本頁重點（已譯 ${summary.sourceCount} 段）`));
  if (keySentences.length) {
    container.appendChild(ffbEl('ul', { class: 'ffb-page-learning-sentences' },
      keySentences.map(sentence => ffbEl('li', null, sentence))));
  }
  if (vocabulary.length) {
    container.appendChild(ffbEl('div', { class: 'ffb-page-learning-vocab' },
      `生字：${vocabulary.map(({ word, count }) => `${word} ×${count}`).join('、')}`));
  }
}

function getPageTranslationStatusText(state, message = '') {
  if (message) return message;
  const done = Number(state?.done || 0);
  const total = Number(state?.total || 0);
  const errors = Number(state?.errors || 0);
  const progress = total ? `${done}/${total}` : '0/0';

  if (state?.stopping) {
    return [`正在停止 ${progress}`, errors ? `失敗 ${errors}` : ''].filter(Boolean).join('，');
  }
  if (state?.running) {
    return [`翻譯中 ${progress}`, errors ? `失敗 ${errors}` : ''].filter(Boolean).join('，');
  }
  if (state?.stopped) {
    return [`已停止 ${progress}`, errors ? `失敗 ${errors}` : ''].filter(Boolean).join('，');
  }
  if (state?.canContinue) {
    return `有新段落可翻譯，已完成 ${progress}`;
  }
  if (total && done >= total && !errors) {
    return `可見區域翻譯完成（${progress}）`;
  }
  if (total && errors) {
    return `已完成 ${progress}，失敗 ${errors}`;
  }
  return '待命';
}

function setPageTranslationMode(mode) {
  pageTranslationState.mode = ['bilingual', 'translation', 'original'].includes(mode) ? mode : 'bilingual';
  document.documentElement.classList.remove(
    'ffb-page-translation-mode-bilingual',
    'ffb-page-translation-mode-translation',
    'ffb-page-translation-mode-original'
  );
  document.documentElement.classList.add(`ffb-page-translation-mode-${pageTranslationState.mode}`);
}

function setPageTranslationDensity(density) {
  pageTranslationState.density = density === 'compact' ? 'compact' : 'comfortable';
  document.documentElement.classList.remove(
    'ffb-page-translation-density-comfortable',
    'ffb-page-translation-density-compact'
  );
  document.documentElement.classList.add(`ffb-page-translation-density-${pageTranslationState.density}`);
}

function hasCompletedPageTranslationItems(items = pageTranslationState.items) {
  return getCompletedPageTranslationItems(items).length > 0;
}

function getCompletedPageTranslationItems(items = pageTranslationState.items) {
  return (items || []).filter(item => String(item?.translatedText || '').trim());
}

function buildPageTranslationCopyText(format = 'translation', items = pageTranslationState.items) {
  const completedItems = getCompletedPageTranslationItems(items);
  if (!completedItems.length) return '';
  if (format === 'bilingual') {
    return completedItems.map(item => [
      `原文：${String(item.text || '').trim()}`,
      `譯文：${String(item.translatedText || '').trim()}`
    ].join('\n')).join('\n\n---\n\n');
  }
  return completedItems.map(item => String(item.translatedText || '').trim()).join('\n\n');
}

async function copyPageTranslationText(format, button) {
  const text = buildPageTranslationCopyText(format);
  if (!text) {
    updatePageTranslationPanel('沒有可複製的譯文');
    return;
  }

  const originalText = button?.textContent || '';
  try {
    await writePageTranslationClipboardText(text);
    if (button) {
      button.textContent = '✓';
      button.classList.add('ffb-page-copied');
      setTimeout(() => {
        button.textContent = originalText;
        button.classList.remove('ffb-page-copied');
      }, 1400);
    }
    updatePageTranslationPanel(format === 'bilingual' ? '已複製雙語對照' : '已複製譯文');
  } catch {
    updatePageTranslationPanel('複製失敗，請再試一次');
  }
}

async function writePageTranslationClipboardText(text) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }

  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.left = '-9999px';
  document.body.appendChild(textarea);
  textarea.select();
  const copied = document.execCommand?.('copy');
  textarea.remove();
  if (!copied) throw new Error('COPY_FAILED');
}

function stopPageTranslationBeta() {
  const wasRunning = pageTranslationState.running;
  pageTranslationState.stopped = true;
  pageTranslationState.autoContinue = false;
  pageTranslationState.stopping = wasRunning;
  pageTranslationState.running = false;
  cancelActivePageTranslationRequest();
  // 立即清掉未完成標記，停止後立刻重啟也能重新收集；不等待舊 port 的非同步回呼。
  pageTranslationState.items.filter(item => item.status === 'loading').forEach(clearCancelledPageTranslationItem);
  if (pageTranslationState.scrollTimer) clearTimeout(pageTranslationState.scrollTimer);
  pageTranslationState.canContinue = hasVisibleTranslatableBlocks();
  updatePageTranslationPanel();
  updateFloatingBallPageTranslationState?.(pageTranslationState);
}

function restorePageTranslationBeta() {
  pageTranslationState.stopped = true;
  pageTranslationState.stopping = false;
  pageTranslationState.running = false;
  cancelActivePageTranslationRequest();
  pageTranslationObserver?.disconnect();
  pageTranslationObserver = null;
  if (pageTranslationState.scrollTimer) clearTimeout(pageTranslationState.scrollTimer);
  document.querySelectorAll('.ffb-page-translation-block').forEach(node => node.remove());
  pageTranslationPairs.forEach(({ item }) => {
    if (item) clearCancelledPageTranslationItem(item);
  });
  document.querySelectorAll('.ffb-page-source-translated, .ffb-page-source-ready').forEach(node =>
    node.classList.remove('ffb-page-source-translated', 'ffb-page-source-ready'));
  document.documentElement.classList.remove(
    'ffb-page-translation-mode-bilingual',
    'ffb-page-translation-mode-translation',
    'ffb-page-translation-mode-original',
    'ffb-page-translation-density-comfortable',
    'ffb-page-translation-density-compact'
  );
  clearActivePageTranslationPair();
  pageTranslationPairs.clear();
  pageTranslationPanel?.remove();
  pageTranslationPanel = null;
  pageTranslationState = {
    running: false,
    stopped: false,
    stopping: false,
    activated: false,
    fullPage: false,
    autoContinue: false,
    canContinue: false,
    scrollBound: pageTranslationState.scrollBound,
    scrollTimer: null,
    selectionBound: pageTranslationState.selectionBound,
    activePairId: null,
    mode: 'bilingual',
    density: 'compact',
    items: [],
    embeddedSummary: null,
    embeddedTargets: null,
    usage: createPageTranslationUsageSummary(0),
    done: 0,
    errors: 0,
    total: 0
  };
  updateFloatingBallPageTranslationState?.(pageTranslationState);
}

function bindPageTranslationNavigationWatcher() {
  if (pageTranslationNavigationBound) return;
  pageTranslationNavigationBound = true;

  const originalPushState = history.pushState;
  const originalReplaceState = history.replaceState;
  history.pushState = function pushStateWithPageTranslationReset(...args) {
    const result = originalPushState.apply(this, args);
    schedulePageTranslationNavigationCheck();
    return result;
  };
  history.replaceState = function replaceStateWithPageTranslationReset(...args) {
    const result = originalReplaceState.apply(this, args);
    schedulePageTranslationNavigationCheck();
    return result;
  };
  window.addEventListener('popstate', schedulePageTranslationNavigationCheck);
  window.addEventListener('hashchange', schedulePageTranslationNavigationCheck);
}

function schedulePageTranslationNavigationCheck() {
  setTimeout(resetPageTranslationIfLocationChanged, 0);
}

function resetPageTranslationIfLocationChanged() {
  const nextKey = getPageTranslationLocationKey();
  if (nextKey === pageTranslationLocationKey) return;
  pageTranslationLocationKey = nextKey;
  if (!pageTranslationState.activated && !pageTranslationState.running && !pageTranslationPanel) {
    updateFloatingBallPageTranslationState?.(pageTranslationState);
    return;
  }
  restorePageTranslationBeta();
  pageTranslationLocationKey = nextKey;
}

function bindPageTranslationScrollWatcher() {
  if (pageTranslationState.scrollBound) return;
  pageTranslationState.scrollBound = true;
  // capture 也接住文章內部捲動容器，不只 window 的捲動。
  window.addEventListener('scroll', schedulePageTranslationAvailabilityCheck, { passive: true, capture: true });
  window.addEventListener('resize', schedulePageTranslationAvailabilityCheck, { passive: true });
}

function bindPageTranslationContentWatcher() {
  if (pageTranslationObserver) return;
  pageTranslationObserver = new MutationObserver(records => {
    const ownUi = '#gemini-ai-toolbar, #gemini-result-card, #fanfanba-floating, .ffb-page-translation-panel, .ffb-page-translation-block';
    const changed = new Set();
    let hasRemoval = false;
    for (const record of records) {
      const el = record.target.nodeType === Node.ELEMENT_NODE ? record.target : record.target.parentElement;
      if (!el || el.closest(ownUi)) continue;
      if (record.removedNodes.length) hasRemoval = true;
      if (record.type === 'characterData' || [...record.addedNodes, ...record.removedNodes].some(node =>
        node.nodeType === Node.TEXT_NODE || (node.nodeType === Node.ELEMENT_NODE && !node.matches(ownUi)))) {
        changed.add(el);
      }
    }
    if (!changed.size && !hasRemoval) return;

    const changedElements = [...changed];
    let invalidated = false;
    for (const { item, sourceEl, translationEl } of pageTranslationPairs.values()) {
      if (!item) continue;
      if (!sourceEl.isConnected || !translationEl.isConnected || sourceEl.nextElementSibling !== translationEl) {
        invalidatePageTranslationItem(item);
        invalidated = true;
      } else if (changedElements.some(el => sourceEl.contains(el)) && !hasCurrentPageTranslationSource(item)) {
        invalidated = true;
      }
    }
    if (invalidated) updatePageTranslationPanel();
    if (invalidated || changed.size) schedulePageTranslationAvailabilityCheck();
  });
  pageTranslationObserver.observe(document.body, { childList: true, characterData: true, subtree: true });
}

function schedulePageTranslationAvailabilityCheck() {
  if (!pageTranslationState.autoContinue || pageTranslationState.running || pageTranslationState.stopped) return;
  if (pageTranslationState.scrollTimer) clearTimeout(pageTranslationState.scrollTimer);
  pageTranslationState.scrollTimer = setTimeout(() => {
    pageTranslationState.scrollTimer = null;
    if (!pageTranslationState.autoContinue || pageTranslationState.running || pageTranslationState.stopped) return;
    const items = collectNextPageTranslationItems();
    pageTranslationState.canContinue = false;
    if (items.length) {
      pageTranslationState.running = true;
      runPageTranslationQueue();
    }
    updateFloatingBallPageTranslationState?.(pageTranslationState);
    updatePageTranslationPanel();
  }, 600);
}

function bindPageTranslationSourceEvents(sourceEl) {
  if (!sourceEl || sourceEl.dataset.ffbPairBound === '1') return;
  sourceEl.dataset.ffbPairBound = '1';
}

function bindPageTranslationBlockEvents(block) {
  if (!block || block.dataset.ffbBlockBound === '1') return;
  block.dataset.ffbBlockBound = '1';
  block.addEventListener('click', e => {
    const button = e.target.closest('[data-ffb-action]');
    if (!button) {
      setActivePageTranslationPair(block.dataset.ffbPairId);
      return;
    }
    e.stopPropagation();
    handlePageTranslationAction(button.dataset.ffbAction, block.dataset.ffbPairId, button);
  });
}

function bindPageTranslationSelectionWatcher() {
  if (pageTranslationState.selectionBound) return;
  pageTranslationState.selectionBound = true;
  document.addEventListener('selectionchange', handlePageTranslationSelectionChange);
  document.addEventListener('mousedown', e => {
    if (!e.target.closest('[data-ffb-pair-id], .ffb-page-translation-panel')) {
      clearActivePageTranslationPair();
    }
  }, true);
}

function handlePageTranslationSelectionChange() {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed) return;
  const pairEl = findPageTranslationPairElement(selection.anchorNode)
    || findPageTranslationPairElement(selection.focusNode);
  if (pairEl) setActivePageTranslationPair(pairEl.dataset.ffbPairId);
}

function findPageTranslationPairElement(target) {
  if (!target) return null;
  const node = target.nodeType === Node.ELEMENT_NODE ? target : target.parentElement;
  return node?.closest?.('[data-ffb-pair-id]') || null;
}

function setActivePageTranslationPair(pairId) {
  if (!pairId) return;
  const pair = pageTranslationPairs.get(pairId);
  if (!pair) return;
  if (!pair.sourceEl?.isConnected || !pair.translationEl?.isConnected) {
    if (pair.item) invalidatePageTranslationItem(pair.item);
    else pageTranslationPairs.delete(pairId);
    return;
  }
  pageTranslationState.activePairId = pairId;
  document.querySelectorAll('.ffb-pair-active').forEach(node => node.classList.remove('ffb-pair-active'));
  pair.sourceEl?.classList.add('ffb-pair-active');
  pair.translationEl?.classList.add('ffb-pair-active');
}

function clearActivePageTranslationPair() {
  pageTranslationState.activePairId = null;
  document.querySelectorAll('.ffb-pair-active').forEach(node => node.classList.remove('ffb-pair-active'));
}

function handlePageTranslationAction(action, pairId, button) {
  const pair = pageTranslationPairs.get(pairId);
  if (!pair) return;
  if (action === 'toggle-collapse') {
    togglePageTranslationCollapse(pair.translationEl, button);
  } else if (action === 'locate-source') {
    locatePageTranslationSource(pairId);
  }
}

function locatePageTranslationSource(pairId, options = {}) {
  const pairs = options.pairs || pageTranslationPairs;
  const state = options.state || pageTranslationState;
  const pair = pairs.get(pairId);
  if (!pair?.sourceEl?.isConnected || !pair?.translationEl?.isConnected) return false;

  if (state.mode === 'translation') {
    const setMode = options.setMode || setPageTranslationMode;
    setMode('bilingual');
  }

  const setActive = options.setActive || setActivePageTranslationPair;
  setActive(pairId);
  pair.sourceEl.scrollIntoView?.({
    behavior: options.behavior || 'smooth',
    block: 'center',
    inline: 'nearest'
  });
  if (typeof pageTranslationPanel !== 'undefined') updatePageTranslationPanel('已定位原文');
  return true;
}

function togglePageTranslationCollapse(block, button) {
  if (!block) return;
  const collapsed = block.classList.toggle('ffb-page-collapsed');
  if (!button) return;
  button.textContent = collapsed ? '⌄' : '⌃';
  button.title = collapsed ? '展開全文' : '收合譯文';
  button.setAttribute('aria-label', collapsed ? '展開全文' : '收合譯文');
}
