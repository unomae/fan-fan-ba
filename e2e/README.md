# e2e：真實 Chrome ＋ 真實擴充的常駐回歸

`npm test`（Jest）驗的是 mock 之上的純函式與訊息契約。這裡驗的是**真的 chrome.storage、真的按鈕、
真的 service worker**——資料遺失路徑、面板可見性、版面溢出、匯入硬化這些只有真瀏覽器才驗得了的東西。

出處：2026-08-13 把 `MANUAL-QA.md` 裡「人要做、但其實機器做得更準」的項目自動化後收進來。
**這不是要取代人工 QA**——見下方〈這裡驗不到什麼〉。

## 一次性前置（每台機器做一次）

1. **開一個拋棄式 Chrome profile 資料夾**，例如 `C:\tmp\ffb-qa\p2`（Mac 用 `~/tmp/ffb-qa/p2`）。
   **絕對不要用你日常在用的 profile**：測試會反覆改寫該 profile 的單字本、快照與設定。
2. 用那個 profile 開 Chrome：
   ```
   & "C:\Program Files\Google\Chrome\Application\chrome.exe" --user-data-dir="C:\tmp\ffb-qa\p2"
   ```
3. `npm run package` 產出 `dist/pkg/`，到 `chrome://extensions` 開開發人員模式 →
   **「載入未封裝項目」指向 `dist/pkg`**。
   > 品牌版 Chrome 137 起封鎖 `--load-extension`，這步只能人工點。
   > **自動化替代路**：設 `FFB_E2E_EXECUTABLE` 指向 Chrome for Testing（或任何未封鎖該參數的
   > Chromium），harness 會以 `--load-extension` 自動安裝擴充，免掉步驟 2-4 的整個人工前置。
4. 記下擴充 ID（預設值 `cegcbfkgfobpoiaobdedldlabbddbghk`；不同就用 `FFB_E2E_EXT_ID` 覆寫）。

> **踩雷記錄（2026-09-09 Win 實測）**
> - **擴充 ID 由「載入路徑」雜湊產生，換 checkout 就換 ID。** 從正本 `C:\dev\0xKAKA-dev\fan-fan-ba` 跑，ID 就是上面那個預設值——**此時不要覆寫 `FFB_E2E_EXT_ID`**。舊筆記裡的 `aniccnioenbpamjknkmeafcgdodpedma` 是已收掉的 ox-sandbox 路徑算出來的，照設會直接啟動失敗（`profile 裡讀不到擴充`）。
> - **ID 查法**：先讓 harness 啟動一次（失敗也沒關係，profile 會建好），再讀 `<profile>/Default/Preferences` 的 `extensions.settings`，找 `path` 指向你的 `dist/pkg` 那筆，它的 key 就是 ID。
> - **ID 也可以直接算**：對 `dist/pkg` 的絕對路徑取 SHA-256，前 32 個十六進位字元把 0–f 換成 a–p。路徑的編碼 **Windows 用 UTF-16LE、macOS 用 UTF-8**，所以同一個 repo 換 checkout 位置或換平台，ID 都會不同，要重算再設 `FFB_E2E_EXT_ID`。在 repo 根目錄跑：
>   ```bash
>   node -e "const p=require('path').resolve('dist/pkg');const b=Buffer.from(p,process.platform==='win32'?'utf16le':'utf8');console.log(require('crypto').createHash('sha256').update(b).digest('hex').slice(0,32).replace(/./g,c=>'abcdefghijklmnop'[parseInt(c,16)]))"
>   ```
>   （用正本路徑 `C:\dev\0xKAKA-dev\fan-fan-ba\dist\pkg` 算出來就是上面的預設值。）
> - **`FFB_E2E_EXECUTABLE` 挑哪顆**：本機實測 `ms-playwright/chromium-1161/chrome-win/chrome.exe` 可跑；`chromium-1228/chrome-win64/chrome.exe` 直接回 **Permission denied**（疑似防毒攔截，非版本問題——`playwright-core` 期望的 revision 其實是 1234，1161 照樣跑得起來）。

> **CI 上不需要做這段前置**：`.github/workflows/ci.yml` 的 `e2e-extension` job
> （PR 與 `workflow_dispatch` 手動觸發）會自己裝 Chrome for Testing、依 checkout 路徑現算擴充 ID，
> 並用 xvfb 提供 display。本節的人工前置只適用於本機。

## 跑

```bash
npm run package                      # ⚠️ 必做：profile 載入的是 dist/pkg，不是工作區
FFB_E2E_PROFILE="C:/tmp/ffb-qa/p2" npm run e2e
```

