const CloudSync = require('../cloud-sync');

describe('Options module', () => {
  beforeAll(() => {
    document.body.innerHTML = `
      <input id="apiKey" />
      <input id="groqApiKey" />
      <input id="openrouterApiKey" />
      <select id="model"></select>
      <select id="pageTranslationModel"></select>
      <select id="vocabularyHighlightMode"></select>
      <input id="obsidianVault" />
      <input id="ttsApiKey" />
      <input id="obsidianDefaultFolder" />
      <button id="btnExportSettings"></button>
      <input id="includeSecretsExport" type="checkbox" />
      <input id="backupPassword" type="password" />
      <button id="btnImportSettings"></button>
      <input id="settingsImportFile" type="file" />
      <input id="cloudWebAuthClientId" />
      <button id="btnCloudSaveWebAuthClientId"></button>
      <button id="btnCloudSignIn"></button>
      <button id="btnCloudUpload"></button>
      <button id="btnCloudDownload"></button>
      <button id="btnCloudSignOut"></button>
      <p id="cloudSyncStatus"></p>
      <button id="toggleVis"></button>
      <button id="toggleGroqVis"></button>
      <button id="toggleOrVis"></button>
      <button id="toggleTtsVis"></button>
      <span id="eye-show"></span>
      <span id="eye-hide"></span>
      <span id="groq-eye-show"></span>
      <span id="groq-eye-hide"></span>
      <span id="or-eye-show"></span>
      <span id="or-eye-hide"></span>
      <span id="tts-eye-show"></span>
      <span id="tts-eye-hide"></span>
      <button id="btnSave"></button>
      <button id="btnTest"></button>
      <div id="status"></div>
      <button id="btnExportVocabulary"></button>
      <button id="btnExportVocabularyCsv"></button>
      <button id="btnImportVocabulary"></button>
      <input id="vocabularyImportFile" type="file" />
      <div id="vocabularyBackupStatus"></div>
      <div id="vocabularyBackupReminder"></div>
      <div id="vocabularySnapshotActions"></div>
      <p id="vocabularySnapshotNote"></p>
    `;
    global.optionsModule = require('../options');
  });

  beforeEach(async () => {
    jest.useFakeTimers();
    document.getElementById('cloudWebAuthClientId').value = '';
    await CloudSync.setWebAuthClientId('');
    chrome.storage.local.get.mockResolvedValue({});
    chrome.storage.sync.get.mockResolvedValue({});
    chrome.storage.sync.set.mockClear();
    chrome.storage.sync.remove.mockClear();
    chrome.storage.local.set.mockClear();
    chrome.storage.local.remove.mockClear();
    chrome.runtime.getManifest.mockReturnValue({
      version: '1.8.6',
      oauth2: {
        client_id: 'REPLACE_WITH_GOOGLE_OAUTH_CLIENT_ID.apps.googleusercontent.com',
        scopes: ['https://www.googleapis.com/auth/drive.appdata']
      }
    });
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  describe('showStatus', () => {
    it('should set error class and message', () => {
      global.optionsModule.showStatus('err', 'An error occurred');
      const el = document.getElementById('status');
      expect(el.className).toBe('err');
      expect(el.textContent).toBe('An error occurred');
    });

    it('should clear ok message after 3 seconds', () => {
      global.optionsModule.showStatus('ok', 'Success');
      const el = document.getElementById('status');
      expect(el.className).toBe('ok');

      jest.advanceTimersByTime(3000);
      expect(el.className).toBe('');
    });

  });

  describe('vocabulary backup startup', () => {
    // QA-P2-002 回歸：initVocabularyBackup() 若在 LAST_VOCAB_BACKUP_KEY 宣告前跑，
    // 會在 TDZ 炸掉，提醒欄位就永遠是空字串（開 options 頁噴 uncaught error）
    it('renders the backup staleness reminder on startup', () => {
      expect(document.getElementById('vocabularyBackupReminder').textContent)
        .toBe('尚未匯出過單字本備份，建議定期匯出 JSON 以免資料遺失。');
    });
  });

  describe('settings backup', () => {
    it('exports whitelisted settings without secrets by default', async () => {
      chrome.storage.sync.get.mockResolvedValueOnce({
        model: 'groq:meta-llama/llama-4-scout-17b-16e-instruct',
        targetLanguage: 'zh-TW',
        obsidianDefaultFolder: '30_Knowledge/my-notes/languages/vocabulary',
        unrelated: 'ignored'
      });

      const payload = await global.optionsModule.buildSettingsBackupPayload(false);

      expect(payload.app).toBe('fan-fan-ba');
      expect(payload.schemaVersion).toBe(1);
      expect(payload.settings).toEqual({
        model: 'groq:meta-llama/llama-4-scout-17b-16e-instruct',
        targetLanguage: 'zh-TW',
        obsidianDefaultFolder: '30_Knowledge/my-notes/languages/vocabulary'
      });
      expect(payload.secrets).toBeUndefined();
    });

    it('normalizes imported settings and drops unsupported fields', () => {
      const settings = global.optionsModule.normalizeImportedSettings({
        model: 'openrouter/free',
        targetLanguage: 'xx',
        explanationLanguage: 'en',
        ttsLanguageMode: 'invalid',
        vocabularyHighlightMode: 'auto',
        obsidianVault: '  0xKAKA-のう  ',
        unsupported: 'ignored'
      });

      expect(settings).toEqual({
        model: 'openrouter:google/gemma-4-31b-it:free',
        targetLanguage: 'zh-TW',
        explanationLanguage: 'en',
        ttsLanguageMode: 'auto',
        vocabularyHighlightMode: 'auto',
        obsidianVault: '0xKAKA-のう'
      });
    });

    // 全文翻譯「跟隨主模型」存成空字串；匯入時若被正規化成預設模型，主模型不是 Groq 的人會被改成固定 Groq
    it('匯入時全文翻譯「跟隨主模型」（空字串）保留，指定的舊 id 照常遷移', () => {
      const follow = global.optionsModule.normalizeImportedSettings({ model: 'gemini-3.8-flash', pageTranslationModel: '' });
      expect(follow.pageTranslationModel).toBe('');
      const legacy = global.optionsModule.normalizeImportedSettings({ pageTranslationModel: 'openrouter/free' });
      expect(legacy.pageTranslationModel).toBe('openrouter:google/gemma-4-31b-it:free');
    });

    it('exports API keys as encrypted secrets when a backup password is provided', async () => {
      chrome.storage.sync.get.mockResolvedValueOnce({ model: 'gemini-3.8-flash' });
      chrome.storage.local.get.mockResolvedValueOnce({
        groqApiKey: 'gsk-test',
        openrouterApiKey: ''
      });

      const payload = await global.optionsModule.buildSettingsBackupPayload(true, {
        password: 'safe-passphrase'
      });

      expect(payload.secrets).toBeUndefined();
      expect(payload.secretsEncrypted).toEqual(expect.objectContaining({
        version: 1,
        algorithm: 'AES-GCM',
        kdf: 'PBKDF2-SHA-256',
        data: expect.any(String)
      }));

      const decrypted = await global.optionsModule.decryptBackupSecrets(payload.secretsEncrypted, 'safe-passphrase');
      expect(decrypted).toEqual({ groqApiKey: 'gsk-test' });
    });

    it('requires a password before exporting API keys', async () => {
      chrome.storage.sync.get.mockResolvedValueOnce({});
      chrome.storage.local.get.mockResolvedValueOnce({ groqApiKey: 'gsk-test' });

      await expect(global.optionsModule.buildSettingsBackupPayload(true, {
        password: 'short'
      })).rejects.toThrow('API Key 備份密碼至少需要 8 個字元');
    });

    it('imports encrypted API keys from a backup file', async () => {
      chrome.storage.sync.set.mockResolvedValueOnce();
      chrome.storage.local.set.mockResolvedValueOnce();
      chrome.storage.sync.remove.mockResolvedValueOnce();
      const encrypted = await global.optionsModule.encryptBackupSecrets({
        groqApiKey: 'gsk-test',
        openrouterApiKey: ''
      }, 'safe-passphrase');
      const file = {
        text: jest.fn().mockResolvedValue(JSON.stringify({
          app: 'fan-fan-ba',
          schemaVersion: 1,
          settings: {
            model: 'gemini-3.8-flash'
          },
          secretsEncrypted: encrypted
        }))
      };

      const result = await global.optionsModule.importSettingsBackupFile(file, {
        password: 'safe-passphrase'
      });

      expect(chrome.storage.sync.set).toHaveBeenCalledWith({ model: 'gemini-3.8-flash' });
      expect(chrome.storage.local.set).toHaveBeenCalledWith({ groqApiKey: 'gsk-test' });
      expect(result).toEqual({ settingsCount: 1, secretsCount: 1 });
    });

    it('rejects encrypted API key backups with a wrong password', async () => {
      const encrypted = await global.optionsModule.encryptBackupSecrets({
        groqApiKey: 'gsk-test'
      }, 'safe-passphrase');
      const file = {
        text: jest.fn().mockResolvedValue(JSON.stringify({
          app: 'fan-fan-ba',
          schemaVersion: 1,
          settings: {},
          secretsEncrypted: encrypted
        }))
      };

      await expect(global.optionsModule.importSettingsBackupFile(file, {
        password: 'wrong-password'
      })).rejects.toThrow('API Key 備份密碼不正確或檔案已損壞');
    });

    it('imports legacy plaintext API keys from a backup file', async () => {
      chrome.storage.sync.set.mockResolvedValueOnce();
      chrome.storage.local.set.mockResolvedValueOnce();
      chrome.storage.sync.remove.mockResolvedValueOnce();
      const file = {
        text: jest.fn().mockResolvedValue(JSON.stringify({
          app: 'fan-fan-ba',
          schemaVersion: 1,
          settings: {
            model: 'gemini-3.8-flash',
            obsidianDefaultFolder: '30_Knowledge/my-notes/languages/vocabulary'
          },
          secrets: {
            groqApiKey: 'gsk-test',
            openrouterApiKey: ''
          }
        }))
      };

      const result = await global.optionsModule.importSettingsBackupFile(file);

      expect(chrome.storage.sync.set).toHaveBeenCalledWith({
        model: 'gemini-3.8-flash',
        obsidianDefaultFolder: '30_Knowledge/my-notes/languages/vocabulary'
      });
      expect(chrome.storage.local.set).toHaveBeenCalledWith({ groqApiKey: 'gsk-test' });
      expect(result).toEqual({ settingsCount: 2, secretsCount: 1, legacyPlainSecrets: true });
      expect(global.optionsModule.formatImportSettingsStatus(result)).toBe('✓ 設定檔已匯入：2 個設定、1 個 API Key。這是舊版未加密的備份，建議重新匯出成加密備份');
    });

    it('asks for confirmation before exporting API keys', () => {
      const originalConfirm = window.confirm;
      window.confirm = jest.fn(() => false);

      expect(global.optionsModule.confirmSecretsExport()).toBe(false);
      expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('密碼加密'));

      window.confirm = originalConfirm;
    });
  });

  // QA（2026-08-13，MANUAL-QA.md §5）發現：清空目前模型的 key 欄位按儲存會被必填驗證擋下，
  // UI 永遠清不掉金鑰（當時只能直接刪 storage）。契約＝空欄位＋confirm 確認 → 移除；取消 → 維持必填錯誤。
  describe('API Key 移除（清空欄位＋確認）', () => {
    const GROQ_MODEL = 'groq:openai/gpt-oss-120b';

    const saveCurrentSettings = async () => {
      global.optionsModule.renderModelSelect();
      document.getElementById('model').value = GROQ_MODEL;
      document.getElementById('btnSave').click();
      // 儲存前會先讀已存金鑰，多一段非同步，要沖久一點才看得到結果
      await flushPromises(24);
    };

    // 「移除」的前提是之前真的存過這家金鑰
    beforeEach(async () => {
      chrome.storage.local.get.mockResolvedValue({ groqApiKey: 'gsk_dummy_saved' });
      // 先載入已存的金鑰再清空，避免把其他頁新存的值當成使用者主動移除。
      await global.optionsModule.loadSettings();
      document.getElementById('groqApiKey').value = '';
    });

    afterEach(() => {
      document.getElementById('groqApiKey').value = '';
    });

    // 2026-11-07 Mac 實機重現：沒存過金鑰也會問「要移除已儲存的金鑰嗎」，按取消就連 Obsidian 等無關設定都存不了
    it('沒存過這家金鑰＋空欄位 → 不跳確認、照常儲存，狀態列不說已移除', async () => {
      const originalConfirm = window.confirm;
      window.confirm = jest.fn(() => false);
      chrome.storage.local.get.mockResolvedValue({});
      await global.optionsModule.loadSettings();
      document.getElementById('obsidianVault').value = 'Notes';
      chrome.storage.sync.set.mockClear();

      try {
        document.getElementById('status').textContent = '';
        await saveCurrentSettings();

        expect(window.confirm).not.toHaveBeenCalled();
        expect(chrome.storage.sync.set).toHaveBeenCalled();
        expect(document.getElementById('status').className).toBe('ok');
        expect(document.getElementById('status').textContent).toContain('設定已儲存');
        expect(document.getElementById('status').textContent).not.toContain('已移除');
      } finally {
        window.confirm = originalConfirm;
      }
    });

    it('空欄位＋confirm 確認 → 寫入空值移除金鑰，狀態列明說已移除', async () => {
      const originalConfirm = window.confirm;
      window.confirm = jest.fn(() => true);

      try {
        await saveCurrentSettings();

        expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('移除'));
        expect(chrome.storage.local.set).toHaveBeenCalledWith(expect.objectContaining({ groqApiKey: '' }));
        expect(document.getElementById('status').textContent).toContain('Groq API Key 已移除');
        expect(document.getElementById('status').className).toBe('ok');
      } finally {
        window.confirm = originalConfirm;
      }
    });

    it('空欄位＋confirm 取消 → 維持必填錯誤，不寫入任何設定', async () => {
      const originalConfirm = window.confirm;
      window.confirm = jest.fn(() => false);
      chrome.storage.sync.set.mockClear();

      try {
        await saveCurrentSettings();

        expect(document.getElementById('status').textContent).toBe('使用 Groq 模型請輸入 Groq API Key');
        expect(document.getElementById('status').className).toBe('err');
        expect(chrome.storage.sync.set).not.toHaveBeenCalled();
        expect(chrome.storage.local.set).not.toHaveBeenCalled();
      } finally {
        window.confirm = originalConfirm;
      }
    });

    it('非空但前綴錯誤 → 仍被格式驗證擋下（不該被移除路徑繞過）', async () => {
      const originalConfirm = window.confirm;
      window.confirm = jest.fn(() => true);
      document.getElementById('groqApiKey').value = 'not-a-groq-key';
      chrome.storage.sync.set.mockClear();

      try {
        await saveCurrentSettings();

        expect(window.confirm).not.toHaveBeenCalled();
        expect(document.getElementById('status').textContent).toContain('API Key 格式不正確');
        expect(chrome.storage.sync.set).not.toHaveBeenCalled();
        expect(chrome.storage.local.set).not.toHaveBeenCalled();
      } finally {
        window.confirm = originalConfirm;
        document.getElementById('groqApiKey').value = '';
      }
    });
  });

  describe('瀏覽器內建（只做頁面翻譯的 keyless 模型）', () => {
    beforeEach(async () => { await global.optionsModule.loadSettings(); });

    it('改用內建翻譯不會跳過移除既有主模型金鑰的確認', async () => {
      const originalConfirm = window.confirm;
      window.confirm = jest.fn(() => false);
      chrome.storage.local.get.mockResolvedValue({ groqApiKey: 'gsk_dummy_saved' });
      await global.optionsModule.loadSettings();
      try {
        global.optionsModule.renderModelSelect();
        global.optionsModule.renderPageTranslationModelSelect();
        document.getElementById('model').value = 'groq:openai/gpt-oss-120b';
        document.getElementById('pageTranslationModel').value = 'builtin:translator';
        document.getElementById('groqApiKey').value = '';
        document.getElementById('btnSave').click();
        await flushPromises(24);
        expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('移除'));
        expect(chrome.storage.sync.set).not.toHaveBeenCalled();
      } finally {
        window.confirm = originalConfirm;
        document.getElementById('pageTranslationModel').value = '';
      }
    });

    it('全新使用者所有 key 留空，也能儲存內建全文翻譯而不跳移除確認', async () => {
      const originalConfirm = window.confirm;
      window.confirm = jest.fn(() => false);
      try {
        global.optionsModule.renderModelSelect();
        global.optionsModule.renderPageTranslationModelSelect();
        document.getElementById('model').value = 'groq:openai/gpt-oss-120b';
        document.getElementById('pageTranslationModel').value = 'builtin:translator';
        for (const id of ['apiKey', 'groqApiKey', 'openrouterApiKey']) document.getElementById(id).value = '';
        document.getElementById('btnSave').click();
        await flushPromises(24);
        expect(window.confirm).not.toHaveBeenCalled();
        expect(chrome.storage.sync.set).toHaveBeenCalledWith(expect.objectContaining({ pageTranslationModel: 'builtin:translator' }));
        expect(document.getElementById('status').className).toBe('ok');
      } finally {
        window.confirm = originalConfirm;
        document.getElementById('pageTranslationModel').value = '';
      }
    });

    it('不出現在主模型選單——選它做詞典必定失敗，所以不該給選', () => {
      global.optionsModule.renderModelSelect();
      const values = [...document.getElementById('model').querySelectorAll('option')].map(o => o.value);
      expect(values).not.toContain('builtin:translator');
      expect(values).toContain('groq:openai/gpt-oss-120b');
    });

    it('出現在頁面翻譯專用選單', () => {
      global.optionsModule.renderPageTranslationModelSelect();
      const values = [...document.getElementById('pageTranslationModel').querySelectorAll('option')].map(o => o.value);
      expect(values).toContain('builtin:translator');
    });

    it('頁面翻譯選內建、主模型維持雲端時，存檔不因內建而要求額外金鑰', async () => {
      const originalConfirm = window.confirm;
      window.confirm = jest.fn(() => false);
      chrome.storage.sync.set.mockClear();
      try {
        global.optionsModule.renderModelSelect();
        global.optionsModule.renderPageTranslationModelSelect();
        document.getElementById('model').value = 'gemini-3.8-flash';
        document.getElementById('apiKey').value = 'AIzaTestKeyValue';
        document.getElementById('pageTranslationModel').value = 'builtin:translator';
        document.getElementById('btnSave').click();
        await flushPromises(32);

        expect(window.confirm).not.toHaveBeenCalled();
        expect(document.getElementById('status').className).toBe('ok');
        expect(chrome.storage.sync.set).toHaveBeenCalledWith(
          expect.objectContaining({ pageTranslationModel: 'builtin:translator' })
        );
      } finally {
        window.confirm = originalConfirm;
        document.getElementById('apiKey').value = '';
      }
    });
  });

  describe('local diagnostics self-check', () => {
    it('builds a checklist with actionable warnings for missing provider keys', () => {
      const rows = global.optionsModule.buildDiagnosticsChecklist({
        since: '2026-06-25T08:00:00.000Z',
        actions: { translate: 2, explain: 1, optimize: 0 },
        pageTranslations: 1,
        errors: 0
      }, {
        model: 'groq:meta-llama/llama-4-scout-17b-16e-instruct',
        pageTranslationModel: 'openrouter:deepseek/deepseek-v4-flash:free',
        targetLanguage: 'en',
        vocabularyHighlightMode: 'auto'
      }, {
        groqApiKey: 'gsk_test'
      }, '1.9.8');

      expect(rows[0]).toEqual(expect.objectContaining({
        label: '擴充功能版本',
        value: 'v1.9.8',
        status: 'ok'
      }));
      expect(rows.find(row => row.label === '單段翻譯模型')).toEqual(expect.objectContaining({
        status: 'ok',
        value: expect.stringContaining('API Key 已設定')
      }));
      expect(rows.find(row => row.label === '全文翻譯模型')).toEqual(expect.objectContaining({
        status: 'warn',
        value: expect.stringContaining('缺 API Key'),
        detail: expect.stringContaining('不會發送測試請求')
      }));
      expect(rows.find(row => row.label === '隱私邊界').value).toContain('不含選取文字、網址或內容');
    });

    it('renders the diagnostics checklist with warning count and local summary', () => {
      const el = document.createElement('div');
      global.optionsModule.renderDiagnosticsSelfCheck(el, {
        diagnostics: {
          since: '2026-06-25T08:00:00.000Z',
          actions: { translate: 0, explain: 0, optimize: 0 },
          pageTranslations: 0,
          errors: 1
        },
        rows: [
          { status: 'warn', label: '單段翻譯模型', value: 'Groq：缺 API Key', detail: '請先填入 Groq API Key。' },
          { status: 'ok', label: '隱私邊界', value: '僅保留本機計數，不含選取文字、網址或內容' }
        ]
      });

      expect(el.textContent).toContain('自檢結果：1 項需要處理');
      expect(el.textContent).toContain('失敗 1');
      expect(el.textContent).toContain('Groq：缺 API Key');
      expect(el.querySelectorAll('.diagnostics-checklist li')).toHaveLength(2);
    });

    it('keeps the empty diagnostics summary clear after reset', () => {
      const summary = global.optionsModule.formatDiagnosticsSummary({
        since: '2026-06-25T08:00:00.000Z',
        actions: { translate: 0, explain: 0, optimize: 0 },
        pageTranslations: 0,
        errors: 0
      }, '已清除診斷資料。');

      expect(summary).toBe('已清除診斷資料。');
    });
  });

  describe('cloud sync', () => {
    it('builds a cloud payload from general settings only', async () => {
      chrome.storage.sync.get.mockResolvedValueOnce({
        model: 'groq:meta-llama/llama-4-scout-17b-16e-instruct',
        obsidianDefaultFolder: '30_Knowledge/my-notes/languages/vocabulary'
      });
      chrome.storage.local.get.mockResolvedValueOnce({});
      chrome.storage.local.set.mockResolvedValueOnce();

      const payload = await global.optionsModule.buildCloudSettingsPayload();

      expect(payload.app).toBe('fan-fan-ba');
      expect(payload.cloudSchemaVersion).toBe(1);
      expect(payload.appVersion).toBe('1.8.6');
      expect(payload.settings).toEqual({
        model: 'groq:meta-llama/llama-4-scout-17b-16e-instruct',
        obsidianDefaultFolder: '30_Knowledge/my-notes/languages/vocabulary'
      });
      expect(payload.secrets).toBeUndefined();
    });

    it('shows the cross-browser auth fallback when OAuth is configured', async () => {
      chrome.runtime.getManifest.mockReturnValueOnce({
        version: '1.8.6',
        oauth2: {
          client_id: '1234567890-example.apps.googleusercontent.com',
          scopes: ['https://www.googleapis.com/auth/drive.appdata']
        }
      });
      chrome.storage.local.get.mockResolvedValueOnce({});

      await global.optionsModule.renderCloudSyncStatus();

      expect(document.getElementById('cloudSyncStatus').textContent).toContain('cross-browser Web Auth fallback');
      expect(document.getElementById('cloudSyncStatus').textContent).toContain('同步摘要');
      expect(document.getElementById('cloudSyncStatus').textContent).toContain('尚未開始雲端同步');
      expect(document.getElementById('cloudSyncStatus').textContent).toContain('Google Drive 隱藏 appDataFolder');
      expect(document.getElementById('cloudSyncStatus').textContent).toContain('Web Auth Client');
      expect(document.getElementById('cloudSyncStatus').textContent).toContain('未設定');
      expect(document.getElementById('cloudSyncStatus').textContent).toContain('Redirect URL');
    });

    it('saves the Web Auth client id from the cloud sync panel', async () => {
      jest.useRealTimers();
      document.getElementById('cloudWebAuthClientId').value = 'web-client-example.apps.googleusercontent.com';
      chrome.runtime.getManifest.mockReturnValue({
        version: '1.8.6',
        oauth2: {
          client_id: '1234567890-example.apps.googleusercontent.com',
          scopes: ['https://www.googleapis.com/auth/drive.appdata']
        }
      });
      chrome.storage.local.get.mockResolvedValue({
        [CloudSync.CLOUD_WEB_AUTH_CLIENT_ID_KEY]: 'web-client-example.apps.googleusercontent.com'
      });

      document.getElementById('btnCloudSaveWebAuthClientId').click();
      await flushPromises();

      expect(chrome.storage.local.set).toHaveBeenCalledWith({
        [CloudSync.CLOUD_WEB_AUTH_CLIENT_ID_KEY]: 'web-client-example.apps.googleusercontent.com'
      });
      expect(chrome.storage.local.remove).toHaveBeenCalledWith(CloudSync.CLOUD_OAUTH_TOKEN_KEY);
      expect(document.getElementById('cloudSyncStatus').textContent).toContain('Web Auth Client ID 已儲存');
    });

    it('shows a clear status while OAuth client id is still a placeholder', async () => {
      await global.optionsModule.renderCloudSyncStatus();

      expect(document.getElementById('cloudSyncStatus').textContent).toContain('尚未完成 OAuth 設定');
      expect(document.getElementById('cloudSyncStatus').textContent).toContain('目前版本');
    });

    it('summarizes the last cloud sync action for public users', async () => {
      chrome.runtime.getManifest.mockReturnValue({
        version: '1.8.6',
        oauth2: {
          client_id: '1234567890-example.apps.googleusercontent.com',
          scopes: ['https://www.googleapis.com/auth/drive.appdata']
        }
      });
      chrome.storage.local.get.mockResolvedValue({
        [CloudSync.CLOUD_SYNC_META_KEY]: {
          signedIn: true,
          lastUploadAt: '2026-06-09T14:20:30.000Z',
          lastUploadAppVersion: '1.7.4',
          lastUploadSettingsCount: 3
        }
      });

      await global.optionsModule.renderCloudSyncStatus();

      const text = document.getElementById('cloudSyncStatus').textContent;
      expect(text).toContain('最近上傳');
      expect(text).toContain('3 個設定');
      expect(text).toContain('版本 1.7.4');
      expect(text).toContain('上傳：這台覆蓋雲端');
    });

    it('cancels cloud upload before overwriting an existing cloud file', async () => {
      jest.useRealTimers();
      const originalConfirm = window.confirm;
      window.confirm = jest.fn(() => false);
      const tokenSpy = jest.spyOn(CloudSync, 'getAuthToken').mockResolvedValue('token-test');
      const findSpy = jest.spyOn(CloudSync, 'findCloudSettingsFile').mockResolvedValue({
        id: 'cloud-file-1',
        modifiedTime: '2026-06-08T12:00:00.000Z'
      });
      const uploadSpy = jest.spyOn(CloudSync, 'uploadCloudSettings').mockResolvedValue({ id: 'cloud-file-1' });
      chrome.runtime.getManifest.mockReturnValue({
        version: '1.8.6',
        oauth2: {
          client_id: '1234567890-example.apps.googleusercontent.com',
          scopes: ['https://www.googleapis.com/auth/drive.appdata']
        }
      });
      chrome.storage.local.get.mockResolvedValue({});

      try {
        document.getElementById('btnCloudUpload').click();
        await flushPromises(20);

        expect(tokenSpy).toHaveBeenCalledWith(true);
        expect(findSpy).toHaveBeenCalledWith('token-test');
        expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('覆寫雲端版本'));
        expect(uploadSpy).not.toHaveBeenCalled();
        expect(document.getElementById('cloudSyncStatus').textContent).toContain('已取消上傳');
      } finally {
        window.confirm = originalConfirm;
        tokenSpy.mockRestore();
        findSpy.mockRestore();
        uploadSpy.mockRestore();
      }
    });

    it('cancels cloud download before overwriting local settings', async () => {
      jest.useRealTimers();
      const originalConfirm = window.confirm;
      window.confirm = jest.fn(() => false);
      const tokenSpy = jest.spyOn(CloudSync, 'getAuthToken').mockResolvedValue('token-test');
      const findSpy = jest.spyOn(CloudSync, 'findCloudSettingsFile').mockResolvedValue({
        id: 'cloud-file-1',
        modifiedTime: '2026-06-08T12:00:00.000Z'
      });
      const downloadSpy = jest.spyOn(CloudSync, 'downloadCloudSettings').mockResolvedValue({
        settings: { model: 'gemini-3.8-flash' }
      });
      chrome.runtime.getManifest.mockReturnValue({
        version: '1.8.6',
        oauth2: {
          client_id: '1234567890-example.apps.googleusercontent.com',
          scopes: ['https://www.googleapis.com/auth/drive.appdata']
        }
      });
      chrome.storage.local.get.mockResolvedValue({});

      try {
        document.getElementById('btnCloudDownload').click();
        await flushPromises(20);

        expect(tokenSpy).toHaveBeenCalledWith(true);
        expect(findSpy).toHaveBeenCalledWith('token-test');
        expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('覆寫這台裝置目前的一般設定'));
        expect(downloadSpy).not.toHaveBeenCalled();
        expect(chrome.storage.sync.set).not.toHaveBeenCalledWith({ model: 'gemini-3.8-flash' });
        expect(document.getElementById('cloudSyncStatus').textContent).toContain('已取消下載');
      } finally {
        window.confirm = originalConfirm;
        tokenSpy.mockRestore();
        findSpy.mockRestore();
        downloadSpy.mockRestore();
      }
    });
  });

  // WS-E A1'''：匯入流程讀取 existing 單字本失敗時必須中止，絕不降級成空集
  //（空集會讓 mergeBackup 退化成 replace，舊備份蓋掉整個活單字本）
  describe('getVocabularyItemsMap 讀取降級防護', () => {
    it('background 回 { ok:true } 但 items 非陣列 → throw，不當作空集', async () => {
      chrome.runtime.sendMessage.mockResolvedValueOnce({ ok: true });
      await expect(optionsModule.getVocabularyItemsMap()).rejects.toThrow('單字本資料讀取失敗');
    });

    it('background 回錯 → throw（沿用 requestVocabularyStore 契約）', async () => {
      chrome.runtime.sendMessage.mockResolvedValueOnce({ ok: false, error: '資料層錯誤' });
      await expect(optionsModule.getVocabularyItemsMap()).rejects.toThrow('資料層錯誤');
    });

    it('正常回傳陣列 → 轉成 keyed map', async () => {
      chrome.runtime.sendMessage.mockResolvedValueOnce({
        ok: true,
        items: [{ id: 'en:cat', word: 'cat' }, { id: 'en:dog', word: 'dog' }]
      });
      const map = await optionsModule.getVocabularyItemsMap();
      expect(Object.keys(map).sort()).toEqual(['en:cat', 'en:dog']);
    });
  });

  // 匯入與還原共用「合併不取代」契約，但匯入這側的 `'merge'` 原本零覆蓋：
  // 2026-07-30 突變測試把 options.js:194 改成 `'replace'`，全套 31 passed 零失敗，
  // 而同檔 :204-206 註解特地警告過這個退化風險（註解寫了不等於測試鎖了）。
  describe('單字本匯入的合併語意', () => {
    const changeEventWith = payload => ({
      target: {
        files: [{ size: 100, text: async () => JSON.stringify(payload) }],
        value: 'fan-fan-ba-vocabulary.json'
      }
    });

    it('匯入採合併：既有獨有的字不會被備份取代掉，複習進度也不回滾', async () => {
      let replaced = null;
      chrome.runtime.sendMessage.mockImplementation(async request => {
        if (request.action === 'list') {
          return {
            ok: true,
            items: [
              // 同 id 但複習進度較新 → 不該被較舊的備份蓋掉
              { id: 'en:cat', word: 'cat', count: 5, status: 'known', reviewedAt: '2026-07-28T00:00:00.000Z' },
              // 備份裡沒有這個字 → replace 會把它整個抹掉，merge 必須留著
              { id: 'en:owl', word: 'owl', count: 1 }
            ]
          };
        }
        if (request.action === 'replaceAll') { replaced = request.items; return { ok: true, count: 3 }; }
        return { ok: true };
      });

      await optionsModule.importVocabularyBackup(changeEventWith({
        app: 'fan-fan-ba',
        schema: 'vocabulary',
        version: 1,
        items: {
          'en:cat': { id: 'en:cat', word: 'cat', count: 2, status: 'learning', reviewedAt: '2026-07-01T00:00:00.000Z' },
          'en:dog': { id: 'en:dog', word: 'dog', count: 1 }
        }
      }));

      expect(Object.keys(replaced).sort()).toEqual(['en:cat', 'en:dog', 'en:owl']); // 聯集
      expect(replaced['en:cat'].status).toBe('known');                              // 沒被回滾
      expect(document.getElementById('vocabularyBackupStatus').textContent).toContain('匯入完成');
    });

    // 還原的對照組（red-team F4）：還原帶 snapshot=false，匯入**不**帶——
    // 匯入會帶進外部資料，前態值得留一份。兩條一起改才防得住「順手統一」。
    it('匯入照樣備份前態：不得跟著還原一起關掉', async () => {
      let sent = null;
      chrome.runtime.sendMessage.mockImplementation(async request => {
        if (request.action === 'list') return { ok: true, items: [] };
        if (request.action === 'replaceAll') { sent = request; return { ok: true, count: 1 }; }
        return { ok: true };
      });

      await optionsModule.importVocabularyBackup(changeEventWith({
        app: 'fan-fan-ba', schema: 'vocabulary', version: 1,
        items: { 'en:dog': { id: 'en:dog', word: 'dog' } }
      }));

      expect(sent.snapshot).not.toBe(false);
    });
  });

  // red-team F3：本機快照還原入口。核心契約＝**合併不取代**，
  // 且 existing 讀取失敗必須中止（沿用匯入流程的 A1''' 防護）
  describe('本機快照還原', () => {
    const routeStore = routes => {
      chrome.runtime.sendMessage.mockImplementation(async request => {
        const handler = routes[request.action];
        if (!handler) return { ok: false, error: `未預期的 action: ${request.action}` };
        return handler(request);
      });
    };

    it('有快照 → 每槽一顆按鈕，標示時戳與筆數', async () => {
      routeStore({
        snapshots: () => ({
          ok: true,
          snapshots: [
            { slot: 'current', savedAt: '2026-07-30T02:00:00.000Z', count: 12 },
            { slot: 'prev', savedAt: '2026-07-29T02:00:00.000Z', count: 11 }
          ]
        })
      });

      await optionsModule.renderVocabularySnapshots();

      const container = document.getElementById('vocabularySnapshotActions');
      expect(container.hidden).toBe(false);
      expect(container.querySelectorAll('button')).toHaveLength(2);
      expect(container.textContent).toContain('最近');
      expect(container.textContent).toContain('較舊');
      expect(container.textContent).toContain('12 個單字');
      expect(document.getElementById('vocabularySnapshotNote').hidden).toBe(false);
    });

    it('沒有快照 → 按鈕區與說明都藏起來', async () => {
      routeStore({ snapshots: () => ({ ok: true, snapshots: [] }) });

      await optionsModule.renderVocabularySnapshots();

      expect(document.getElementById('vocabularySnapshotActions').hidden).toBe(true);
      expect(document.getElementById('vocabularySnapshotNote').hidden).toBe(true);
    });

    it('還原走合併：補回缺少的字，且不回滾現有較新的複習進度', async () => {
      let replaced = null;
      routeStore({
        snapshot: () => ({
          ok: true,
          snapshot: {
            savedAt: '2026-07-29T02:00:00.000Z',
            items: {
              'en:cat': { id: 'en:cat', word: 'cat', count: 3, status: 'learning', reviewedAt: '2026-07-20T00:00:00.000Z' },
              'en:gone': { id: 'en:gone', word: 'gone', count: 1 }
            }
          }
        }),
        list: () => ({
          ok: true,
          items: [{ id: 'en:cat', word: 'cat', count: 5, status: 'known', reviewedAt: '2026-07-28T00:00:00.000Z' }]
        }),
        replaceAll: request => { replaced = request.items; return { ok: true, count: 2 }; },
        snapshots: () => ({ ok: true, snapshots: [] })
      });

      await optionsModule.restoreVocabularySnapshot('prev');

      expect(Object.keys(replaced).sort()).toEqual(['en:cat', 'en:gone']); // 聯集，不是取代
      expect(replaced['en:cat'].status).toBe('known');                     // 現有較新的沒被回滾
      expect(document.getElementById('vocabularyBackupStatus').textContent).toContain('已從快照還原');
    });

    // red-team F4（2026-07-30）：還原若走 replaceAll 的預設備份，會把還原**前**的
    // 壞狀態寫進 current、好快照擠到 prev；隔天再還原一次就兩槽全壞。還原是
    // 非破壞性合併，前態沒有備份價值。
    it('還原不消耗救援槽：帶 snapshot=false', async () => {
      let sent = null;
      routeStore({
        snapshot: () => ({
          ok: true,
          snapshot: { savedAt: '2026-07-29T02:00:00.000Z', items: { 'en:cat': { id: 'en:cat', word: 'cat' } } }
        }),
        list: () => ({ ok: true, items: [] }),
        replaceAll: request => { sent = request; return { ok: true, count: 1 }; },
        snapshots: () => ({ ok: true, snapshots: [] })
      });

      await optionsModule.restoreVocabularySnapshot('prev');

      expect(sent.snapshot).toBe(false);
    });

    it('existing 讀取失敗 → 中止，絕不呼叫 replaceAll', async () => {
      routeStore({
        snapshot: () => ({ ok: true, snapshot: { savedAt: '2026-07-29T02:00:00.000Z', items: { 'en:cat': { id: 'en:cat', word: 'cat' } } } }),
        list: () => ({ ok: true }), // items 非陣列＝讀取失敗
        snapshots: () => ({ ok: true, snapshots: [] })
      });
      chrome.runtime.sendMessage.mockClear();

      await optionsModule.restoreVocabularySnapshot('current');

      const actions = chrome.runtime.sendMessage.mock.calls.map(([request]) => request.action);
      expect(actions).not.toContain('replaceAll');
      expect(document.getElementById('vocabularyBackupStatus').textContent).toContain('還原失敗');
    });
  });

  // WS-E T-BACKUP：單字本 staleness 提醒（mirror-only 後為單一副本的補償控制）
  describe('formatVocabularyBackupReminder', () => {
    it('從未備份 → 提示定期匯出', () => {
      expect(optionsModule.formatVocabularyBackupReminder('')).toContain('尚未匯出');
    });

    it('30 天內 → 顯示天數、無過期警告', () => {
      const tenDaysAgo = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString();
      const text = optionsModule.formatVocabularyBackupReminder(tenDaysAgo);
      expect(text).toContain('10 天前');
      expect(text).not.toContain('已超過');
    });

    it('超過 30 天 → 附過期建議', () => {
      const longAgo = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000).toISOString();
      expect(optionsModule.formatVocabularyBackupReminder(longAgo)).toContain('已超過 30 天');
    });
  });
});

async function flushPromises(times = 8) {
  for (let i = 0; i < times; i += 1) {
    await Promise.resolve();
  }
}
