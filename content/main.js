'use strict';

let lastSelectionPointerDown = null;
let contentSettingsReady = Promise.resolve();
let contentSitePolicyReady = Promise.resolve(false);

// ── 注入品牌字型（content script 無法用靜態 CSS @font-face，需動態取得 extension URL）
function injectBrandFont() {
  const url = chrome.runtime.getURL('fonts/jf-openhuninn-2.1.ttf');
  const style = document.createElement('style');
  style.textContent = `@font-face{font-family:'jf-openhuninn';src:url('${url}')format('truetype');font-display:block;}`;
  (document.head || document.documentElement).appendChild(style);
}

// ── 啟動 guard：敏感網域（登入 / 密碼管理）整支 content script 不啟用 ──
if (fanFanBaShouldActivate()) {
  injectBrandFont();

  // 事件監聽
  document.addEventListener('mouseup',   (e) => { onDragEnd(e); onMouseUp(e); });
  document.addEventListener('keyup',     onKeyUp);
  document.addEventListener('mousedown', onMouseDown);
  document.addEventListener('mousemove', onDragMove);

  window.addEventListener('beforeunload', () => {
    toolbar?.remove();
    resultCard?.remove();
    floatingBall?.remove();
    pageTranslationPanel?.remove();
    dragState = null;
    savedSel  = null;
  });

  initContentSettings();
  chrome.runtime.onMessage?.addListener(onExtensionTrigger);
}

// ── 快捷鍵／右鍵選單觸發（由 background 轉來）──────────
// 站點停用時一律不作用；沒有選取文字就什麼都不做（不跳錯誤、不彈 UI）。
function onExtensionTrigger(message, sender, sendResponse) {
  if (message?.type === 'FFB_POPUP_PAGE') {
    const popupUrl = chrome.runtime.getURL('popup.html');
    const extensionOrigin = chrome.runtime.getURL('').replace(/\/$/, '');
    // Chrome 136 以下的 tabs.sendMessage 不帶 sender.url（只帶 sender.id／origin）；
    // 有帶 url 時仍嚴格限定 popup.html，同時驗證 id 與 origin 屬於自家擴充功能
    const isPopupSender = sender?.id === chrome.runtime.id
      && (!sender?.url || sender.url === popupUrl)
      && (!sender?.origin || sender.origin === extensionOrigin);
    if (!isPopupSender || !fanFanBaIsTopFrame()) return false;
    contentSitePolicyReady.then(ready => {
      if (message.action === 'open-library') {
        if (!ready) { sendResponse(null); return; }
        Promise.resolve(openLibraryFromPopupMessage(message.tab))
          .then(sendResponse, error => {
            console.warn('[翻翻吧] 開啟單字本面板失敗', error);
            sendResponse({ ok: false, error: '無法開啟單字本面板' });
          });
        return;
      }
      sendResponse(ready && typeof handlePageTranslationPopupAction === 'function'
        ? handlePageTranslationPopupAction(message) : null);
    });
    return true;
  }
  if (!message || message.type !== 'FFB_TRIGGER') return false;
  if (fanFanBaPaused || !fanFanBaShouldActivate()) return false;
  if (message.trigger === 'translate-selection') {
    translateSelectionFromTrigger({ requireFocus: !!message.requireFocus });
  } else if (message.trigger === 'toggle-page-translation') {
    runPageTranslationTrigger({ toggle: true });
  } else if (message.trigger === 'start-page-translation') {
    runPageTranslationTrigger({ toggle: false });
  }
  return false;
}

// popup「複習／單字本」鈕：在這個分頁打開單字本面板。只接受 review／vocabulary 兩個分頁，
// 其他值一律當 vocabulary；網站已停用時不開面板（同全文翻譯對 paused 的回應方式）。
// 等待面板開啟完成才回傳結果，避免未預期例外被吞掉而誤關 popup。
async function openLibraryFromPopupMessage(requestedTab) {
  if (fanFanBaPaused) return { ok: false, paused: true };
  if (typeof showFloatingLibraryPanel !== 'function') return { ok: false };
  const tab = requestedTab === 'review' ? 'review' : 'vocabulary';
  try {
    await showFloatingLibraryPanel(tab);
    return { ok: true };
  } catch (error) {
    console.warn('[翻翻吧] 開啟單字本面板失敗', error);
    return { ok: false, error: '無法開啟單字本面板' };
  }
}

