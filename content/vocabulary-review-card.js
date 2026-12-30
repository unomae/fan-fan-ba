'use strict';

// ── 單字本「複習」分頁：一次一張的複習卡 ─────────────────
// 由 floating-ball.js 的收藏面板呼叫；畫面一律用 ffbEl／textContent 建節點，不用 innerHTML。
// 資料只經既有的 reviewVocabularyEntry（VOCABULARY_STORE 訊息）寫回，不另存一份。

// 四級評分標籤共用 content/vocabulary.js 的 VOCABULARY_REVIEW_GRADES
function getVocabularyReviewGrades() {
  return typeof VOCABULARY_REVIEW_GRADES !== 'undefined'
    ? VOCABULARY_REVIEW_GRADES
    : [['again', '忘了'], ['hard', '吃力'], ['good', '記得'], ['easy', '很熟']];
}

// 正面例句：examples 第一句原文 → 來源段落 → 都沒有就不顯示
function getVocabularyReviewExample(item) {
  const example = Array.isArray(item?.examples) ? item.examples[0] : null;
  const fromExample = String(example?.src || example?.en || '').trim();
  if (fromExample) return fromExample;
  return String(item?.sources?.[0]?.context || '').trim();
}

// 例句裡出現單字的地方切成 <mark>，其餘一律是文字節點
function buildVocabularyReviewSentence(sentence, word) {
  const text = String(sentence || '');
  const needle = String(word || '').trim();
  if (!needle) return [text];
  // 小寫後長度不變才用不分大小寫比對，避免少數字元（如土耳其文 İ）讓索引錯位
  const lowered = text.toLowerCase();
  const caseless = lowered.length === text.length;
  const haystack = caseless ? lowered : text;
  const target = caseless ? needle.toLowerCase() : needle;
  const nodes = [];
  let cursor = 0;
  let index = haystack.indexOf(target);
  while (index !== -1) {
    if (index > cursor) nodes.push(text.slice(cursor, index));
    nodes.push(ffbEl('mark', { class: 'g-review-hit' }, text.slice(index, index + target.length)));
    cursor = index + target.length;
    index = haystack.indexOf(target, cursor);
  }
  if (cursor < text.length) nodes.push(text.slice(cursor));
  return nodes;
}

