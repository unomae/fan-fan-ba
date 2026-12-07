// shortcuts.js — 快捷鍵指令清單、設定頁網址與讀取工具（popup／options／welcome 共用）
(function initFanFanBaShortcuts(global) {
  'use strict';

  const SHORTCUT_COMMANDS = ['translate-selection', 'toggle-page-translation'];
  const SHORTCUTS_PAGE_URL = 'chrome://extensions/shortcuts';

  // fallback 預設為空陣列；需要區分「讀不到 API」與「已讀到但未綁定」時可傳 fallback: null
  async function loadShortcuts({ fallback = [] } = {}) {
    try {
      if (typeof chrome?.commands?.getAll !== 'function') return fallback;
      const commands = await chrome.commands.getAll();
      return Array.isArray(commands) ? commands : fallback;
    } catch {
      return fallback;
    }
  }

  // chrome:// 頁面不能用一般連結開，須走 chrome.tabs.create
  function openShortcutsPage() {
    return chrome.tabs?.create?.({ url: SHORTCUTS_PAGE_URL });
  }

  const api = {
    SHORTCUT_COMMANDS,
    SHORTCUTS_PAGE_URL,
    loadShortcuts,
    openShortcutsPage
  };

  global.FanFanBaShortcuts = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
