# PLAN.md — 翻翻吧施工計劃（活文件）

> 排版：主題分組＋目的／現況／接續／詳情四欄；原優先序、核准與待驗狀態不變，本輪未重驗產品。維護時保留四欄，舊紀錄以各指標核對。

> 建立於 2026-08-25，由 Ox Alpha 接手輪整理。事實來源以 `MANUAL-QA.md`、`project-overview.html`、`TESTING.md` 與 git 歷史為準；本檔只放「現在與下一步」；**完成項一律搬 `CHANGELOG.md`**，更早的歷史脈絡留在上述正本。

## 現況快照

| 項目 | 狀態 |
|------|------|
| 版本 | v1.12.0（package.json；尚未發布到 Chrome Web Store） |
| 自動化單元測試 | 全綠，數字以 `npm test` 輸出為準、文件不記（涵蓋設定頁總覽與未儲存提示、模型清冊完整性鎖、錯誤碼型別回歸、字典例句加粗、快捷鍵／右鍵選單分派、結果卡單次模型與自訂端點、自訂動作資料層與內建 prompt 逐字比對、自訂動作三種版面與串流、設定頁動作編輯器、工具列更多動作選單、各功能模型對照表、長難句分析、寫作批改、設定頁搜尋與新功能標籤、術語表（含多分頁同步）、模型比較、單字卡四級評分） |
| e2e | `npm run e2e`：Playwright 驅動真 Chrome ＋ 真擴充，53 案＝49 PASS / 0 FAIL / 4 PARTIAL（2026-12-08，Windows，Chrome for Testing＋全新 profile；macOS 最後一次是 12-03 的 49 案 45 PASS。改 code 先 `npm run package`，啟動時自動比對建置指紋） |
| 手動 QA | 全表 72/78（2026-11-24）；剩 6 項＝Tier 4 的 3 格（都需 KAKA；Cloud Sync 歸上架時再開）加 Tier 5 送審 3 項（見 `MANUAL-QA.md` 執行順序節） |
| 上架 | **2026-09-20 裁決：暫緩送審，先做功能**；2026-11-24 上架專屬兩項移到「上架時再開」段。Chrome Web Store 仍是 release checkpoint |
| 2026-08-26 全面審查 | 四路平行審查完成：code（30+ 項）、UI/UX（30 項）、流程（A1-A6＋B1-B5）；總評＝工程底子前段班，上架 blocker 集中在安全 P1×2、a11y、上架材料 |

## 下一步（依序）— 2026-08-26 審查後重排

### 翻譯與資料可靠性

- **3. 清 Tier 3／4 剩餘項**

  - **目的**：補上自動測試無法代替的真實情境。
  - **現況**：2026-11-20 Claude 用模擬 provider、本機 Excel 與臨時 Obsidian 測試 vault 補驗，Tier 3 18/19、Tier 4 28/31（全表 71/78）。11-24 KAKA 裁決中日文生字要抓，改版後 Tier 3 補齊 19/19（全表 72/78，見 `CHANGELOG.md`）。剩 3 格都要 KAKA；其中 Cloud Sync 11-24 歸到「上架時再開」，這裡只追譯文語境與存入 Obsidian 後切回原分頁。補驗時發現的 Alt+T 疑點已於同日修掉（見 `CHANGELOG.md`）。
  - **接續**：
    - **§4 譯文合不合上下文**：需 LLM provider（如 Groq）配真 key；內建翻譯不收前後文，用它驗不出來（12-12 查證）。已確認 LLM 請求帶前後段。
    - **§2 存入 Obsidian 後切回原分頁**：擴充送出的 URI 已確認 Obsidian 寫得進去；Chrome 把 `obsidian://` 交給系統、再切回原分頁，只能在日常 Chrome 實際按一次「開啟 Obsidian」確認。
    - **Alt+T 後的 popup 按鈕**（`a986292`）：11-25 已在 Chrome for Testing 158 操作真 popup，單段成功後按「翻譯這一頁」會翻其他段落；固定回應與真模型的結果見 `MANUAL-QA.md`〈第 3、7 項補驗〉。
    - 全過才搬 `CHANGELOG.md`；證據等級與每格結果見 `MANUAL-QA.md`〈2026-11-20 Tier 3／4 補驗〉。
  - **詳情**：`MANUAL-QA.md`；`scripts/check-models.js`

### 介面與操作體驗