// 快捷鍵是廣播給每個 frame 的，只讓持有鍵盤焦點的那個處理；
// 焦點在子 frame 時，上層 frame 的 activeElement 是 iframe 本身，要讓給它。
function frameHasKeyboardFocus() {
  if (!document.hasFocus()) return false;
  const tag = document.activeElement?.tagName;
  return tag !== 'IFRAME' && tag !== 'FRAME';
}

function translateSelectionFromTrigger({ requireFocus = false } = {}) {
  if (requireFocus && !frameHasKeyboardFocus()) return false;
  // 只讀本 frame 自己的選取：子 frame 各自有 content script，會自己處理
  const selectionData = getWindowSelectionData() || getEditableSelectionData();
  if (!selectionData?.text) return false;
  savedSel = selectionData;
  cardModelOverride = null;
  showToolbar();
  triggerAction('translate');
  return true;
}

// 全文翻譯只在最上層 frame 載入（manifest 第二組 content script）
function runPageTranslationTrigger({ toggle }) {
  if (!fanFanBaIsTopFrame() || typeof startPageTranslationBeta !== 'function') return false;
  // 只看整頁翻譯是否開過：先用 Alt+T 翻單段時，切換快捷鍵應該翻整頁而不是還原
  const active = typeof pageTranslationState !== 'undefined' && pageTranslationState.fullPage;
  if (toggle && active) restorePageTranslationBeta();
  else startPageTranslationBeta();
  return true;
}

// ── 拖曳（rAF throttle）──────────────────────────────
function onDragMove(e) {
  if (!dragState || !resultCard || dragPending) return;
  dragPending = true;
  requestAnimationFrame(() => {
    if (dragState) {
      const dx      = e.clientX - dragState.startX;
      const dy      = e.clientY - dragState.startY;
      const margin  = 4;
      const cardW   = resultCard.offsetWidth  || 500;
      const cardH   = resultCard.offsetHeight || 200;
      const newLeft = Math.max(margin, Math.min(dragState.origLeft + dx, window.innerWidth  - cardW - margin));
      const newTop  = Math.max(margin, Math.min(dragState.origTop  + dy, window.innerHeight - cardH - margin));
      resultCard.style.left = `${newLeft}px`;
      resultCard.style.top  = `${newTop}px`;
    }
    dragPending = false;
  });
}

function onDragEnd() {
  if (!dragState) return;
  dragState = null;
  resultCard?.classList.remove('g-dragging');
  snapToEdgeIfNear();
}

function snapToEdgeIfNear() {
  if (!resultCard) return;
  const margin    = 4;
  const threshold = 28;
  const rect      = resultCard.getBoundingClientRect();
  let   left      = parseFloat(resultCard.style.left) || rect.left;
  let   top       = parseFloat(resultCard.style.top)  || rect.top;
  let   snapped   = false;

  if (rect.left   < threshold)                            { left = margin;                                   snapped = true; }
  else if (rect.right  > window.innerWidth  - threshold) { left = window.innerWidth  - rect.width  - margin; snapped = true; }
  if (rect.top    < threshold)                            { top  = margin;                                   snapped = true; }
  else if (rect.bottom > window.innerHeight - threshold) { top  = window.innerHeight - rect.height - margin; snapped = true; }

  if (snapped) {
    resultCard.classList.add('g-snapping');
    resultCard.style.left = `${left}px`;
    resultCard.style.top  = `${top}px`;
    setTimeout(() => resultCard?.classList.remove('g-snapping'), 220);
  }
}

// ── 選取偵測 ─────────────────────────────────────────
function onMouseUp(e) {
  if (fanFanBaPaused) return;
  if (isInOurUI(e.target)) return;
  if (obsidianSaving) return; // 存入 Obsidian 期間 tab 切換可能觸發合成事件
  const point = { clientX: e.clientX, clientY: e.clientY };
  const allowGoogleDocsFallback = isLikelySelectionDrag(point);
  setTimeout(() => checkSelection(point, { allowGoogleDocsFallback }), 20);
}