只跑某幾個 suite：

```bash
FFB_E2E_PROFILE="C:/tmp/ffb-qa/p2" node e2e/run.js vocab-import hostile-data
node e2e/run.js --list
```

> **最常見的假結果來源**：改完 code 沒有重新 `npm run package`，於是驗到的還是舊版擴充。
> 版本號相同不代表內容相同（2026-08-10 踩過一次）。

> **重新打包後換全新 profile**：用 `--load-extension` 自動載入時，重新 `npm run package` 之後沿用上一輪的 profile，
> 可能出現 `ERR_BLOCKED_BY_CLIENT` 或 harness 回報 profile 裡讀不到擴充，看起來像產品壞了，其實是 profile 的狀態。
> 每次重新打包就給 `FFB_E2E_PROFILE` 一個新的空資料夾（2026-12-02 連續兩次踩到）。

> **service worker 現行版檢查（自動）**：`npm run package` 會在 `dist/pkg/background.js` 尾端蓋建置指紋
> （`self.FFB_BUILD_ID`，整包內容 hash 前 12 碼）。harness 啟動時拿它跟執行中 SW 的值比：
> - 一致 → 印 `✅ service worker 是現行版（build …）` 繼續跑。
> - 不一致（同 profile＋同版本號時 Chrome 會一直跑快取的舊 background）→ 自動 `chrome.runtime.reload()` 一次再比。
> - 還是不一致，或 `dist/pkg` 沒有指紋 → 直接停並說明原因，不讓後面的案例測到舊 background。
>   常見原因：沒跑 `npm run package`；profile 載入的擴充不是 `dist/pkg` 這個路徑；擴充被停用。

### 環境變數

| 變數 | 預設 | 說明 |
| :-- | :-- | :-- |
| `FFB_E2E_PROFILE` | **必填** | 拋棄式 profile 路徑（已裝好 `dist/pkg`）|
| `FFB_E2E_EXT_ID` | `cegcbfkg…bkcf` | 擴充 ID |
| `FFB_E2E_CHANNEL` | `chrome` | playwright-core 的 browser channel（用系統 Chrome，不下載瀏覽器）|
| `FFB_E2E_PORT` | `4801` | fixture 站起點，會用到 `PORT` 與 `PORT+1` 兩個（造跨來源 iframe）|
| `FFB_E2E_ALLOW_NET` | 未設 | 設 `1` 才會跑「敏感頁 `accounts.google.com` 不啟用」那案（唯一會連外的案）|
| `FFB_E2E_ARTIFACTS` | `e2e/.artifacts` | 截圖與下載暫存（已 gitignore）|

## Suites

| Suite | 案數 | 內容 |
| :-- | --: | :-- |
| `vocab-import` | 7 | 跨裝置合併勝負、零收穫匯入不得吃掉救援快照、誤刪光後還原救回 |
| `ui-panels` | 15 | 收藏面板可見性、歷史回看＋SRS、options 無初始化錯誤、375 版面與拖曳、高亮開關與記憶、Obsidian 未設定不謊報、全文翻譯的嵌入提示、單字本分頁在矮視窗不超出畫面 |
| `hostile-data` | 5 | 5,000 筆＋emoji／RTL／公式／HTML／超長字串：不卡死、不執行內容、並發不爆增、高亮不污染互動元件、CSV 公式前綴防護 |
| `legacy-regression` | 19 | §1–§7 legacy 回歸的可自動化部分（frame-split、品牌字型、單段翻譯 UI、診斷自檢、SRS、匯入硬化、綜合回歸）|
| `page-translation` | 3 | 只看譯文的原文可見性、同節點換文、在途回應過期。用真擴充與固定 HTTP 回應，僅使用測試金鑰。 |

## 這裡驗不到什麼（**別把全綠當成可以送審**）

- **任何需要 API key 的路徑**：翻譯／解釋／優化／串流／Alt+T 單段／本頁學習摘要。
  沒有 key 時全文翻譯必然失敗，我們反而利用這點驗「失敗態 UI」。
  > **⛔ 2026-08-14 KAKA 裁決：測試 profile 不配 API key**（計費＋外連）。
  > 這類項目**永久不在本 e2e 範圍內**，要驗只能人工拿真 key 跑。不要再提「配一顆 key 就能自動化」。