- **8. 介面重構（2026-12）**〔待人驗〕

  - **目的**：設定頁換分類少一步、popup 先看到今天的學習狀況、單字本複習一次一張卡；配色不動。
  - **現況**：v1.12.0，12-30 Mac build `05ae7035eb18`。隔離 UI 審查重現跨頁覆寫：A 先開設定，B 存 Gemini 和測試金鑰，A 只改語言再儲存，模型退回 Groq、金鑰被清空，仍顯示「設定已儲存」。popup 切模型也會被舊頁蓋回。451 筆分批載入與第 201 筆焦點仍正常。僅記錄，未授權修正。
  - **接續**：待決定修正範圍，優先處理跨頁覆寫與舊結果。保留日常 Chrome 人驗：設定摘要與操作、popup、複習手感、單字本數字及選單。超過 200 筆再看捲動，窄版表格另記實際報讀或略過原因。確認介面後搬 `CHANGELOG.md`。真實服務與跨平台功能驗收分開追蹤。
  - **詳情**：12-30 UI 審查另見模型比較從總覽進入未更新清單、改原文仍顯示上次譯文、清空金鑰後舊測試仍報成功、總覽讀取失敗顯示預設值、儲存超額無提示。窄版雲端同步裁切、術語表缺欄名，返回總覽與搜尋焦點在畫面外。浮球開收藏後 Tab 進隱藏選單，複習卡正面顯示 `false`。前次測試數字、重裝還原及 YouTube 結果見 `MANUAL-QA.md`〈2026-12-30 Mac 補驗〉，改版與修正見 `CHANGELOG.md` 2026-12-03、12-08、12-25，規格見 `design.md` §1.5、§8 與浮層 UI 節。

## 缺資料／風險處置待決

### 已知風險／技術債（有證據）

### 介面與操作體驗（續 2）

- **content.css 整理（2708 行）deferred**

  - **目的**：保留 CSS 整理的延後決策。
  - **現況**：風險：`content.css` 整理（2708 行）deferred | 證據：`MANUAL-QA.md` 末節 | 處置建議：維持 deferred，動它前先讀更新規則
  - **接續**：維持 deferred，等明確核准再整理。
  - **詳情**：`MANUAL-QA.md`

## 上架時再開（2026-11-24 收起）

> 2026-11-24 KAKA：還沒要上架，下列各項先移出「下一步」，看板不再列為待辦。決定上架時整段搬回「下一步」，依序做完再送審。

- **1. Sprint 1 上架 blocker**：只剩 1280×800 商店截圖（需人工）；商店小圖 `screenshots/promo-small.png` 已於 2026-11-19 把「・」改成頓號，上架時要重新上傳（大圖不用）。商店截圖與宣傳圖要用 v1.12.0 的新版介面重拍（設定頁、popup、單字本面板、歡迎頁、「⋯」選單都改了）。詳情：`MANUAL-QA.md`；`TESTING.md`
- **4. Tier 5 送審前 gating**：KAKA 進 Google Cloud Console 確認正式 OAuth client_id（T7），再依 `STORE-SUBMISSION.md` 打包送審，最後核對 Tier 5 那 3 項。詳情：`STORE-SUBMISSION.md`
- **§7 Cloud Sync 登入同步**（MANUAL-QA Tier 4，11-24 從第 3 項移來）：需 Google 帳號登入驗雲端同步；「hover 設定」那半已於 `5f4c193` 隨按鈕移除，只剩這半。建議跟上面的正式 OAuth client_id 確認排在一起做。詳情：`MANUAL-QA.md` §7

## 驗證指令速查

```bash
npm test                                  # Jest 30 + jsdom（要覆蓋率加 --coverage）
npx jest --testPathIgnorePatterns '<rootDir>/\.claude/'   # 主樹取值用（要錨定 <rootDir>，Git Bash 會把 / 開頭的參數改寫成路徑）
npm run package                           # 產 dist/pkg + zip（e2e / 載入前必跑）
npm run e2e                               # Playwright 真 Chrome 49 案
npm run check-models                      # OpenRouter 模型下架對賬（免 key；0=通過 1=有下架 2=未檢）
node scripts/check-models.js --selftest    # 對賬邏輯自測，期望 SELFTEST 7/7 PASS
```

> 更新規則：完成一個 slice 就把它從「下一步」移進 `CHANGELOG.md`，本檔不留完成紀錄。