function onKeyUp(e) {
  if (fanFanBaPaused) return;
  if (isInOurUI(e.target)) return; // 在結果卡的原文輸入框移動游標，不能被當成新的選取
  if (['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(e.key)) {
    setTimeout(checkSelection, 20);
  }
}

function onMouseDown(e) {
  lastSelectionPointerDown = { clientX: e.clientX, clientY: e.clientY };
  if (isInOurUI(e.target)) return;
  globalThis.hideFloatingBallMenu?.();
  if (fanFanBaPaused) return;
  if (isPinned) {
    // 釘住時只收起工具列，結果卡保留
    hideToolbar();
    return;
  }
  hideAll();
}

function isInOurUI(el) {
  return (toolbar    && toolbar.contains(el))
      || (resultCard && resultCard.contains(el))
      || (floatingBall && floatingBall.contains(el))
      || (pageTranslationPanel && pageTranslationPanel.contains(el));
}

function checkSelection(point = null, options = {}) {
  const selectionData = getCurrentSelectionData(point);
  if (selectionData?.text) {
    try {
      savedSel = selectionData;
      cardModelOverride = null; // 新的選取＝新的一張卡，「僅本次」模型不沿用
      showToolbar();
    } catch { /* 跨 iframe 等情況靜默忽略 */ }
  } else if (options.allowGoogleDocsFallback && isGoogleDocsDocumentPage()) {
    savedSel = {
      text: '',
      range: null,
      point,
      pendingGoogleDocsSelection: true
    };
    showToolbar();
  } else {
    // pin 住時只收工具列，結果卡保留
    if (isPinned) hideToolbar();
    else          hideAll();
  }
}

function getCurrentSelectionData(point = null) {
  return getWindowSelectionData(point) || getEditableSelectionData(point) || getNestedFrameSelectionData(point);
}

function getWindowSelectionData(point = null) {
  return getWindowSelectionDataFromWindow(window, point);
}

function getEditableSelectionData(point = null) {
  return getEditableSelectionDataFromDocument(document, point);
}

function getEditableSelectionDataFromDocument(doc, point = null) {
  const el = doc?.activeElement;
  if (!el || isInOurUI(el)) return null;
  if (!isTextSelectionControl(el)) return null;
  const start = Number(el.selectionStart);
  const end = Number(el.selectionEnd);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start === end) return null;
  const text = String(el.value || '').slice(Math.min(start, end), Math.max(start, end)).trim();
  if (!text) return null;
  return {
    text,
    range: null,
    rect: getEditableSelectionFallbackRect(el, point),
    point
  };
}

function getEditableSelectionFallbackRect(el, point = null) {
  if (point && Number.isFinite(point.clientX) && Number.isFinite(point.clientY)) {
    return {
      left: point.clientX,
      right: point.clientX,
      top: point.clientY,
      bottom: point.clientY,
      width: 0,
      height: 0
    };
  }
  const rect = el.getBoundingClientRect?.();
  if (!rect) return null;
  return {
    left: rect.left,
    right: rect.right,
    top: rect.top,
    bottom: rect.bottom,
    width: rect.width,
    height: rect.height
  };
}

function getNestedFrameSelectionData(point = null) {
  const frames = getSelectionCandidateFrames();
  for (const frame of frames) {
    const data = getFrameSelectionData(frame, point);
    if (data) return data;
  }
  return null;
}

function getSelectionCandidateFrames() {
  const frames = [];
  const active = document.activeElement;
  if (active && ['IFRAME', 'FRAME'].includes(active.tagName)) frames.push(active);
  document
    .querySelectorAll('iframe.docs-texteventtarget-iframe, iframe[name*="docs-texteventtarget" i], iframe[id*="docs-texteventtarget" i]')
    .forEach(frame => {
      if (!frames.includes(frame)) frames.push(frame);
    });
  return frames;
}

function getFrameSelectionData(frame, point = null) {
  try {
    const frameWindow = frame.contentWindow;
    const frameDocument = frame.contentDocument || frameWindow?.document;
    const frameRect = frame.getBoundingClientRect();
    const childPoint = point && Number.isFinite(point.clientX) && Number.isFinite(point.clientY)
      ? { clientX: point.clientX - frameRect.left, clientY: point.clientY - frameRect.top }
      : null;
    const data = getWindowSelectionDataFromWindow(frameWindow, childPoint)
      || getEditableSelectionDataFromDocument(frameDocument, childPoint);
    if (!data) return null;
    const rect = data.rect || getRangeSelectionRect(data.range);
    data.range = null;
    if (rect) data.rect = offsetRect(rect, frameRect.left, frameRect.top);
    if (data.point) data.point = { clientX: data.point.clientX + frameRect.left, clientY: data.point.clientY + frameRect.top };
    return data;
  } catch {
    return null;
  }
}