- **需要外部 App／帳號**：Obsidian 週記落檔（`obsidian://`）、Excel 開 CSV、Cloud Sync 登入。
- **人眼觀感**：版面美醜、譯文品質、字型是否「好看」。這裡只驗客觀值（載入狀態、溢出像素、DOM 結構）。
- **真正的移除擴充再重裝**：`legacy-regression` 只用「清空 `storage.local`」模擬。

`legacy-regression` 的離線部分會明確斷言主頁／iframe 選取工具列、單字備份清空後所有條目欄位還原一致，以及十一個受支援設定的匯出／清空／storage 還原／重匯出一致。設定使用 dummy 值，預設不匯出金鑰，結束後還原隔離 profile 的原設定。這些斷言失敗會讓 runner exit 1；成功後仍保留 PARTIAL，分別註明真翻譯、實際重裝及 Google Sync 尚未涵蓋，不把離線成功當成完整產品驗收。

逐項對照與尚未涵蓋的清單見 `MANUAL-QA.md`。

## 本機環境會製造的假訊號

- **Kaspersky 對每個網頁注入** `gc.kis.v2.scr.kaspersky-labs.com` 的請求。`§5-4 無非預期外連`
  已把它分類成「防毒注入」而非外連；人工用 DevTools 做同一檢查時也會看到，別誤判成擴充在偷傳資料。
- **MV3 service worker 閒置就會停**，所以啟動檢查用「options 頁讀得到 manifest」而不是「SW 是否存在」。

## 寫新 suite

`e2e/suites/<name>.js` 匯出 `{ name, description, run(session, rec) }`，再把名字加進 `e2e/run.js` 的 `SUITES`。
`session` 提供 `ctx`／`opt`（options 頁）／`newPage(route, viewport)`／`shot(page, name)`／
`relaunch()`（重啟瀏覽器，重置 SW 記憶體狀態）／`openOptions()`／`closeOptions()`；
共用操作在 `e2e/lib/harness.js`。

**寫斷言時記著這些已知陷阱**（都是實際踩過的假紅／假綠）：

1. 連續兩案的狀態列訊息可能**字字相同**，別拿「文字有沒有變」當完成訊號 → 先清空再等非空。
2. `#vocabularyBackupStatus` 沒字時零尺寸，Playwright 判 hidden，不能當分頁就緒探針。
3. 收藏面板**有到期單字時預設開「複習」分頁**（一次一張卡，照複習佇列順序），沒有才開「單字本」；「單字本」分頁的清單預設篩選是「全部」。驗 `lastSeenAt` 排序要確認停在「單字本」分頁。
4. 「複習」分頁的卡片要先翻面，四級評分鈕 `.g-review-grade[data-vocab-review][data-review-grade]`（again／hard／good／easy）才出現，評分成功才換下一張；連評多張用 `H.reviewCardGrade(page, grade)`。「單字本」分頁的清單列才是 `[data-vocab-status]`。
5. 高亮案要**先歸零** `vocabularyHighlightMode`，否則第一次點是「關閉」。
6. 品牌字型只套 `#gemini-result-card *`（浮球刻意用系統字型），且字型用到才載入；
   比對 FontFace 狀態要**精確等於 `loaded`**——`/loaded/` 會 match `unloaded`。
7. `waitForEvent('page')` 回來時分頁還是空白，要 `waitForURL` 之後再讀 `url()`。
8. 浮球容器固定在右緣，與整寬段落**必然幾何重疊**，判「有沒有遮住原文」要先排除它。
9. 存 API Key 的 dummy 值要符合 provider 前綴（Groq 是 `gsk_`），否則被格式驗證擋下；
   清空目前選用模型的 API Key 欄位後儲存會跳出移除確認；確認後以空值覆蓋已儲存的 key，取消則維持必填錯誤。QA 僅使用 dummy 值，不配置真實 API key。
10. 快照輪替 24 小時一次且 `snapshotCheckedAt` 存在 SW 記憶體 → 要驗輪替得先 `relaunch()`。
11. **浮球選單項目一律用 `H.clickBallItem(page, action)`**，不要 `expandBall` 後自己 `clickStable`。
    收起的選單是 `opacity: 0`＋`pointer-events: none`，Playwright 仍判 visible，force click 會穿透到底下頁面、
    不報錯，結果就是「mode {}→{}」「（無面板）」這類假 FAIL。另外浮球先插在頁面左側、等 storage 讀回來
    才移到右緣（寫入 `style.top`）；storage 慢時在這段空窗展開選單，球一移走選單就自己收起。
    `expandBall` 會等 `style.top` 與選單轉場跑完，`clickBallItem` 會確認 click 真的送達該按鈕。