// 掛上一輪複習。queue 在進入時固定，評分後不重新排序插隊。
//   options.getWeakQueue()   → 目前「還不熟」的錯題佇列（完成畫面用）
//   options.onItemUpdated(x) → 寫回成功後通知面板更新記憶體中的清單
//   options.onShowAll()      → 切到單字本分頁
//   options.onLayoutChange() → 每次重繪後（翻面、換張、完成畫面）通知面板重新放進視窗
function mountVocabularyReviewSession(container, queue, options = {}) {
  const cards = Array.isArray(queue) ? queue.slice() : [];
  const state = { index: 0, flipped: false, busy: false };
  const root = ffbEl('div', { class: 'g-review' });
  ffbClear(container).appendChild(root);

  const focusInside = () => root.contains(document.activeElement);

  const render = ({ forceFocus = false } = {}) => {
    const keepFocus = forceFocus || focusInside();
    if (state.index >= cards.length) {
      renderDone();
    } else {
      renderCard(cards[state.index]);
    }
    if (keepFocus) (root.querySelector('.g-review-card') || root.querySelector('button'))?.focus();
    options.onLayoutChange?.();
  };

  const renderDone = () => {
    const weakQueue = options.getWeakQueue?.() || [];
    ffbClear(root).append(
      ffbEl('div', { class: 'g-review-done' }, [
        ffbEl('strong', { class: 'g-review-done-title' }, '今天複習完了'),
        ffbEl('div', { class: 'g-review-done-actions' }, [
          weakQueue.length > 0 && ffbEl('button', { class: 'g-review-weak', type: 'button' },
            `再看一次還不熟的 ${weakQueue.length} 個`),
          ffbEl('button', { class: 'g-review-show-all', type: 'button' }, '看全部單字')
        ])
      ])
    );
    root.querySelector('.g-review-weak')?.addEventListener('click', e => {
      e.stopPropagation();
      // 先記住焦點是否在複習區內，再重建 session，避免 ffbClear 清空 DOM 後焦點掉回 document.body
      const shouldFocus = focusInside();
      mountVocabularyReviewSession(container, options.getWeakQueue?.() || [], { ...options, autoFocus: shouldFocus });
    });
    bindShowAll();
  };

  const bindShowAll = () => {
    root.querySelector('.g-review-show-all')?.addEventListener('click', e => {
      e.stopPropagation();
      options.onShowAll?.();
    });
  };

  const renderCard = item => {
    const total = cards.length;
    const example = getVocabularyReviewExample(item);
    const translations = Array.isArray(item.translations) ? item.translations.slice(0, 3).join('；') : '';
    const exampleZh = String(item.examples?.[0]?.zh || '').trim();
    const intervals = state.flipped ? (previewVocabularyReviewIntervals?.(item) || {}) : {};

    const progressBar = ffbEl('span', { class: 'g-review-progress-bar' });
    progressBar.style.setProperty('width', `${Math.round((state.index / total) * 100)}%`, 'important');

    ffbClear(root).append(
      ffbEl('div', { class: 'g-review-progress-row' }, [
        ffbEl('span', { class: 'g-review-count' }, `${state.index + 1}／${total}`),
        ffbEl('div', {
          class: 'g-review-progress', role: 'progressbar', 'aria-label': '複習進度',
          'aria-valuemin': '0', 'aria-valuemax': String(total), 'aria-valuenow': String(state.index),
          'aria-valuetext': `第 ${state.index + 1} 張，共 ${total} 張`
        }, progressBar)
      ]),
      ffbEl('button', {
        class: state.flipped ? 'g-review-card g-review-flipped' : 'g-review-card',
        type: 'button',
        'aria-expanded': String(state.flipped),
        'aria-label': state.flipped ? `${item.word || ''}，已翻面，再按一次收起釋義` : `${item.word || ''}，按一下看釋義`
      }, [
        ffbEl('span', { class: 'g-review-word' }, item.word || ''),
        item.pos && ffbEl('span', { class: 'g-review-pos' }, item.pos),
        example && ffbEl('span', { class: 'g-review-example' }, buildVocabularyReviewSentence(example, item.word)),
        state.flipped
          ? ffbEl('span', { class: 'g-review-back' }, [
            translations && ffbEl('span', { class: 'g-review-meaning' }, translations),
            item.definition && ffbEl('span', { class: 'g-review-def' }, item.definition),
            exampleZh && ffbEl('span', { class: 'g-review-example-zh' }, exampleZh)
          ])
          : ffbEl('span', { class: 'g-review-hint' }, '點一下看釋義')
      ]),
      ...(state.flipped ? [ffbEl('div', { class: 'g-review-grades' }, getVocabularyReviewGrades().map(([grade, label], i) =>
        ffbEl('button', {
          class: 'g-review-grade', type: 'button',
          dataset: { vocabReview: item.id, reviewGrade: grade },
          title: intervals[grade] ? `${intervals[grade]} 天後再複習（快捷鍵 ${i + 1}）` : label
        }, [
          ffbEl('span', { class: 'g-review-grade-label' }, label),
          intervals[grade] && ffbEl('span', { class: 'g-review-grade-days' }, `${intervals[grade]} 天後`)
        ])))] : []),
      ffbEl('button', { class: 'g-review-show-all', type: 'button' }, '看全部單字')
    );

    root.querySelector('.g-review-card').addEventListener('click', e => {
      e.stopPropagation();
      toggleFlip();
    });
    root.querySelectorAll('.g-review-grade').forEach(button => {
      button.addEventListener('click', e => {
        e.stopPropagation();
        grade(button.dataset.reviewGrade);
      });
    });
    bindShowAll();
  };

  const toggleFlip = () => {
    if (state.busy || state.index >= cards.length) return;
    state.flipped = !state.flipped;
    render();
  };

  const grade = async value => {
    const item = cards[state.index];
    if (!item || !state.flipped || state.busy) return;
    state.busy = true;
    let updated;
    try {
      updated = await reviewVocabularyEntry?.(item.id, value);
    } catch {
      // 寫入失敗：留在同一張，按鈕短暫顯示失敗再恢復（同清單模式的做法）
      state.busy = false;
      const button = root.querySelector(`.g-review-grade[data-review-grade="${value}"]`);
      if (button) {
        button.textContent = '更新失敗';
        setTimeout(() => {
          if (button.isConnected) render();
        }, 1500);
      }
      return;
    }
    state.busy = false;
    // updated 為 null 代表這筆已不在單字本（例如在別處被刪掉），直接跳過、不卡在同一張
    if (updated) options.onItemUpdated?.(updated);
    state.index += 1;
    state.flipped = false;
    render();
  };

  // 焦點在複習區內才攔：空白鍵／Enter 翻面（焦點在其他按鈕上時交給按鈕本身），1–4 評分（翻面後才作用）
  root.addEventListener('keydown', e => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const onCard = e.target === root || e.target?.classList?.contains('g-review-card');
    if (e.key === ' ' || e.key === 'Spacebar' || e.key === 'Enter') {
      e.stopPropagation();
      if (!onCard) return;
      e.preventDefault();
      toggleFlip();
      return;
    }
    const index = ['1', '2', '3', '4'].indexOf(e.key);
    if (index === -1) return;
    e.stopPropagation();
    e.preventDefault();
    if (state.flipped) grade(getVocabularyReviewGrades()[index][0]);
  });
  // 同一組按鍵放開時也不往網頁傳；按鈕在空白鍵放開時才觸發 click，keydown 已翻面，這裡擋掉避免又翻回去
  root.addEventListener('keyup', e => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (![' ', 'Spacebar', 'Enter', '1', '2', '3', '4'].includes(e.key)) return;
    e.stopPropagation();
    if ((e.key === ' ' || e.key === 'Spacebar') && e.target?.classList?.contains('g-review-card')) e.preventDefault();
  });

  render({ forceFocus: Boolean(options.autoFocus) });
  return root;
}