function getWindowSelectionDataFromWindow(win, point = null) {
  const sel = win?.getSelection?.();
  const text = sel?.toString().trim();
  if (!text || !sel.rangeCount) return null;
  try {
    return {
      text,
      range: sel.getRangeAt(0).cloneRange(),
      point
    };
  } catch {
    return { text, range: null, point };
  }
}

function offsetRect(rect, leftOffset, topOffset) {
  return {
    left: rect.left + leftOffset,
    right: rect.right + leftOffset,
    top: rect.top + topOffset,
    bottom: rect.bottom + topOffset,
    width: rect.width,
    height: rect.height
  };
}

function getRangeSelectionRect(range) {
  if (!range) return null;
  const rects = Array.from(range.getClientRects?.() || []);
  const rect = rects.find(item => Number(item.width) > 0 || Number(item.height) > 0)
    || range.getBoundingClientRect?.();
  if (!rect) return null;
  return {
    left: rect.left,
    right: rect.right,
    top: rect.top,
    bottom: rect.bottom,
    width: rect.width,
    height: rect.height
  };
}

function isLikelySelectionDrag(point) {
  if (!point || !lastSelectionPointerDown) return false;
  return Math.max(
    Math.abs(point.clientX - lastSelectionPointerDown.clientX),
    Math.abs(point.clientY - lastSelectionPointerDown.clientY)
  ) >= 4;
}

function isGoogleDocsDocumentPage() {
  const loc = getCurrentLocationParts();
  return loc?.hostname === 'docs.google.com' && loc?.pathname?.startsWith('/document/');
}

function getCurrentLocationParts() {
  try {
    return {
      hostname: location.hostname || '',
      pathname: location.pathname || ''
    };
  } catch {
    return null;
  }
}

function hideAll() {
  hideToolbar();
  hideResultCard();
  globalThis.hideFloatingBallMenu?.();
}

// ── 觸發 AI 功能 ─────────────────────────────────────
// 回傳 JSON、依版面渲染的動作定義：自訂動作用目前執行的那份，長難句分析等內建動作用程式內建的定義；
// 其他內建動作回傳 null（照舊渲染純文字／字典卡）
function getStructuredAction(action) {
  if (action === 'custom') return activeCustomAction;
  return globalThis.FanFanBaCustomActions?.getStructuredBuiltinAction(action) || null;
}

// 自訂動作的入口：記下動作定義後走同一條 triggerAction（重試也會沿用這份定義）
function runCustomAction(customAction) {
  if (!customAction) return;
  activeCustomAction = customAction;
  triggerAction('custom');
}

