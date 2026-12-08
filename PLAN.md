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
    - **§4 譯文合不合上下文**：需真模型；已確認請求帶前後段。
    - **§2 存入 Obsidian 後切回原分頁**：擴充送出的 URI 已確認 Obsidian 寫得進去；Chrome 把 `obsidian://` 交給系統、再切回原分頁，只能在日常 Chrome 實際按一次「開啟 Obsidian」確認。
    - **Alt+T 後的 popup 按鈕**（`a986292`）：11-25 已在 Chrome for Testing 158 操作真 popup，單段成功後按「翻譯這一頁」會翻其他段落；固定回應與真模型的結果見 `MANUAL-QA.md`〈第 3、7 項補驗〉。
    - 全過才搬 `CHANGELOG.md`；證據等級與每格結果見 `MANUAL-QA.md`〈2026-11-20 Tier 3／4 補驗〉。
  - **詳情**：`MANUAL-QA.md`；`scripts/check-models.js`

### 介面與操作體驗

- **8. 介面重構（2026-12）**〔待人驗〕

  - **目的**：設定頁換分類少一步、popup 先看到今天的學習狀況、單字本複習一次一張卡；配色不動。
  - **現況**：14 片完成，2026-12-03 已併回 master（人驗前先併），版號 v1.12.0。2026-12-03 量測（macOS）：jest 57 suites／1017 tests 全過；e2e 49 案＝45 PASS／0 FAIL／4 PARTIAL（PARTIAL 同改版前）。2026-12-08 Windows 全量 e2e 抓到 5,000 筆開單字本面板退步（14–18 秒，改版前 8–11 秒），已改分批顯示修好，修正後 Windows 53 案 49 PASS／0 FAIL／4 PARTIAL（見 `CHANGELOG.md` 2026-12-08）。
  - **接續**：KAKA 照 `MANUAL-QA.md`〈2026-12 介面重構（v1.12.0）〉人驗（12-08 新增一格：分批顯示的捲動手感），有問題直接在 master 修 → 全過後本項搬 `CHANGELOG.md`。
  - **詳情**：`CHANGELOG.md` 2026-12-03；`design.md` §1.5、§8 與浮層 UI 節；`MANUAL-QA.md`〈2026-12 介面重構（v1.12.0）〉

### 內建翻譯 provider

- [ ] **7. 內建翻譯 provider｜真實網頁端到端人驗**〔待KAKA操作〕（2026-09-21）

  - **目的**：讓沒有金鑰的人也能用全文翻譯，有金鑰者這條路徑改走本機；詞典與 optimize 不動。
  - **現況**：主體與自動接續已完成，仍保留真人驗收。2026-10-27 全新 Chrome 155 profile、真 storage／真內建模型已驗無 API key 儲存重開、18 段捲動接續、動態追加、停止與還原；首次下載超過 30 秒的情境仍只有單元測試。模型下載受測試啟動參數影響，細節見 CHANGELOG 同日紀錄；腳本實測不代替人眼譯文品質與日常瀏覽器驗收。
  - **接續**：KAKA 實機人驗（不需 API key）：①`npm run package` 後用全新測試 profile 載入 `dist/pkg` ②設定頁「全文翻譯」選「瀏覽器內建翻譯」並儲存，重開確認 ③英文長文啟動全文翻譯後捲動，譯文須自動接續、不需再點；首次下載檢查進度條 ④確認譯文品質與順序，再驗停止／還原。人驗通過才勾掉本項並搬 CHANGELOG。
  - **11-25 補驗**：Chrome for Testing 158 全新 profile 已驗免金鑰儲存、重開設定。W3C 英文長文出現請求逾時，本輪未取得可判讀的譯文。見 `MANUAL-QA.md`〈第 3、7 項補驗〉。
  - **12-08 逾時疑似根因已修（未真瀏覽器重驗）**：語言偵測模型下載發生在延長逾時之前，且綁單一請求的 signal，每段 30 秒被砍、下一段重下載。已改成先送 `download-start`＋偵測器共用（`CHANGELOG.md` 2026-12-08）。人驗時先用全新 profile 重跑 W3C 長文確認拿得到譯文，再驗續翻、品質、順序與還原。
  - **詳情**：`background.js` 的 `resolveRoute`／`handleOpenAICompatRequest`（引用符號不引行號）；`models.js` 的 `PROVIDERS`；可行性實測見 `CHANGELOG.md` 2026-10-22「PLAN 第 6 項結案」與 memory `reference_chrome_builtin_ai_probe`

## 缺資料／風險處置待決

### 已知風險／技術債（有證據）

### 翻譯與資料可靠性（續 2）

- **cutover｜舊 DB 佔用情境未驗**

  - **目的**：釐清舊 DB 被佔用時的清理風險。
  - **現況**：風險：cutover 刪庫的 `onblocked` 路徑（舊 DB 被佔住時 fire-and-forget，靠下次啟動補刪） | 證據：`vocabulary-store.js` 的 `cutoverFromIndexedDb`、`MANUAL-QA.md`〈還沒驗到的〉段 | 2026-12-08 已補契約測試鎖住「不阻塞 CRUD／下次冪等補刪／解除後清 marker」；真瀏覽器多 context 佔用的自然情境仍未跑過。
  - **接續**：〔待裁決〕建議接受現狀結案（低機率、契約已鎖、舊 DB 只存在 v1.10.0 以前升級上來的使用者）；要更嚴就補一條多 context e2e。不直接刪庫。
  - **詳情**：`vocabulary-store.js` 的 `cutoverFromIndexedDb`；`tests/vocabulary-store-cutover.test.js`；`MANUAL-QA.md`

### 介面與操作體驗（續 2）

- **content.css 整理（2708 行）deferred**

  - **目的**：保留 CSS 整理的延後決策。
  - **現況**：風險：`content.css` 整理（2708 行）deferred | 證據：`MANUAL-QA.md` 末節 | 處置建議：維持 deferred，動它前先讀更新規則
  - **接續**：維持 deferred，等明確核准再整理。
  - **詳情**：`MANUAL-QA.md`

### 整版 review 遺留（2026-10-19）

- **模型下架後，自訂動作的模型默默改成跟隨主模型**〔待裁決〕

  - **目的**：決定要不要讓使用者知道動作的模型被換掉。
  - **現況**：2026-10-19 修正後動作保留、模型退回 `default`，之後存檔就固定寫回 `default`；沒有任何提示。
  - **接續**：KAKA 裁決要不要在設定頁或結果卡提示；要做再定提示位置與文案。
  - **詳情**：`custom-actions.js` 的 `normalizeActionList`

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