function triggerAction(action) {
  if (!savedSel) return;
  if (action === 'custom' && !activeCustomAction) return;
  if (savedSel.pendingGoogleDocsSelection) {
    resolvePendingGoogleDocsSelection(action);
    return;
  }

  activeAction = action;
  const requestId = ++activeRequestId;
  cancelActiveStream();
  if (!isPinned) userDragged = false; // pin 住時保留位置

  toolbar?.querySelectorAll('.g-btn').forEach(b =>
    b.classList.toggle('g-active', action === 'custom'
      ? b.dataset.actionId === activeCustomAction.id
      : b.dataset.action === action)
  );

  if (!resultCard || !document.body.contains(resultCard)) resultCard = createResultCard();
  if (typeof setResultCardPanelMode === 'function') setResultCardPanelMode(false, resultCard);
  else resultCardPanelMode = false; // 寶石鈕的顯示由下方依動作決定
  setResultCardQueryMode(true);

  // 新請求時收合 Obsidian 面板與存入提示
  resultCard.querySelector('.g-obs-panel')?.classList.remove('g-obs-open');
  resultCard.querySelector('.g-obs-dropdown')?.classList.remove('g-obs-dd-open');
  hideAutoSaveToast(resultCard);

  setResultCardTag(resultCard.querySelector('.g-rc-tag'), action === 'custom' ? activeCustomAction.name : action);
  // 依版面渲染的動作只有 saveTo 為 obsidian 時才顯示寶石鈕；其他內建動作照舊
  const structuredAction = getStructuredAction(action);
  resultCard.querySelector('.g-save-obs')?.toggleAttribute('hidden', !!structuredAction && structuredAction.saveTo !== 'obsidian');
  ffbClear(resultCard.querySelector('.g-rc-body')).appendChild(ffbEl('div', { class: 'g-shimmer-wrap' }, [
    ffbEl('div', { class: 'g-shimmer-line' }),
    ffbEl('div', { class: 'g-shimmer-line' }),
    ffbEl('div', { class: 'g-shimmer-line' })
  ]));

  const toolbarRect = toolbar?.getBoundingClientRect?.();
  resultCardAnchorRect = toolbarRect && Number.isFinite(toolbarRect.bottom) ? {
    left: toolbarRect.left,
    right: toolbarRect.right,
    top: toolbarRect.top,
    bottom: toolbarRect.bottom,
    width: toolbarRect.width,
    height: toolbarRect.height
  } : null;
  hideToolbar();
  resultCard.classList.add('g-show');
  requestAnimationFrame(() => positionResultCard(resultCardAnchorRect));

  if (!chrome.runtime?.id) {
    setError('擴充功能已更新，請重新整理頁面（F5）');
    return;
  }

  // T5：金融 / 醫療等高敏站點照常翻譯，但不擷取周邊上下文外送（避免鄰近餘額 /
  // 帳號 / 病歷等文字一併進第三方 provider）。其餘站點維持原本的上下文擷取。
  const context   = fanFanBaShouldOmitPageContext(fanFanBaCurrentHostname())
    ? ''
    : extractContext(savedSel.text, savedSel.range);
  const pageTitle = document.title;
  syncResultCardModelSelect?.(resultCard);
  const cacheKey  = FanFanBaModels.buildCacheKey({
    action,
    text: savedSel.text,
    model: getEffectiveModel(action, savedSel.text),
    targetLanguage,
    explanationLanguage,
    context,
    pageTitle
  });

  // 自訂動作不走快取（動作內容可能被編輯過），一律串流
  if (action === 'custom') {
    startStreaming(action, savedSel.text, context, pageTitle, null, requestId);
    return;
  }

  // 快取命中：直接渲染並更新 LRU 順序，不發 API 請求
  if (responseCache.has(cacheKey)) {
    const cached = getResponseCache(cacheKey);
    renderResult(action, cached, savedSel.text);
    requestAnimationFrame(() => positionResultCard(resultCardAnchorRect));
    return;
  }

  // 字典模式（translate + 短文字）需要完整 JSON，不能 streaming
  const isDict = action === 'translate' && savedSel.text.length <= 20;

  if (isDict) {
    sendNonStreaming(action, savedSel.text, context, pageTitle, cacheKey, requestId);
  } else {
    startStreaming(action, savedSel.text, context, pageTitle, cacheKey, requestId);
  }
}

async function resolvePendingGoogleDocsSelection(action) {
  const pendingSel = savedSel;
  const text = await readGoogleDocsSelectionFromCopyEvent();
  if (!text) {
    if (!resultCard || !document.body.contains(resultCard)) resultCard = createResultCard();
    activeAction = action;
    resultCard.querySelector('.g-rc-tag').textContent = 'Google Docs';
    resultCard.classList.add('g-show');
    hideToolbar();
    requestAnimationFrame(() => positionResultCard(pendingSel?.rect || pendingSel?.point || null));
    setError('Google Docs 沒有提供可讀取的選取文字。請確認已拖曳選取文字後再按一次，或先用 Ctrl+C 複製選取文字。');
    return;
  }
  savedSel = {
    text,
    range: null,
    rect: pendingSel?.rect || null,
    point: pendingSel?.point || null
  };
  triggerAction(action);
}

function readGoogleDocsSelectionFromCopyEvent() {
  return new Promise(resolve => {
    let resolved = false;
    let captured = '';
    const finish = value => {
      if (resolved) return;
      resolved = true;
      document.removeEventListener('copy', onCopy, false);
      resolve(String(value || '').trim());
    };
    const onCopy = event => {
      captured = event.clipboardData?.getData('text/plain') || captured;
      setTimeout(() => finish(event.clipboardData?.getData('text/plain') || captured), 0);
    };

    document.addEventListener('copy', onCopy, false);
    try {
      const copied = document.execCommand?.('copy');
      if (!copied) setTimeout(() => finish(captured), 60);
      else setTimeout(() => finish(captured), 160);
    } catch {
      finish('');
    }
  });
}

function getResponseCache(key) {
  if (!responseCache.has(key)) return undefined;
  const value = responseCache.get(key);
  responseCache.delete(key);
  responseCache.set(key, value);
  return value;
}

function setResponseCache(key, value) {
  if (!key) return;
  if (responseCache.has(key)) responseCache.delete(key);
  responseCache.set(key, value);
  while (responseCache.size > RESPONSE_CACHE_MAX_SIZE) {
    const oldestKey = responseCache.keys().next().value;
    responseCache.delete(oldestKey);
  }
}

function cancelActiveStream() {
  if (!activeStreamPort) return;
  try { activeStreamPort.disconnect(); } catch {}
  activeStreamPort = null;
}

// ── Non-streaming（字典模式）─────────────────────────
function sendNonStreaming(action, selectedText, context, pageTitle, cacheKey, requestId) {
  try {
    chrome.runtime.sendMessage(
      { type: 'GEMINI_REQUEST', action, selectedText, context, pageTitle, model: getFeatureModel(action, selectedText), modelOverride: cardModelOverride || '', targetLanguage, explanationLanguage, browserLanguage: navigator.language || '' },
      response => {
        if (requestId !== activeRequestId) return;
        if (chrome.runtime.lastError) {
          const msg = chrome.runtime.lastError.message || '';
          // 擴充功能失效需重整頁面，不提供重試；其他連線錯誤可重試
          if (msg.includes('context invalidated')) {
            setError('擴充功能已更新，請重新整理頁面（F5）');
          } else {
            setError('連線失敗，請重試', () => triggerAction(activeAction));
          }
          return;
        }
        if (!response)        { setError('無回應，請重試', () => triggerAction(activeAction)); return; }
        if (response.error) {
          setError(response.error, () => triggerAction(activeAction));
          return;
        }
        setResponseCache(cacheKey, response.result);
        renderResult(action, response.result, selectedText);
        if (response.notice) showResultNotice(response.notice);
        // 用箭頭函式傳入 anchorRect，否則 rAF 會把 timestamp 當 anchorRect → 掉進選字置中分支（卡片亂跑）
        requestAnimationFrame(() => positionResultCard(resultCardAnchorRect));
      }
    );
  } catch {
    setError('擴充功能已更新，請重新整理頁面（F5）');
  }
}

// ── Streaming（翻譯段落 / 解釋 / 優化）──────────────
function startStreaming(action, selectedText, context, pageTitle, cacheKey, requestId) {
  let port;
  try {
    port = chrome.runtime.connect({ name: 'ai-stream' });
  } catch {
    setError('擴充功能已更新，請重新整理頁面（F5）');
    return;
  }
  activeStreamPort = port;
  let   accumulated = '';
  const body        = resultCard?.querySelector('.g-rc-body');
  let   portDone    = false;
  let   streamNotice = '';
  let   streamContainer = null;
  let   streamTailTextNode = null;
  let   lastStructuredSignature = null;

  const ensurePlainStreamContainer = () => {
    if (!body) return null;
    if (streamContainer && body.contains(streamContainer)) return streamContainer;
    streamContainer = ffbEl('div', { class: 'g-text-body g-streaming' });
    streamTailTextNode = null;
    ffbClear(body).append(
      ...(streamNotice ? [ffbEl('div', { class: 'g-provider-notice' }, streamNotice)] : []),
      streamContainer
    );
    return streamContainer;
  };

  const appendPlainStreamChunk = (chunk) => {
    const container = ensurePlainStreamContainer();
    if (!container) return;
    // 若跨 chunk 邊界出現 ===DEEP===，以完整重建確保分隔線正確
    const seam = accumulated.slice(Math.max(0, accumulated.length - chunk.length - 10));
    if (seam.includes('===DEEP===')) {
      ffbClear(container).append(...buildStreamingText(accumulated).filter(Boolean));
      const last = container.lastChild;
      streamTailTextNode = last && last.nodeType === Node.TEXT_NODE ? last : null;
      return;
    }
    if (!chunk.includes('\n')) {
      if (streamTailTextNode) {
        streamTailTextNode.data += chunk;
      } else {
        streamTailTextNode = ffbText(chunk);
        container.appendChild(streamTailTextNode);
      }
      return;
    }
    const parts = chunk.split('\n');
    parts.forEach((part, index) => {
      if (index > 0) {
        container.appendChild(ffbEl('br'));
        streamTailTextNode = null;
      }
      if (!part) return;
      if (streamTailTextNode) {
        streamTailTextNode.data += part;
      } else {
        streamTailTextNode = ffbText(part);
        container.appendChild(streamTailTextNode);
      }
    });
  };

  port.onMessage.addListener(msg => {
    if (requestId !== activeRequestId || (msg.requestId && String(msg.requestId) !== String(requestId))) return;
    if (msg.status) {
      streamNotice = msg.status;
      if (body && !accumulated) ffbClear(body).appendChild(ffbEl('div', { class: 'g-provider-notice' }, streamNotice));
      return;
    }
    if (msg.error) {
      setError(msg.error, () => triggerAction(activeAction)); // streaming 錯誤可重試
      if (activeStreamPort === port) activeStreamPort = null;
      port.disconnect();
      return;
    }
    if (msg.done) {
      portDone = true;
      // Stream 完成：交由 renderResult 做結構化渲染
      renderResult(action, accumulated, selectedText);
      if (streamNotice) showResultNotice(streamNotice);
      if (cacheKey) setResponseCache(cacheKey, accumulated);
      // 同上：箭頭函式傳 anchorRect，避免 rAF timestamp 觸發選字置中分支
      requestAnimationFrame(() => positionResultCard(resultCardAnchorRect));
      if (activeStreamPort === port) activeStreamPort = null;
      port.disconnect();
      return;
    }
    if (msg.chunk) {
      accumulated += msg.chunk;
      // 依版面渲染的動作：只顯示已完整收到的欄位，其餘顯示骨架；僅在已完成欄位有變化時重畫 DOM
      const structuredAction = getStructuredAction(action);
      if (body && structuredAction) {
        const partial = readCompletedCustomFields(accumulated, structuredAction.fields);
        const signature = `${streamNotice}\n${JSON.stringify(partial)}`;
        if (signature !== lastStructuredSignature) {
          lastStructuredSignature = signature;
          ffbClear(body).append(
            ...(streamNotice ? [ffbEl('div', { class: 'g-provider-notice' }, streamNotice)] : []),
            buildCustomActionContent(structuredAction, partial, { selectedText, pending: true })
          );
        }
      // 串流進行中：增量追加純文字節點，避免每個 token 重建整塊 DOM
      } else if (body) {
        appendPlainStreamChunk(msg.chunk);
      }
    }
  });

  port.onDisconnect.addListener(() => {
    if (activeStreamPort === port) activeStreamPort = null;
    // port 意外斷線（擴充功能更新等）且串流尚未完成
    if (!portDone && chrome.runtime.lastError) {
      setError('連線中斷，請重試', () => triggerAction(activeAction));
    }
  });

  // 自訂動作只多帶動作定義；刻意不送網址（{{pageUrl}} 在 background 會替換成空白）
  try {
    port.postMessage({
      requestId, action, selectedText, context, pageTitle,
      ...(action === 'custom' ? { customAction: activeCustomAction } : {}),
      model: getFeatureModel(action, selectedText),
      modelOverride: cardModelOverride || '', targetLanguage, explanationLanguage, browserLanguage: navigator.language || ''
    });
  } catch {
    if (activeStreamPort === port) activeStreamPort = null;
    setError('擴充功能已更新，請重新整理頁面（F5）');
  }
}

// 串流中的暫時顯示：純文字，換行 → <br>，DEEP 標記 → 分隔線
function buildStreamingText(text) {
  return text.split('===DEEP===').flatMap((part, partIndex) => [
    partIndex > 0 && ffbEl('hr', { class: 'g-deep-divider' }),
    ...part.split('\n').flatMap((line, lineIndex) => [lineIndex > 0 && ffbEl('br'), line || null])
  ]);
}

// 工具列依動作清單顯示（設定頁與「⋯」選單都會改這份清單）
function loadToolbarActionList() {
  globalThis.FanFanBaCustomActions?.loadActionList()
    ?.then(list => setToolbarActionList(list))
    .catch(() => {});
}

// 這次請求的功能模型（''＝跟隨主模型）。卡內「僅本次」另外放 modelOverride，
// background 依 modelOverride > model > 主模型 的順序選用
function getFeatureModel(action, selectedText = '') {
  return globalThis.FanFanBaCustomActions?.resolveFeatureModel(
    { action, customAction: action === 'custom' ? activeCustomAction : null, selectedText },
    { actionList: toolbarActionList, dictionaryModel }
  ) || '';
}

// 實際會用的模型：快取 key 用
function getEffectiveModel(action, selectedText = '') {
  return cardModelOverride || getFeatureModel(action, selectedText) || activeModel;
}

function applyPageTranslationModel() {
  globalThis.setPageTranslationModel?.(pageTranslationModelSetting || activeModel);
}

function initContentSettings() {
  contentSettingsReady = chrome.storage.sync.get({ model: FanFanBaModels.DEFAULT_MODEL, pageTranslationModel: '', dictionaryModel: '', targetLanguage: 'zh-TW', explanationLanguage: 'target', ttsLanguageMode: 'auto' })
    .then(settings => {
      activeModel = FanFanBaModels.normalizeModel(settings.model);
      pageTranslationModelSetting = settings.pageTranslationModel || '';
      dictionaryModel = settings.dictionaryModel || '';
      applyPageTranslationModel();
      targetLanguage = FanFanBaModels.normalizeLanguage(settings.targetLanguage, 'zh-TW');
      explanationLanguage = FanFanBaModels.normalizeExplanationLanguage(settings.explanationLanguage, 'target');
      ttsLanguageMode = FanFanBaModels.normalizeTtsLanguageMode(settings.ttsLanguageMode, 'auto');
    })
    .catch(() => {});

  contentSitePolicyReady = chrome.storage.local.get(getPauseStorageKey())
    .then(data => {
      fanFanBaPaused = !!data[getPauseStorageKey()];
      globalThis.updateFloatingBallPausedState?.();
      return true;
    })
    .catch(() => false);

  loadToolbarActionList();

  chrome.storage.onChanged?.addListener((changes, area) => {
    const actionsApi = globalThis.FanFanBaCustomActions;
    if (area === 'local' && actionsApi && changes[actionsApi.STORAGE_KEY]) {
      setToolbarActionList(actionsApi.normalizeActionList(changes[actionsApi.STORAGE_KEY].newValue));
    }
    // 快取 key 不含術語表與自訂端點設定，這幾項一改就清掉，免得同一段文字拿到舊譯法或舊端點的結果
    if ((area === 'local' && changes.glossary) || (area === 'sync' && (changes.customApiBase || changes.customModelName))) {
      responseCache.clear();
    }
    if (area === 'sync') {
      if (changes.model) {
        activeModel = FanFanBaModels.normalizeModel(changes.model.newValue);
        syncResultCardModelSelect?.();
      }
      // 全文翻譯設成「跟隨主模型」才跟著主模型變；指定了模型就維持指定的那個
      if (changes.pageTranslationModel) pageTranslationModelSetting = changes.pageTranslationModel.newValue || '';
      if (changes.model || changes.pageTranslationModel) applyPageTranslationModel();
      if (changes.dictionaryModel) dictionaryModel = changes.dictionaryModel.newValue || '';
      if (changes.targetLanguage) targetLanguage = FanFanBaModels.normalizeLanguage(changes.targetLanguage.newValue, 'zh-TW');
      if (changes.explanationLanguage) explanationLanguage = FanFanBaModels.normalizeExplanationLanguage(changes.explanationLanguage.newValue, 'target');
      if (changes.ttsLanguageMode) ttsLanguageMode = FanFanBaModels.normalizeTtsLanguageMode(changes.ttsLanguageMode.newValue, 'auto');
      if (changes.vocabularyHighlightMode) setVocabularyHighlightMode?.(changes.vocabularyHighlightMode.newValue);
    }
    if (area === 'local' && changes[getPauseStorageKey()]) {
      fanFanBaPaused = !!changes[getPauseStorageKey()].newValue;
      globalThis.updateFloatingBallPausedState?.();
      if (fanFanBaPaused) hideAll();
    }
  });
}
