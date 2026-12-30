# 手動 QA 檢查表（需在真實 Chrome / Edge 執行）

> **⚙️ 2026-08-14 起，本表打勾過的項目多數已收成常駐 e2e**：`npm run e2e`（見 `e2e/README.md`）
> 用 Playwright 驅動真 Chrome ＋ 真擴充跑 53 案（2026-12-07 數）。**改完 code 先 `npm run package` 再跑**，
> 否則驗到的是舊版擴充。e2e 全綠**不等於**可以送審——需要 API key、Obsidian App、Excel
> 或人眼觀感的項目它一律驗不到，那些仍在本表、仍要人工跑。

> 這份是「**人要做**」的手動驗收，與 `npm test`（自動化單元測試）互補。
> 自動測試涵蓋純函式邏輯；以下這些只有在真實瀏覽器載入擴充功能才驗得了。
> 涵蓋版本：v1.9.6（注入面收斂）→ v1.9.9（security hardening）→ **v1.10.0（WS-E 資料層 migration）** + Phase A–D review 修正
> → **v1.10.1（2026-08-14 bump：CSV 公式注入防護）**。
> ⚠️ 下面 Tier 0／Tier 1 的打勾與數字是 **2026-08-10 對 v1.10.0 跑的歷史紀錄**，不隨版號改寫；
> v1.10.1 只動 `escapeVocabularyCsvCell` 一處，cutover 路徑未變，故不重跑 Tier 1。
> 最後更新：2026-08-10（補 Tier 排序與 §1 cutover 區塊）。

---

## ⚠️ 執行順序（2026-08-10 排定，先讀這段再開工）

**進度（2026-11-24）：Tier 0、1、2、3 完成；Tier 4 28/31 → 全表 72/78，剩 6 項（Tier 4 的 3 項＋Tier 5 送審 3 項）。**
（2026-11-20 先重數為 56/78，同日 Claude 以模擬 provider、本機 Excel 與臨時 Obsidian 測試 vault 補驗 15 格，見下方〈2026-11-20 Tier 3／4 補驗〉。）
（2026-08-13 原為 55/78；§6 CSV 檔案結構那格 2026-09-13 改由自動化驗證後打勾，Tier 4 才多 1 格。）
剩下的 Tier 3／4 共 19 項幾乎都卡在同兩件事：**沒有 API key**（翻譯／解釋／優化／串流／單段 Alt+T／摘要／診斷成功計數）
與**需要外部 App／帳號**（Obsidian 落檔、Excel 開 CSV、Cloud Sync 登入）。
另有 3 項是「自動化只驗到一半」而刻意不勾：局部重試的失敗計數扣回、真正的移除重裝、hover 設定隨檔備份。
最後是 **Tier 5**（§8 送審前 gating 3 項，非 code）。
Tier 1 那道「一旦錯過就補不回來」的閘已經過了，之後都可隨時中斷再續。

| Tier | 章節 | 項數 | 估時 | 狀態 | 為什麼排這裡 |
| :-- | :-- | --: | :-- | :-- | :-- |
| **0** | §0 前置 | 2 | 15 分 | ✅ 08-10 | 版本號相同不代表內容新，一律重打包 |
| **1** | ⭐〈cutover 一次性資料層遷移〉 | 6 | 40 分 | ✅ 08-10 **6/6 PASS** | **單向不可逆、每個 profile 只發生一次** |
| **2** | 〈2026-07-30 單字本資料層〉 | 17 | 60 分 | ✅ 08-13 **16 PASS＋1 跳過**（快照還原 7・DevTools 2＋1 跳過・匯入 7）| 資料遺失類 |
| **3** | 〈2026-07-28 三缺陷回歸〉4 ＋〈半接線 6 條〉15 | 19 | 90 分 | ✅ **19/19**（08-13 automation-driven＋11-20 補驗 4 格＋11-24 中日文生字改版複驗）| — |
| **4** | §1–§7 legacy 回歸 | 31 | 90 分 | 🔶 **28/31**（08-13 16 格＋09-13 CSV 結構 1 格＋11-20 補驗 11 格）| 剩 3 項＝§2 存入 Obsidian 後切回原分頁、§4 譯文語境（需真模型）、§7 Cloud Sync（11-24 KAKA 歸到上架時再驗，見 `PLAN.md`）|
| **5** | §8 送審前 gating | 3 | 另計 | ⬜ | 非 code，最後做 |

原始計數 78 ＝ 舊有 71 ＋ 新增 cutover 6 與 Tier 0 前置 2，− §6 那條被 TC-CUT-001 取代的舊遷移項。

> 章節編號沿用舊有 §1–§8 未動（qa-reports 與藍圖有引用）；cutover 區塊改用不編號的 ⭐ 標題插在 §0 之後。

> **Tier 1 的專用 profile 規則**：cutover 只在「偵測到舊 IDB 存在」時跑一次，跑完就 `deleteDatabase`。
> 若先做 Tier 2 的匯入／還原測試，同一 profile 的 IDB 早被清掉，Tier 1 就再也測不到。
> → 開一個乾淨的 Chrome 使用者設定檔專跑 Tier 1，其餘 Tier 用另一個 profile。

建議切三次做：**第一次 Tier 0+1（約 55 分）** → 第二次 Tier 2+3（約 2.5 小時）→ 第三次 Tier 4+5。

---

## 0. 前置（Tier 0）
- [x] `npm test` 全綠（2026-08-10 複驗：**27 suites / 304 tests**，0 failed、0 skipped，exit 0）
- [x] `npm run package` 重新產出 **`dist/fan-fan-ba-v1.10.0.zip`**，並以 `dist/pkg/` 載入測試
      → 2026-08-10 13:24 重打包，3104471 bytes；`diff -rq . dist/pkg` **逐檔與工作區一致**
      ⚠️ **陷阱**：`dist/` 原本就有一顆 2026-07-29 的 `v1.10.0.zip`，manifest 版本號看起來對，
      但 `vocabulary-store.js` / `options.js` 落後 07-30 那輪。**版本號相同不代表內容是新的，一律重打包。**
- [x] 擴充功能顯示 **v1.10.0**；背景 Service Worker console 0 error
      → pkg manifest 為 1.10.0；p1/p2/p3 三個 profile 的 SW console 皆無紅色錯誤（DevTools 顯示 `No Issues`）

---

## ⭐ Tier 1 — cutover 一次性資料層遷移（v1.10.0，**不可逆**）

> 2026-08-10 新增。WS-E 的 T-A1 把單字本從「IndexedDB ＋ storage.local 鏡像」雙存放收斂成
> **mirror-only**，升級後第一次啟動 Service Worker 會把舊 IDB 併進鏡像然後 `deleteDatabase`。
> 這是整個 v1.10.0 唯一**弄錯就真的丟使用者單字本**的路徑，而先前的 QA 輪完全沒有覆蓋它。
>
> **實作對照**（`vocabulary-store.js`，寫這節時逐行核對過）：
> - IDB：DB `fan-fan-ba-vocabulary` / object store `items`（keyPath `id`）
> - 鏡像鍵 `fanFanBaVocabularyItems`／舊 marker `fanFanBaVocabularyIndexedDbMigratedAt`
> - 合併前快照 `fanFanBaVocabularyItemsPreCutoverBackup`（**write-if-absent**，30 天 TTL）
> - 勝負規則：`effectiveTimestamp = max(lastSeenAt, reviewedAt)`，**嚴格較新才勝**（平手鏡像勝）
> - 守門：寫回後比對 key 集合相等 ＋ IDB 勝出條目時戳相符，**通過才刪庫**；不過則不刪、下次啟動重試

### 造舊 IDB 狀態（背景 Service Worker 的 DevTools console）

```js
// 造一顆「升級前」的舊 IDB：一筆兩邊都有（IDB 較新）、一筆只有 IDB
const db = await new Promise(res => {
  const r = indexedDB.open('fan-fan-ba-vocabulary');
  r.onupgradeneeded = () => r.result.createObjectStore('items', { keyPath: 'id' });
  r.onsuccess = () => res(r.result);
});
const tx = db.transaction('items', 'readwrite').objectStore('items');
tx.put({ id: 'en:shared', word: 'shared', lastSeenAt: '2026-08-01T00:00:00.000Z' });  // 較新，應勝出
tx.put({ id: 'en:idbonly', word: 'idbonly', lastSeenAt: '2026-01-01T00:00:00.000Z' }); // 只有 IDB，應併入
db.close();
// 鏡像端放同 id 的較舊版本
chrome.storage.local.set({ fanFanBaVocabularyItems: {
  'en:shared':  { id: 'en:shared',  word: 'shared-OLD', lastSeenAt: '2026-07-01T00:00:00.000Z' },
  'en:mirroronly': { id: 'en:mirroronly', word: 'mirroronly', lastSeenAt: '2026-07-01T00:00:00.000Z' }
} });
```

造完 **reload extension**（`chrome://extensions` → 重新整理鈕）觸發 SW 啟動掃描。

### 檢查項

- [x] **TC-CUT-001 合併正確**：reload 後查 `fanFanBaVocabularyItems` → 三筆都在；
      `en:shared` 的 word 是 **`shared`（IDB 較新的那版）**、不是 `shared-OLD`；`en:idbonly` 沒有消失
- [x] **TC-CUT-002 舊庫已刪**：DevTools → Application → IndexedDB → **`fan-fan-ba-vocabulary` 不存在**；
      且 `fanFanBaVocabularyIndexedDbMigratedAt` 這個 marker 也被清掉
- [x] **TC-CUT-003 合併前快照有寫**：`fanFanBaVocabularyItemsPreCutoverBackup` 存在，
      `items` 是**合併前的鏡像內容**（只有 `en:shared`(OLD) 與 `en:mirroronly`，**不含** IDB 的兩筆），`savedAt` 是剛才
- [x] **TC-CUT-004 平手時鏡像勝**：另起乾淨 profile，兩邊放**同 id 且時戳完全相同**的條目（值不同）→ reload
      → 留下來的是**鏡像那版**（嚴格較新才換人，平手不動）
- [x] **TC-CUT-005 冪等重試**：reload 後 IDB 已刪 → **再 reload 一次** → 不報錯、單字本內容不變、
      不會又生出一份 PreCutover 快照（write-if-absent）
- [x] **TC-CUT-006 全新安裝不受影響**：全新 profile 直接裝 v1.10.0（沒有舊 IDB）→
      單字本可正常存取，**不會憑空生出** `fan-fan-ba-vocabulary` 這個 DB，也不會寫 PreCutover 快照

> **跑完 Tier 1 才能往下做**——TC-CUT-002 一旦通過，這個 profile 的 IDB 就不存在了，
> 004/005/006 各自需要新的乾淨 profile。

### 2026-08-10 執行結果：**6/6 PASS**（真實 Chrome 151.0.7922.77，三個拋棄式 profile）

profile 用 `--user-data-dir="C:\tmp\ffb-qa\p{1,2,3}"` 開，擴充以「載入未封裝項目」指向 `dist/pkg`。
（`--load-extension` 這個 flag **Chrome 151 已不支援**、靜默忽略，只能走 UI 載入。）

| profile | TC | 實測 |
| :-- | :-- | :-- |
| p1 | 001 | 合併後 `en:idbonly,en:mirroronly,en:shared` 三筆齊；`en:shared.word === 'shared'`（IDB 較新版勝出）|
| p1 | 002 | `indexedDB.databases()` 已無 `fan-fan-ba-vocabulary`；marker 為 `undefined` |
| p1 | 003 | 快照存在且內容為合併前鏡像（`en:mirroronly,en:shared` 且 word 是 `shared-OLD`）；`savedAt=2026-08-10T06:11:09.769Z`（UTC，台北 14:11）|
| p1 | 005 | 二次 reload 後 `savedAt` **未變**（write-if-absent 有效）、單字本內容不變、未重建庫 |
| p2 | 004 | 同 id 同時戳 `2026-07-15T00:00:00.000Z`，留下的是 `from-MIRROR` → 比較確為嚴格 `>`；舊庫仍被刪 |
| p3 | 006 | `存在的 DB = []`；PreCutover 與 marker 皆 `undefined`；`upsertItem`→`listItems` 讀寫往返正常 |

**還沒驗到的**：`onblocked`（有其他分頁佔住舊 DB 時 `deleteDatabase` 會卡住）走的是
fire-and-forget 出佇列鏈、下次啟動補刪的路徑——三個 profile 都只有單一 SW context，沒有觸發到。
屬低機率且設計上已不阻塞 CRUD，未另闢 TC。
**2026-12-08 補契約測試**（`tests/vocabulary-store-cutover.test.js`）：模擬刪庫只觸發 `onblocked`、庫仍在，鎖住三件事——
①同一次啟動的 CRUD 不被卡住、後續寫入照常；②下次啟動冪等補刪（備份鍵不覆寫、不回滾鏡像）；③佔用解除後不再刪、清 marker。
另一條鎖 `deleteDatabase` 直接 throw 時 cutover 不 reject。把刪庫改成「等刪完才繼續」的突變會讓新案變紅。
真瀏覽器多 context 佔用的自然情境仍未跑過；KAKA 12-08 裁決接受現狀結案，不另闢 TC。

---

## 2026-07-24 Phase 0-C～4-B 稽核結果

- 結果：60 TC｜32 PASS｜4 FAIL｜24 SKIP。
- 2 個 P1：`QA-P1-001` 收藏／紀錄面板透明；`QA-P1-003` 375px 浮球展開仍被右側裁切。
- 1 個 P2：`QA-P2-002` Options 啟動時發生 `LAST_VOCAB_BACKUP_KEY` TDZ。
- SKIP 不算通過：真實 AI / TTS API Key、Google OAuth / Drive、Obsidian 與 install/update 事件仍待人工。
- 主整合報告與原始結果：2026-11-11 起移出公開 repo，存於知識庫 `40_Todo/archive/fan-fan-ba-repo-history/`的 `qa-reports/`（`fan-fan-ba-qa-report-20260724.html`、`phase1-2-results.json`）

---

## 2026-07-28 三缺陷修補與待人工回歸（Tier 3）

三個開放缺陷已修，`npm test` 26 suites / 249 tests 全綠（0 failed、0 skipped）。
自動化能鎖住的部分已進測試，**下列真實瀏覽器回歸只有你能跑**：

- [x] `TC-F3-001` / `TC-F3-005`：一般 HTTPS 頁 → 浮球 →「收藏 / 紀錄」→ 面板**實心可見且可點**，能進單字本與最近查詢
      （自動化已鎖：`tests/content/floating-ball.test.js` 驗 `.g-show` 有加上；但透明度是 computed style，jsdom 驗不到）
- [x] `TC-F3-002` 通過（歷史回看＋SRS）；`TC-F3-004` **5/5 通過**——初驗 4/5，CSV 公式注入那條修完複驗才全過
      （詳見下方〈2026-08-13 TC-F3-004 執行結果〉）
- [x] `TC-E3-003`：開 options 頁 → DevTools console **無** `Cannot access 'LAST_VOCAB_BACKUP_KEY' before initialization`，
      且「單字本備份」區塊看得到「尚未匯出過…」或「上次備份：N 天前」提醒
      （自動化已鎖：`tests/options.test.js › vocabulary backup startup`）
- [x] `TC-F2-005`：375×812 真實裝置 / DevTools 裝置模擬 → 浮球主球與收藏 / **單字高亮** / 全文翻譯 / 設定鈕**完整在畫面內**，
      （2026-07-28 接線輪新增第 4 顆鈕；量測 harness 的控制項清單要一起改成四顆）
      且在 481px 以上的桌機視窗，浮球靜置時仍維持右側半藏（沒被這次修改弄丟）

### QA-P1-003 的量測方式（jsdom 量不到 bounding box，改用瀏覽器實測）

`tests/content/css.test.js` 只能鎖住 CSS 規則沒被刪掉，實際像素位置要這樣量：
把 `content.css` 與 `content/{site-policy,state,dom,floating-ball}.js` 內嵌成一頁 harness，
用 Playwright 設 375×812，讀四個控制項的 `getBoundingClientRect().right - window.innerWidth`。

2026-07-28 實測（修前 → 修後）：

| 控制項 | 修前・靜置 | 修後・靜置 | 修後・展開 |
| --- | --- | --- | --- |
| 主球 `.ffb-ball-main` | 溢出 +24.0px | 0px | 0px |
| 收藏 / 全文翻譯 / 設定 | 各溢出 +15.4px | −8.6px（在畫面內） | −8.0px |

桌機 1280px 對照：靜置仍 `translateX(24px)`（半藏保留）、展開 `translateX(0)` 溢出 0px。

---

## 2026-07-28 半接線 6 條接線完工 — 待人工驗（Tier 3）

六個原本零 production caller 的函式已接上呼叫端，`npm test` 249 → 273（26 suites 全綠、0 skipped）。
**自動化只驗到「有呼叫、狀態有寫入、UI 入口存在且可見」；下面這些只有真實瀏覽器 / 外部 App 驗得了。**

### 收藏 → Obsidian 自動匯出（manual gate，**尚未驗證**）
- [x] 設定頁填好 Obsidian Vault 與資料夾 → 選字翻譯 → 結果卡按「收藏」
      → 按鈕變「**已收藏並匯出**」，且 Obsidian 週記 `YYYY-W##.md` **真的多出**該單字區塊
      （自動化只鎖到：收藏成功會呼叫匯出、狀態機正確；`obsidian://` URI 有沒有真的被 Obsidian 接走驗不到）
      → **2026-11-20 補驗（模擬 provider＋臨時測試 vault；擴充產生的 URI 由系統轉交 Obsidian）**：選字 → 字典卡按收藏，按鈕變「已收藏並匯出」，擴充送出 1 個 `obsidian://advanced-uri`（含 filepath、data、mode=append、newline、vault）。把這個 URI 原封不動交給系統後，測試 vault 的 `FFB-QA/2026-W47.md` 多出完整的 `### serendipity` 區塊（詞性、音標、涵義、解釋、例句、來源、Tags）。**未涵蓋**：Chrome 把 `obsidian://` 交給系統那一步。Chrome for Testing 試了兩種方法都沒交出去（預先在 profile 允許協定也沒用），改由系統直接轉交；日常 Chrome 會先跳「要開啟 Obsidian 嗎」確認框
- [x] 未設定資料夾時按鈕停在「已收藏」，不謊報匯出
- [x] 同一個字在別的頁面再收藏一次 → **週記不會多出第二份**（已匯出過就不重複 append）
      → **2026-11-20 補驗（模擬 provider＋臨時測試 vault；擴充產生的 URI 由系統轉交 Obsidian）**：另一頁同一個字，卡片一開就是「已收藏」，再按一次後擴充沒有再送 URI（0 個）；週記裡 `### serendipity` 始終只有 1 個
- [x] 浮球 →「收藏 / 紀錄」→ 單字本，該筆顯示「已匯出」badge

### 浮球單字高亮開關
- [x] 浮球展開 → 上組出現 🖍 高亮鈕（在「收藏 / 紀錄」下方），點一下頁面內已收藏單字變黃底 `mark`，
      hover 顯示釋義 tooltip；再點一下還原原文
      → **驗這條前先確認 `vocabularyHighlightMode` 是關的**，否則第一次點其實是關閉、會拿到假 FAIL（2026-08-13 踩過）
- [x] 重新整理頁面後高亮狀態被記住（存 `chrome.storage.sync` 的 `vocabularyHighlightMode`）
- [x] **375×812 回歸**：浮球展開時四顆鈕（收藏 / 高亮 / 全文翻譯 / 設定）**完整在畫面內**，
      沒有重演 QA-P1-003；把浮球拖到畫面最上緣與最下緣，選單也**不被裁掉**

### 全文翻譯：Shadow DOM / iframe / SVG 收集（一律只回報，不就地翻譯）

> 2026-07-28 產品裁決：shadow root 吃不到 `content.css`，塞譯文進去只會是沒樣式的裸文字、
> 且「只看譯文 / 只看原文」模式對它不生效，因此**不注入譯文，只在面板提示**。

- [x] 開含 open Shadow DOM 內文的網頁（web component 文件站）→ 全文翻譯 →
      **web component 內不出現任何譯文區塊**，面板嵌入提示顯示「web component 內文 N 段」
- [x] 該提示的 N 與頁面實際可讀段落數相符；~~用選取翻譯仍能翻 web component 內的文字~~
      → **後半句未涵蓋**（選取翻譯要真的打 API），只驗了 N 相符
- [x] 只有 shadow root、內容全是按鈕 / 控制項的頁 → 提示列**不出現**（不多嘴）
- [x] 開含跨來源 iframe ＋ SVG 圖表的頁 → 面板嵌入提示顯示
      「嵌入框架 N 個（M 個讀不到）、圖表文字 K 段」，數字與頁面實際情況相符
      → **「讀不到」只算 `data:`／`about:` 這類 unsupported-scheme**；跨來源 http iframe 被判 `ready`
      （走 frame-script bridge，擴充也注入該 frame），要驗 M>0 得放一個 `data:` iframe
- [x] 沒有嵌入內容的純文字頁 → 該提示列**不出現**

### 2026-08-13 TC-F3-004 執行結果：**4/5 子檢查 PASS，1 條 FAIL（CSV 公式注入）**

環境同下節（automation-driven，p2 profile）。前置＝5,000 筆單字本，含 7 顆惡意樣本：
emoji、RTL override（`‮`）、`=cmd|' /C calc'!A0`、`<img src=x onerror=...>`、`<script>`、5,000 字超長字串、`a,b"c`。

| 子檢查 | 結果 | 實測數字 |
| :-- | :-- | :-- |
| 5,000 筆下 UI 不卡死 | **PASS** | 開「全部」分頁 2,989ms／渲染 5,000 列；搜尋 515ms→1 筆；切複習狀態 917ms |
| UI 不執行惡意內容 | **PASS** | `window.__ffbXss`／`__ffbXss2` 皆 `undefined`；結果卡內注入 `img` 0 個、`script` 0 個；HTML 以字面文字顯示 |
| 快速重複收藏不爆增 | **PASS** | 20 次**並發** upsert 同一 id → 總筆數僅 +1（5000→5001），`count` 依規則合併成 20（序列化佇列有效）|
| 高亮不污染互動元件 | **PASS** | 文章內 2 個；表單 0／`<pre><code>` 0／翻翻吧自身 UI 0；未超過 `maxMarks=80` |
| CSV 公式前綴防護 | **FAIL** | 見下 |

**✅ 該缺陷已於同日修復並複驗**（KAKA 裁「修」）：`escapeVocabularyCsvCell` 對 `=` `+` `-` `@`
（含前導 tab／CR）開頭的值補 `'` 前綴，**順序是先補前綴再引號包裹**，含逗號的惡意值才會變成 `"'=..."`。
- 單元測試：新增 `prefixes formula-leading CSV cells…`，全套 **27 suites／305 tests**（304→305）passed、0 failed、0 skipped
- **反向驗**：把那行前綴拿掉 → 該案精準變紅（`1 failed, 9 passed`），還原後全綠 → 測試確實鎖得住
- **瀏覽器複驗（重打包 `dist/pkg` 後）**：同一條 fixture 的剪貼簿輸出變成 `'=cmd|' /C calc'!A0,...`，
  TC-F3-004 五項子檢查 **5/5 PASS**

以下為修復前的原始記錄，保留當證據：

**🔴 已重現的缺陷（修復前）：「複製今日 CSV」沒有公式注入防護**

- **觸發**：單字本存在 word 為 `=cmd|' /C calc'!A0` 的條目（createdAt 為今日）→ 浮球 → 單字本 → 按「複製今日 CSV」
- **剪貼簿輸出原文**：`=cmd|' /C calc'!A0,,,惡意樣本,,,2026-08-13T07:52:20.141Z,1`
- **根因**：`content/vocabulary.js` 的 `escapeVocabularyCsvCell` 只處理 `"`／`,`／換行，**未對 `=` `+` `-` `@` 開頭的值加 `'` 前綴**
- **界線（別誇大）**：只驗到**輸出層無防護**，**沒有**在 Excel 實際執行那條 DDE，也不打算做；風險路徑是「使用者自己把 CSV 貼進 Excel／Sheets」
- **XLSX 匯出無此問題**：`buildXlsxWorkbook` 以 `t="inlineStr"` 寫格，Excel 一律當字串
  → **2026-09-13 已不適用**：XLSX 匯出整條移除、改為完整 CSV 匯出（見 `CHANGELOG.md` 同日條目）。上面這句當時也**沒有拿真 Excel 驗過**，只是依 OOXML 規格推論；換成 CSV 後走的是已有防護的那條路。
- **處置未定**：修不修屬 KAKA 決定（改動會影響匯出內容格式，且與送審時程相關）

### 2026-08-13 執行結果（Tier 3 可自動化部分）：**14 格打勾**（含 TC-F3-004 修完後補勾那格）

**⚠️ 證據等級同 Tier 2 後半：automation-driven（Playwright 驅動 p2 已載入的擴充），不是人眼手動 QA。**
**前提：p2 沒有設定任何 API key／provider／Obsidian vault**（只驗存在、未讀值），所以全文翻譯請求全數失敗
（面板顯示「已完成 0/4 · 失敗 4」）——但嵌入提示是 `startPageTranslationBeta()` 一開頭就跑 collector 產生的，
**在任何 API 呼叫之前**，因此 5 條嵌入提示驗得成立。

| 案 | 對應清單項 | 結果 | 實測證據 |
| :-- | :-- | :-- | :-- |
| T1 | TC-F3-001/005 | **PASS** | 桌機與 375 皆 `opacity=1`（QA-P1-001 當時是 0）；單字本與最近查詢都進得去 |
| T2 | TC-F3-002 | **PASS** | 歷史 3 筆、回開結果卡渲染字典卡；點「已記得」後 `learning→known`、`reviewedAt`／`nextReviewAt`（+7 天）同步更新 |
| T3 | TC-E3-003 | **PASS** | 載入到切分頁全程 console error 0 筆（TDZ 0 筆）；備份提醒文字可見 |
| T4 | TC-F2-005 | **PASS** | 375 靜置主球溢出 0px；展開五控制項 −2〜−8px（全在畫面內）。桌機 1280 靜置主球右緣**超出 24px＝半藏仍在** |
| T5 | 高亮鈕開關 | **PASS** | `mode {}→auto`；mark 2 個、tooltip 出現、再點歸 0；**表單與 `<pre><code>` 內 0 個**（高亮沒污染互動元件）|
| T6 | 高亮狀態記憶 | **PASS** | `storage.sync.vocabularyHighlightMode="auto"`；重整後自動高亮 2 個 |
| T7 | 高亮 375 回歸＋拖曳 | **PASS** | 四鈕溢出 −8.1〜−8.5px；拖到上緣選單 `top=76`（未裁）、拖到下緣底部溢出 −690px（未裁）|
| T8 | Obsidian 不謊報 | **PASS** | vault/folder 皆未設定；按前「收藏」（enabled）→ 按後「**已收藏**」，未出現「已收藏並匯出」，且字確實寫進單字本 |
| T9 | 已匯出 badge | **PASS** | 有 `obsidianExportedAt` 的顯示 badge、沒有的不顯示 |
| B1 | shadow 不注入譯文＋提示 | **PASS** | 提示「web component 內文 3 段」；shadow root 內譯文區塊 **0 個** |
| B2 | N 與實際相符 | **PASS** | N=3＝fixture 實際 3 段（選取翻譯子條未涵蓋）|
| B3 | 只有控制項 → 不多嘴 | **PASS** | 提示未出現 |
| B4 | iframe＋SVG 數字 | **PASS** | 「嵌入框架 2 個（1 個讀不到）、圖表文字 2 段」＝fixture 實際（http iframe 1＋`data:` iframe 1＋SVG 文字 2）|
| B5 | 純文字頁 → 不出現 | **PASS** | 提示未出現 |

**這輪三個假 FAIL 全是 harness 問題，記著別重犯**：①高亮案沒先歸零 `vocabularyHighlightMode`，第一次點變成「關閉」→ mark 0
②Obsidian 案用了**已在單字本裡**的字，字典卡開場就是 disabled 的「已收藏」，按不下去 ③歷史 fixture 沒給可 JSON parse 的
`dictData`，結果卡 fallback 成純文字版面、根本沒有收藏鈕（收藏鈕只在 `action=translate` ＋選字 ≤20 字 ＋ result 可 parse 時才渲染）。

**剩下 5 項（2 格 Obsidian ＋ 3 格摘要）＋ 半格 TC-F3-004 需要你**：Obsidian 那兩條要真的 App 接 `obsidian://`；
摘要三條要真的譯出 N 段＝需要 API key（計費＋外連），屬你的決定。

> **⛔ 2026-08-14 KAKA 裁決：QA profile 不配 API key。** 下面這節（以及其他需要真實翻譯結果的項目）
> **不會被 e2e 涵蓋，也不會有人幫你自動化**——要驗只能你本機拿真 key 手動跑，或接受長期不驗。
> 別再把它們當「等配了 key 就能收掉」的待辦。

### 全文翻譯：本頁學習摘要
- [x] 全文翻譯跑完 → 面板下方出現「本頁重點 · 已譯 N 段」，含 ≤3 條關鍵句與生字候選，
      **實心可見可捲動**（不是透明死區塊）
      → **2026-11-20 補驗（automation-driven／模擬 provider：真 Chrome＋真擴充，SW 的 fetch 換成固定回應，不用真 key、不連外）**：標題「本頁重點（已譯 7 段）」、關鍵句 3 條、生字列出；高 132px、opacity 1、實心背景 rgb(248, 250, 243)、本身 overflow-y:auto 可捲動
- [x] 翻譯進行中不先亮摘要；按「還原」後摘要跟著消失
      → **2026-11-20 補驗（automation-driven／模擬 provider：真 Chrome＋真擴充，SW 的 fetch 換成固定回應，不用真 key、不連外）**：回應刻意放慢，有 loading 期間摘要始終不可見；按「還原」後摘要與譯文區塊都移除
- [x] 中日文為主的頁面：生字候選也要抓中日文（2026-11-24 KAKA 裁決，原本只抓英文）
      → **2026-11-20 補驗（automation-driven／模擬 provider：真 Chrome＋真擴充，SW 的 fetch 換成固定回應，不用真 key、不連外）**：中文夾英文的頁面（模擬譯文照抄原文，等同中文頁譯成中文時英文詞原樣保留），生字區為「backlog ×1、dashboard ×1、inventory ×1」，日文段落沒有被抓。
      → **2026-11-24 改版後複驗（automation-driven／模擬 provider，同上；build `455ce2ef8f49`）**：KAKA 裁決要抓中日文，生字也改從原文抓。日文頁列出「旅館 ×2、温泉 ×2、オンライン、予約、富士山、新幹線…」、中文頁「庫存 ×2、採購、倉儲…」，英文頁譯成中文後仍是英文原文詞、沒有混入譯文。細節見 `CHANGELOG.md` 2026-11-24

---

## 2026-07-30 單字本資料層三塊 — 待人工驗（Tier 2，資料遺失類）

`mergeEntry` 勝方判定改時間優先、本機兩槽自動快照、options 頁快照還原入口。
`npm test` 273 → 304（27 suites 全綠、0 skipped），且兩輪 red-team 打出來的邊界都有測試鎖住。
**自動化驗的是 mock 之上的邏輯與訊息契約；下面這些要真的 chrome.storage 與真的按鈕才算數。**

> **造狀態的捷徑**：快照 24 小時才輪替一次，等不了就直接在 background service worker 的
> DevTools console 塞。兩個鍵是 `fanFanBaVocabularyItemsSnapshot`（最近）與
> `fanFanBaVocabularyItemsSnapshotPrev`（較舊），格式 `{ savedAt: ISO字串, items: { id: 條目 } }`：
> ```js
> chrome.storage.local.set({ fanFanBaVocabularyItemsSnapshotPrev:
>   { savedAt: new Date(Date.now() - 36e5 * 30).toISOString(), items: { 'en:probe': { id: 'en:probe', word: 'probe' } } } })
> ```
> 塞完重開 options 頁（按鈕在載入時渲染，不會即時更新）。

> **多 profile 並行時的前置條件（2026-08-10 教訓）**：貼驗證腳本前先確認這個 DevTools
> 對應的是哪個 profile。同時開著 p1/p2/p3 時很容易在 reload 後點到別人的卡片，
> 而「這個 profile 從來沒有快照」讀出來的值會長得很像缺陷（見本節末〈未重現的觀察〉）。

### 快照還原入口（options → 單字本備份 / 還原）
- [x] 全新安裝、還沒存過任何字 → **不出現任何還原按鈕**，說明文字也不出現（不對空手的人喊「可以還原」）
- [x] 存幾個字、隔天再存一個 → 出現「還原最近快照（時間・N 個單字）」，時戳與筆數**與實際相符**
- [x] 兩槽都有時出現兩顆（最近 / 較舊），較舊那顆的時戳確實比較早
- [x] **還原採合併**：先刪掉幾個字 → 按還原 → 被刪的字回來了，**而還原後才新增的字沒有消失**
- [x] 還原後複習進度不倒退：把某字標成「已熟」→ 按還原（快照裡它還是 learning）→ **仍然是已熟**
- [x] 還原完狀態列顯示「已從快照還原：補回 X、更新 Y，目前共 Z 個單字」，數字合理
- [x] **還原不吃掉救援槽**（第二輪 F4）：連按兩次還原 → 兩槽內容與時戳**都沒被動過**
      （還原是非破壞性動作，不該拿救援槽去備份它的前態）

### 跨裝置 / 換機匯入（`mergeEntry` 修復）
- [x] A 機把某字標「已熟」→ B 機同一個字遇到很多次但還是 learning → 把 A 的 JSON 匯進 B
      → 該字在 B **變成已熟**（舊版會因為 B 的 `count` 較高而把 A 較新的複習進度整組蓋掉）
- [x] 反向也對：把**較舊**的備份匯進已經複習過的機器 → 複習進度**不被回滾**，但遇到次數取兩邊較大值
- [x] 匯入後單字本排序（最後遇到時間）看起來正常，沒有莫名跳到最舊
      → **要看「全部」或「最近遇到」分頁**：面板預設分頁是「今日複習」（`renderFloatingVocabularyPanel`
      的 `filter = 'review'`），走複習佇列順序、本來就不照 `lastSeenAt`，別誤判成排序壞掉（2026-08-13 踩過）

### 零收穫匯入不吃掉快照（第二輪 F1，**資料遺失類，重點測**）
- [x] 造一個空備份檔 `{"app":"fan-fan-ba","schema":"vocabulary","items":{}}` → 匯入
      → 顯示「備份內沒有可匯入的單字」，且**兩槽快照都還在**
      （實際狀態列有前綴：`匯入失敗：備份內沒有可匯入的單字`，是預期不是缺陷）
- [x] 條目全都缺 `word` 的舊檔匯入 → 同樣被擋、快照仍在
- [x] 最惡劣情境走一遍：把單字全部逐一刪掉（本機空了）→ 匯入上面那個空檔
      → **快照沒有被清掉**，接著按還原真的救得回來（這正是快照唯一該發揮作用的時刻）
- [x] 對照組：匯入**有內容**的正常備份 → 匯入前的狀態仍會被備份一份（匯入帶進外部資料，前態值得留）
      → 驗這條**必須先重載擴充**：`snapshotCheckedAt` 是 SW 記憶體變數，前一案看過 fresh 快照後
      24 小時內不會再輪替，不重載會拿到假 FAIL

### 只能用 DevTools 造狀態的兩條（沒有 UI 路徑，驗不了就註明跳過）
- [x] **未來時戳會被重錨**（第二輪 F2）：把 `savedAt` 塞成明天 → 重載 extension（觸發 SW 啟動掃描）
      → 該筆的 `savedAt` 變成「現在」、**items 一個都沒少**（採重錨不採刪除：那可能是唯一的救援資料）
- [x] **30 天保留上限**：把 `savedAt` 塞成 40 天前 → 重載 extension → 該槽**被清掉**；
      另一槽若還在保留期內則不受影響（兩槽各自獨立判斷）
- [~] **清空連帶刪快照**：不適用。`replaceAll` 的 `clearing` 參數從未有呼叫端，已於 2026-11-11 刪除；
      將來加「清空單字本」鈕時另開明確 action 並重開此條。**維持跳過，不計為通過。**

### 2026-08-13 執行結果（Tier 2 後半，匯入 7 項）：**7/7 PASS**

**⚠️ 證據等級：automation-driven，不是人眼手動 QA。** 用 Playwright 1.61.1（借 `claudio/node_modules`）
`launchPersistentContext` 開 **p2 profile 裡已載入的未封裝擴充**（真 Chrome、真 SW、真 options 頁與真浮球面板）。
真實 UI 路徑：匯入送進真的 `#vocabularyImportFile`（同一個 change handler）、B3 的刪除點真的
`[data-vocab-delete]`、還原點真的 `#vocabularySnapshotActions` 按鈕。**唯一繞過的是 OS 檔案選取對話框**
（`setInputFiles` 直接餵檔）。要人眼簽收的版面觀感不在此輪，跑批腳本在 session scratchpad、未進版控。

| 項 | 內容 | 結果 | 實測證據 |
| :-- | :-- | :-- | :-- |
| A1 | A 機已熟 → 匯進 count 250 的 learning B 機 | **PASS** | 「新增 0、更新 1，共 1」；`status=known`、`count=250`、`reviewedAt=2026-08-09`、`nextReviewAt=2026-08-16`、`createdAt=2026-05-01`（較早）、`lastSeenAt=2026-06-05`（較新）|
| A2 | 較舊備份匯進已複習過的機器 | **PASS** | `status` 仍 `known`、`reviewedAt` 仍 `2026-08-09`（未回滾）；`count` 1→250（取較大）|
| A3 | 匯入後排序正常 | **PASS** | 資料層與面板「全部」分頁皆 `control(08-10) > merge(06-05) > oldest(01-01)`；預設「今日複習」分頁為 `oldest, control, merge`＝複習佇列順序（非缺陷，見上方註記）|
| B1 | 空 items 備份 | **PASS** | 「匯入失敗：備份內沒有可匯入的單字」；兩槽 `savedAt`／筆數逐欄相同（current 2 筆、prev 1 筆）|
| B2 | 條目全缺 `word` | **PASS** | 同上訊息；兩槽未變 |
| B3 | 刪光 → 匯入空檔 → 還原救回 | **PASS** | 浮球面板逐一刪 3/3 → `list=0` → 匯入被擋 → 快照仍 3 筆且 `savedAt` 未動 → 「已從快照還原：補回 3、更新 0，共 3」→ 三字全回 |
| B4 | 對照組：正常備份會備份前態 | **PASS** | 「新增 1、更新 0，共 2」；current 輪替成當下、內容＝匯入前的 `en:before`，原 30 小時前那份擠到 prev 未遺失 |

**跑批自己踩到的兩個量測坑（產品沒問題，記著別重犯）**：①連續兩案的成功訊息**字字相同**，
用「狀態列文字有沒有變」當完成訊號會永遠等不到 → 改成先清空再等非空；②`#vocabularyBackupStatus`
沒字時零尺寸，Playwright 判 hidden，不能拿它當分頁就緒探針 → 改用 `#btnImportVocabulary`。

### 2026-08-10 執行結果（Tier 2 前半）：快照還原 7/7、DevTools 造狀態 2/2 PASS + 1 跳過

環境同 Tier 1（Chrome 151.0.7922.77，`--user-data-dir` 拋棄式 profile）。

| 段落 | 結果 | 實測重點 |
| :-- | :-- | :-- |
| 快照還原入口 7 項 | **7/7 PASS**（p3 跑空手案、p1 跑其餘 6 項）| 造兩槽（最近 2h／3 筆、較舊 30h／1 筆）＋現況 3 筆；還原後狀態列「補回 1、更新 2，共 4」，被刪的 `en:deleted` 回來、還原後新增的 `en:newone` 沒消失、已複習到 `known` 的 `en:progress` 沒被快照回滾成 `learning`；連按兩次還原後兩槽 savedAt 與筆數皆未變 |
| 未來時戳重錨（D-1）| **PASS** | `savedAt` 設 +24h → reload → 重錨成當下、items 仍 3 筆 |
| 30 天上限（D-2）| **PASS** | 另一槽設 40 天前 → reload → 該槽移除，重錨那槽不受影響（兩槽獨立判斷成立）|
| 清空連帶刪快照（D-3）| **跳過** | 無 UI 觸發者，維持原判 |

**未重現的觀察（不列為缺陷）**：D 段首次執行時，驗證腳本回報兩槽皆為 `undefined`。
之後以**乾淨序列重跑 2 次皆正常**（其中一次刻意保持 options 頁開著，用來測試「設定頁污染」假設——
**該假設被推翻**）。回頭比對，那四個布林值與「在一個從未產生過快照的 profile 上執行驗證」的輸出完全一致，
最可能是 reload 後重開 DevTools 時點到了另一個 profile 的卡片；但**無法回溯證明**，故僅記錄、不判缺陷、
不修改任何斷言。前置條件已補在本節開頭。

---

## 1. v1.9.6 — frame-split（Tier 4；legacy 批次內最高風險）
- [x] 開含**跨來源 iframe** 的長文頁（嵌 YouTube / 廣告 / Disqus 的新聞）：浮球**只在主頁面一顆**，iframe 內不長球
      → 08-13 實測：主頁 1 顆、同源＋跨來源兩個子框架各 0 顆
- [x] 在 **iframe 內選取文字** → 工具列仍跳出、能翻譯（frame-split 不該弄壞這條）
      → **工具列已驗**（跨來源 iframe 內確實跳出）；**「能翻譯」需 API key，未涵蓋**故不勾
      → **2026-11-20 補驗（automation-driven／模擬 provider：真 Chrome＋真擴充，SW 的 fetch 換成固定回應，不用真 key、不連外）**：跨來源 iframe（127.0.0.1 另一個 port）內選字按翻譯，iframe 內結果卡出現完整串流譯文
- [x] 主頁選取文字 → 工具列 / 結果卡正常
      → **工具列已驗**（3 顆按鈕、可見）；譯文結果需 API key，未涵蓋
      → **2026-11-20 補驗（automation-driven／模擬 provider：真 Chrome＋真擴充，SW 的 fetch 換成固定回應，不用真 key、不連外）**：主頁選字按翻譯，結果卡出現完整串流譯文
- [x] 敏感頁（accounts.google.com 登入頁）→ 整支不啟用、無浮球
      → 08-13 實測（只載入頁面、未登入）：HTTP 200，浮球／工具列／結果卡皆 0

## 2. v1.9.6 — 訊息硬化（Tier 4）
- [ ] 設定 Obsidian Vault → 結果卡存入 Obsidian → 正常開啟、存入後切回原分頁（只允許 `obsidian://`）
      → **2026-11-20 補驗（模擬 provider＋臨時測試 vault；擴充產生的 URI 由系統轉交 Obsidian）**：段落譯文按「存入 Obsidian」：提示「✓ 已送出到 Obsidian：FFB-QA/2026-W47.md」，擴充送出 1 個 URI，交給系統後週記多出 1 個 `### 翻譯` 區塊。**「存入後切回原分頁」需要 Chrome 真的把協定交出去才驗得到，這段未涵蓋**，故不勾
- [x] 浮球「設定」→ 正常開設定頁
      → 08-13 實測：開出 `chrome-extension://<id>/options.html`、分頁鈕存在。
      **注意 `openOptionsPage()` 會聚焦既有的設定分頁而不是開新的**，驗這條前要先關掉已開的設定頁

## 3. v1.9.6 — web_accessible_resources（`use_dynamic_url`）（Tier 4）
- [x] 結果卡 / 浮球品牌字型（jf-openhuninn）正常載入、浮球 icon 正常（沒變系統預設醜字）
      → 08-13 實測：`jf-openhuninn` FontFace 狀態 `loaded`、`fonts.check`=true、字型請求 200、結果卡
      `font-family` 為 jf-openhuninn、icon 元素存在。**驗錯地方會白忙**：品牌字型只套 `#gemini-result-card *`，
      `#fanfanba-floating *` 是刻意用系統字型；而且字型「用到才載入」，沒開結果卡就量不到

## 4. v1.9.7 / Phase C — 單段翻譯（Tier 4）
- [x] 滑過一般段落時不會出現浮動翻譯鈕，也不會遮住原文
      → 08-13 實測：hover 後工具列不可見、單段鈕 0 個、段落位置未位移、無其他元素覆蓋
      （比對時要排除 `#fanfanba-floating`：浮球是常駐 UI，與整寬段落必然幾何重疊，不算「遮住」）
- [x] 游標放在某段（或選取該段）→ 按 **Alt+T** → 翻譯該段
      → **2026-11-20 補驗（automation-driven／模擬 provider：真 Chrome＋真擴充，SW 的 fetch 換成固定回應，不用真 key、不連外）**：滑到第 3 段按 Alt+T：發出 1 筆請求、只在該段下方出現 1 個譯文區塊
- [x] 對**已翻譯過**的段落再觸發 → 應「定位」而非重複請求
      → **2026-11-20 補驗（automation-driven／模擬 provider：真 Chrome＋真擴充，SW 的 fetch 換成固定回應，不用真 key、不連外）**：同段再按 Alt+T：請求數不變（1→1）、譯文區塊仍 1 個
- [ ] **context 調優驗證**：翻譯長文中間某段，譯文用詞符合前後文語境（不是孤立直譯）
      → **2026-11-20 補驗（automation-driven／模擬 provider：真 Chrome＋真擴充，SW 的 fetch 換成固定回應，不用真 key、不連外）**：只驗到機制：Alt+T 的請求含「Nearby paragraphs」，帶到前一段與後一段的原文。**譯文用詞是否符合語境要真模型才判斷得了，仍歸 KAKA**，故不勾
- [x] **局部重試**（Phase C）：段落翻譯失敗時出現「重試此段」→ 點擊可重翻、失敗計數正確扣回
      → **前半已驗**：無 key 時四段全失敗，「重試此段」4 顆確實出現、可點；
      **後半「失敗計數正確扣回」未證實**（沒有 key 重試必然再失敗，終態同為「已完成 0/4 · 失敗 4」，
      看不出中間有沒有先扣回），故不勾
      → **2026-11-20 補驗（automation-driven／模擬 provider：真 Chrome＋真擴充，SW 的 fetch 換成固定回應，不用真 key、不連外）**：整頁 7 段全部回 500 →「已完成 0/7，失敗 7」；改回成功後點第一顆「重試此段」→「已完成 1/7，失敗 6」、錯誤區塊 7→6，失敗計數確實扣回
- [x] 與整頁翻譯混用：雙語 / 譯文 / 原文模式切換、複製譯文 / 雙語、定位原文都正常
      → **2026-11-20 補驗（automation-driven／模擬 provider：真 Chrome＋真擴充，SW 的 fetch 換成固定回應，不用真 key、不連外）**：先 Alt+T 一段，再從浮球開整頁：6/6 完成，每段最多 1 個譯文區塊（不重複）；譯文／原文／雙語三種模式的原文與譯文顯隱都正確；複製譯文只有譯文、複製雙語含「原文：／譯文：」；在僅譯文模式按定位原文，會切回雙語、捲到原文、標記該段，狀態列先顯示「已定位原文」再被捲動監聽改成「可見區域翻譯完成（6/6）」。**疑點（同日已修）**：先 Alt+T 翻一段後改按全文翻譯快捷鍵（Alt+A，`toggle-page-translation`），原本不會翻整頁，而是把剛翻的那段也還原掉。KAKA 裁示修正，改後實測：按 Alt+A 翻整頁、每段譯文 1 個不重複，再按一次全部還原（見 `CHANGELOG.md` 2026-11-20）

## 5. v1.9.8 — 本機診斷 / 自檢表（Tier 4）
- [x] 做幾次翻譯 / 解釋 / 優化 / 整頁翻譯 → 設定頁「隱私」分頁 →「本機診斷摘要」數字有累加，並顯示版本、模型 API Key、高亮設定、使用紀錄與隱私邊界自檢
      → 只旁證到「失敗」計數會累加、版本與 API Key 兩行有顯示；**成功計數要有 key 才驗得到**，
      高亮設定與隱私邊界兩行未逐條核對，故不勾
      → **2026-11-20 補驗（automation-driven／模擬 provider：真 Chrome＋真擴充，SW 的 fetch 換成固定回應，不用真 key、不連外）**：`fanFanBaDiagnostics`：翻譯 4、解釋 2、優化 2、全文翻譯 7、失敗 9（失敗來自刻意製造的 500）；自檢 6 列齊全：擴充功能版本、單段翻譯模型、全文翻譯模型、單字高亮、本機使用紀錄、隱私邊界
- [x] 刻意清空目前模型 API Key → 自檢表顯示需要處理；補回 API Key 後顯示正常
      → 08-13 實測：無 key「缺 API Key」→ 補 dummy key（`gsk_` 形狀假值）「API Key 已設定」→ 移除後又回「缺 API Key」。
      **⚠️ 兩個眉角**：①dummy 值不合 `gsk_` 前綴會被格式驗證擋下、根本沒存進去
      ②~~**UI 清不掉目前模型的 key**——清空欄位按儲存會被必填驗證擋（畫面回「使用 Groq 模型請輸入 Groq API Key」），
      金鑰仍留著；本案的「移除」是直接刪 storage 完成的。依 `options.js` 驗證只檢查「目前選用模型」那顆 key，
      理論上先把模型切到別家 provider 就能清空該顆——**此路徑未實測**~~
      → **✅ 2026-08-25 已修復**：清空欄位＋儲存改跳 `confirm`，確認後即透過 UI 真正移除金鑰
      （`setSecrets` 對空字串即覆蓋刪除），取消則維持必填錯誤；非空但前綴錯誤仍被格式驗證擋下。
      單元測試：`tests/options.test.js › API Key 移除（清空欄位＋確認）` 3 條
      （27 suites／317 tests 全綠；反向驗——把 confirm 路徑突變成恆 false → 精準 1 failed）。
- [x] 按「清除診斷資料」→ 歸零
      → 08-13 實測：清除前「3 項需要處理…失敗 6」→ 清除後「已清除診斷資料」、使用紀錄歸零
- [x] DevTools Network：操作時**只有對 AI API 的請求**，無其他上傳（確認真的無 telemetry）
      → 08-13 實測（選字、開浮球、開單字本一輪）：非 fixture 的請求只有擴充自身資源 4 筆
      （含 `use_dynamic_url` 的 UUID host），**其他外連 0 筆**。
      **⚠️ 本機會有假訊號**：Kaspersky 對每個網頁注入 `gc.kis.v2.scr.kaspersky-labs.com`（本輪 12 筆），
      那是防毒不是擴充，人工看 DevTools 時別誤判。**本輪未含 AI API 請求，因為沒有 key**

## 6. Phase B — 單字本 SRS / 備份（Tier 4）

> 2026-08-10 更名：原標題寫「IndexedDB」，但 v1.10.0 的 T-A1 已把 IDB 層整個移除、改 mirror-only。
> 遷移本身改由上方〈⭐ Tier 1 — cutover〉負責，本節只留 SRS 與匯出／匯入。

> ~~從舊版 local storage 單字本升級後，單字本面板仍看得到既有單字~~
> → **已由 TC-CUT-001 取代**（v1.10.0 的升級路徑是 IDB → 鏡像，不再是 local storage → IDB）。
> 不列為待辦項，避免與 Tier 1 重複計數。
- [x] 浮球 → 單字本，預設顯示「今日複習」；到期單字排序合理
      → 08-13 實測：預設 `filter=review`，到期兩筆依到期先後列出，已記得的不在清單
- [x] 在「今日複習」點「記得」→ 狀態變已記得，下一次複習約 7 天後
      → 08-13 實測：`en:due2` → `status=known`、`nextReviewAt` 距今 **7 天**
- [x] 在「今日複習」點「還不熟」→ 狀態維持還不熟，下一次複習約 1 天後
      → 08-13 實測：`en:due1` → `status=learning`、`nextReviewAt` 距今 **1 天**
      （這兩條的按鈕是 `[data-vocab-review][data-review-status]`，**不是**其他分頁用的 `[data-vocab-status]`）
      （2026-10-01 起今日複習改成四級評分，按鈕改為 `[data-review-grade]`；新驗收項見「單字卡四級評分」小節）
- [x] 切到「錯題回看」→ 只看到還不熟 / learning 單字；點「記得」後該單字離開錯題回看清單
      → 08-13 實測：標成已記得的 `due2` 與 `known1` 都不在錯題回看清單，只剩 `due1`
- [x] 收藏幾個單字 → 設定頁「匯出 JSON」→ 得到 `.json` 備份
      → 08-13 實測：下載 `fan-fan-ba-vocabulary-2026-08-13.json`，`app`／`schema`／`count` 皆正確
- [x] **CSV 檔案結構**（2026-09-13 由人工改為自動）：BOM `ef bb bf`、CRLF 行尾、表頭 14 欄，
      且以**獨立寫的 RFC4180 解析器 round-trip**確認含逗號／雙引號／換行的值不會讓欄位錯位，
      公式起頭的值讀回來仍帶著保護用的 `'`
      → 證據：`tests/vocabulary-backup.test.js`〈CSV round-trip〉與〈兩份實作不得漂移〉；
      `qa-reports/scripts/run-phase1-2.js` 的 TC-B4-002（改驗 BOM／CRLF／欄數；該腳本 2026-11-11 起移至知識庫）
- [x] **Excel／Sheets 實際渲染：無自動化證據，刻意不勾**。上一格驗的是「檔案內容對不對」，
      **證明不了**「Excel 顯示成什麼樣」——公式格是否真被當純文字、中文是否真的不亂碼，
      只能人眼開檔確認。**不得用上一格代替這格**（自動驗過 ≠ 人眼驗過）
      → **2026-11-20 補驗（automation-driven／模擬 provider：真 Chrome＋真擴充，SW 的 fetch 換成固定回應，不用真 key、不連外）**：改由 Excel 本體開檔（PowerShell 呼叫 Excel，`Local` 模式比照雙擊開啟），讀每格的顯示文字：7 列×17 欄、含換行的格沒有裂列；公式格 0、`#` 錯誤格 0；中文釋義正常；`=1+1`、`+SUM(A1:A2)`、`-2+3`、`@cmd` 都顯示成帶 `'` 的文字。證據等級是 Excel 解析結果，不是人眼看畫面；Google Sheets 未測
- [x] 移除擴充功能再重裝 → 設定頁「匯入」剛才的 JSON → 單字救回、計數正確
      → **只用「清空 `storage.local` 」模擬過**（3 筆 → 0 筆 → 匯入回 3 筆，狀態列「新增 3、更新 0，共 3」）；
      **真正的移除重裝未做**（重裝會換擴充 ID／權限重授），故不勾
      → **2026-11-20 補驗（automation-driven／模擬 provider：真 Chrome＋真擴充，SW 的 fetch 換成固定回應，不用真 key、不連外）**：6 筆 → 匯出 JSON → `chrome.management.uninstallSelf` 真的移除（設定頁打不開）→ 重新載入 `dist/pkg`（跳出歡迎頁、單字本 0 筆）→ 匯入「新增 6、更新 0，目前共 6 個單字」，單字一致。同一路徑重裝擴充 ID 不變，商店版重裝換 ID 的情境未涵蓋
- [x] **匯入硬化**（review 🔴1/🟡2）：匯入一個內含 `"__proto__"` 當 key 的惡意 JSON → 不崩潰、該筆被忽略、其他單字正常匯入
      → 08-13 實測：原型未被污染、`goodword` 正常匯入、`polluted` 沒進單字本
- [x] 匯入超過 10MB 的檔 → 顯示「檔案太大」而非卡死
      → 08-13 實測：11.0MB 檔 → 「檔案太大（上限 10MB），請確認是翻翻吧的單字本備份。」

## 7. 回歸（確認沒弄壞既有功能）（Tier 4）
- [x] **選取長段落 → 翻譯 / 解釋 / 優化（streaming）正常逐字顯示，不再報「請求 ID格式不正確」**（2026-06-20 修正：requestId 數字→字串 correlation id 容錯）
      → **2026-11-20 補驗（automation-driven／模擬 provider：真 Chrome＋真擴充，SW 的 fetch 換成固定回應，不用真 key、不連外）**：回應分 4～5 塊、每塊間隔 400ms：翻譯、解釋、優化的結果卡內容長度各遞增 4、4、5 次，都沒有出現「請求 ID格式不正確」
- [x] 字典卡（選短單字）、段落串流翻譯、解釋、優化、朗讀
      → **2026-11-20 補驗（automation-driven／模擬 provider：真 Chrome＋真擴充，SW 的 fetch 換成固定回應，不用真 key、不連外）**：字典卡有詞、音標、譯義、2 條例句且查詢詞加粗；解釋與優化版面正常（`.g-optimize-result`）；朗讀鈕進入朗讀中狀態、沒有對外請求（沒設 TTS key 時走瀏覽器語音）。**聽不到聲音，有沒有實際發聲未驗**
- [x] 釘住結果卡、最近查詢、單字本面板、單字高亮
      → 08-13 實測：釘住後 class 變 `g-show g-pinned`；最近查詢 1 筆可回開；單字本 1 列；高亮 mark 1 個
- [ ] 設定儲存 / 匯出 / 匯入、Cloud Sync 登入同步（含上面新增的 hover 設定有被一起備份 / 還原）
      → **設定匯出／匯入已驗**（匯出 4 個鍵的 JSON、重新匯入有回饋）；
      **Cloud Sync 登入同步需 Google 帳號，未涵蓋**；hover 設定是否隨檔備份未逐欄核對，故不勾
      → **2026-11-20 補驗（automation-driven／模擬 provider：真 Chrome＋真擴充，SW 的 fetch 換成固定回應，不用真 key、不連外）**：「hover 設定」指 `singleHoverButton`（段落 hover 翻譯鈕開關），已於 `5f4c193`（2026-07-13）隨按鈕移除：設定頁沒有這個開關，匯出檔也不含它，這半已無可備份。其餘設定的匯出／匯入由 e2e `legacy-regression` §7-4 逐欄驗證。**Cloud Sync 登入同步仍歸 KAKA**，故不勾

---

### 2026-08-13 Tier 4 執行結果：**16/31 打勾**（20 個自動化子案：18 PASS／0 FAIL／2 PARTIAL）

證據等級同前：automation-driven（Playwright 驅動 p2 已載入的擴充），**不是人眼手動 QA**；p2 無 API key／無 Obsidian vault。
逐項證據已就地寫在上面各條的 `→` 註記，這裡只記三件跨項目的事：

1. **本機的 Kaspersky 會對每個網頁注入 `gc.kis.v2.scr.kaspersky-labs.com`**（§5 那條 Network 檢查會看到 12 筆）。
   人工用 DevTools 驗「無 telemetry」時會撞到同一批請求，**那是防毒不是擴充**。
2. **驗 API Key 相關項目的兩個陷阱**：dummy 值不合 `gsk_` 前綴會被格式驗證擋掉；
   而清空欄位按儲存也會被必填驗證擋掉（key 不會被清除）。兩者都會讓人誤判成「自檢表壞了」。
3. **這輪自動化自己踩了 5 個假紅／假綠**，都是 harness 問題不是產品問題，記著別重犯：
   ①`/loaded/` 會 match `unloaded` → 字型狀態要精確比對 ②品牌字型只套結果卡、探浮球會量到系統字型
   ③`waitForEvent('page')` 回來時分頁還是空白，太早讀 `url()` 會拿到空字串 ④review 分頁的狀態鈕
   是 `[data-review-status]`，不是 `[data-vocab-status]` ⑤浮球容器與整寬段落必然幾何重疊，
   拿「有無重疊」判「有沒有遮住原文」要先排除它。


### 第 3、7 項補驗（2026-11-25）

Windows，全新隔離 profile，Chrome for Testing 158.0.8127.88。載入 v1.11.1 的 `dist/pkg`，從執行中的 service worker 讀得 build `455ce2ef8f49`。B-2 Jest 56/56 suites、925/925 tests，0 skipped，exit 0。

- **第 3 項，popup**。本機 24 段英文頁，使用固定 provider 回應。游標移到第 2 段按 Alt+T，面板顯示成功 1/1。開啟真正的擴充 popup，讀到「翻譯這一頁」並點擊後，待翻變 7 段，觀測到成功 4/7；捲動後已有 15 個結果節點，按還原後為 0。這驗到了單段成功後，popup 能啟動其他段落的翻譯。
- **第 3 項，語境與 Obsidian**。全新 profile 改用真內建模型，前文描述洪水，目標句為「By morning the bank had collapsed.」。Alt+T 回「請求逾時或已取消，請稍後重試」，無譯文可供判讀。日常 Chrome 交出 Obsidian URI 後的焦點切換仍待實測。
- **第 7 項，免金鑰設定與公開長文**。從設定頁選「瀏覽器內建翻譯」並儲存，重載設定頁後選項仍在。service worker 對英翻繁中回報 `downloadable`。開啟 W3C〈Cool URIs don't change〉並啟動全文翻譯，面板收進 7 段；約 270 秒顯示成功 0、失敗 7，至 330 秒仍顯示「翻譯中 0/7」，段落錯誤為「請求逾時或已取消，請稍後重試」。未取得模型下載完成、譯文順序、品質及成功後捲動續翻的證據。測試網址為 https://www.w3.org/Provider/Style/URI.html 。

- **2026-12-08 第 7 項逾時疑似根因已修（未在真瀏覽器重驗）**：語言偵測器 `LanguageDetector.create()` 在全新 profile 也要下載模型，舊程式在送出 `download-start`（把 30 秒逾時換成下載用的 5 分鐘）之前就建立偵測器，且建立時綁著每個請求自己的 signal，所以每段 30 秒一到連下載一起被中斷、下一段又從頭下載，吻合上面「7 段全部逾時」。改成偵測模型未就緒時先送 `download-start`，偵測器整個 service worker 共用一個、建立不綁單一請求。單元測試鎖住（舊程式 2 條紅、新程式綠）。下次人驗第 7 項時用全新 profile 重跑 W3C 長文，確認是否取得譯文。

- **2026-12-12 Mac 重驗第 7 項：本環境驗不到**。Chrome for Testing 1223（mac-arm64），全新 profile，`dist/pkg` v1.12.0 build `2cfff9c9ccdc`；jest 60/60 suites、1110/1110 tests，0 skipped。service worker 回報 `Translator.availability(en→zh-Hant)`＝`downloadable`、`LanguageDetector.availability()`＝`unavailable`；拿掉 Playwright 預設的 `--disable-component-update` 再等 120 秒仍是 `unavailable`（兩次相同）。W3C〈Cool URIs don't change〉全文翻譯 6 段在 3 秒內全回原樣英文「Model not available」＋「重試此段」，不是 12-08 修的逾時路徑，所以那個修法這次沒被驗到；要驗只能用日常 Chrome 正式版人工跑。順帶重現：偵測模型 `unavailable` 時仍照樣建立偵測器，錯誤沒包成中文、也沒提示改用雲端模型，重試不會好。**同日已修**（見 `CHANGELOG.md` 2026-12-12）：改顯示「此瀏覽器目前沒有內建語言偵測模型，重試也無法翻譯，請改用雲端模型」；CfT 1223 實跑 W3C 6 段皆顯示該句；「重試此段」按鈕仍在，與文字矛盾，待決。
- **2026-12-12 第 3 項語境的前提更正**：內建翻譯 provider 只送段落本文（`background.js` `handleBuiltinTranslateRequest` 的 `translator.translate(item.text)`），Translator API 不收前後文；11-25 用內建模型測語境本來就驗不出來。這格要用 LLM provider（如 Groq）配真 key 由 KAKA 驗。
- **2026-12-19 第 7 項結案**。Mac 正式版 Chrome 159.0.8154.108，v1.12.0 build `7af9d813a10c`。第一次測試的語言偵測模型為 `unavailable`，6 段均失敗，畫面仍同時提示無法重試並提供「重試此段」。另開全新使用者、移除 Playwright 預設啟動參數後成功，未隔離出單一原因。未填金鑰，重載設定仍選用內建翻譯。W3C 同篇長文可見下載進度，頁面載入後第 37 秒為 81%，第 41 秒首批 6 段全數成功。捲動自動續翻至 14 段，0 失敗。下一批翻譯中按停止，再捲動仍維持 14 段。還原後譯文區塊歸零，82 個標題、段落與清單項目文字和重載後一致。KAKA 接受雙語畫面的譯文品質。此結果不涵蓋第 3 項 LLM 語境。

### 2026-11-20 Tier 3／4 補驗（Claude，模擬 provider）

- **環境**：Win、Chrome for Testing（`ms-playwright/chromium-1161`）以 `--load-extension` 載入 `dist/pkg`（v1.11.1，build `88a7523edaa8`），全新拋棄式 profile。打包前先 `npm ci`：本機 `node_modules` 缺 lockfile 裡的 `pdfjs-dist`，`npm run package` 原本會失敗。
- **證據等級**：AI 回應全由 service worker 內的模擬 provider 回固定內容（做法同 `e2e/suites/page-translation.js`），驗的是擴充自己的流程與畫面；**不代表真模型的譯文品質**。真模型路徑已由根 PLAN P-16 於 11-10 用真 key 驗過。
- **結果**：補勾 15 格（Tier 3 四格、Tier 4 十一格），每格證據寫在各條下方。另有 4 格只驗到一半而不勾：中日文生字候選、譯文語境、Cloud Sync、存入 Obsidian 後切回原分頁（中日文生字候選已於 11-24 改版後勾掉）。
- **疑點（同日已修）**：先 Alt+T 翻一段後按全文翻譯快捷鍵，原本會還原而不是翻整頁；已改成翻整頁，細節見 §4「與整頁翻譯混用」那條與 `CHANGELOG.md`。
- **Obsidian**：用臨時測試 vault（`C:\tmp\ffb-qa\obsidian-test-vault`），KAKA 手動信任並啟用 Advanced URI 後才寫得進去。Chrome for Testing 不會把 `obsidian://` 交給系統，所以改成兩段驗：擴充產生的 URI 記下來，再原封不動由系統交給 Obsidian。乾淨重送後週記裡單字區塊與翻譯區塊各 1 個、沒有重複。Chrome 交出協定與切回原分頁未涵蓋。
- 腳本與截圖是一次性產物，留在本機 `C:\tmp\ffb-qa\tier34-out`，不進 repo。
---

## 2026-09-30 起新功能 — 待實機與真實模型人驗

> 各小節會標示是否需要真 API key；QA profile 不配 key（2026-08-14 裁決），需 key 的項目由使用者自行手動驗證。Google Drive 同步需真實帳號，Obsidian 落檔需 App，CSV 顯示需 Excel／Sheets；外觀檢查若依賴成功輸出，也要先取得輸出，不能只看缺 key 錯誤卡就勾選。
> 用全新測試 profile；載入前先 `npm run package`，確認測到目前建置（e2e 啟動時會比對 SW 建置指紋）。單元測試、mock、腳本驅動的真瀏覽器或截圖都不代替以下人工確認；本次文件整理沒有勾選任何待驗項。

### popup 與設定頁改版（實機，不需 API key；用全新測試 profile）
- [ ] popup 未設定所選模型金鑰時顯示缺金鑰提醒；按「填寫金鑰」直達設定頁模型分類，模型清單與目前選擇一致
- [ ] 設定頁進出 3～4 個分類（寬螢幕點左側欄；860px 以下從總覽狀態列進、按「返回總覽」回來），側欄或狀態列的名稱與分類標題一致；網址直達對應分類正常
- [ ] 改一個需要儲存的欄位後回總覽：顯示未儲存分類；按「回去儲存」回到該分類，儲存後提示消失；取消關頁確認不遺失編輯內容
- [ ] 淺色與系統深色各看一次 popup、總覽及分類頁：狀態標籤、搜尋結果、焦點與文字清楚；設定頁縮至 390px 時無整頁橫向捲動，popup 的 logo 光暈不遮字，減少動態效果時無光暈動畫
- [ ] 檢查金鑰狀態標籤與 ⓘ 說明；設定備份勾選包含金鑰（加密匯出）才出現密碼欄，取消後收起；本項只驗介面，不代替真實金鑰與備份還原驗證

### 字典卡：例句加粗查詢詞＋CEFR 難度
- [ ] 選取 3 個英文單字（含一個會變形的動詞，如 `run`），確認兩條例句中的查詢詞都被加粗，變形（`ran`／`running`）也加粗
- [ ] 英文單字右上角出現 A1–C2 其中一個難度標籤，難度大致合理
- [ ] 選取一個日文或中文詞，確認沒有難度標籤、例句照常顯示（有加粗更好，沒加粗不算錯）
- [ ] 從「最近查詢紀錄」重開一筆本次改版前的舊查詢，卡片照常顯示（無加粗、無標籤）

### 快捷鍵＋右鍵選單（實機，不需 API key 也能驗觸發）
- [ ] popup 的「快捷鍵」區與設定頁總覽頁尾顯示實際綁定的鍵（Win 預設 `Alt+S`／`Alt+A`，Mac 預設 `⌃⇧S`／`⌃⇧A`）；popup 按「變更」、總覽按「更改」都會開 `chrome://extensions/shortcuts`，顯示值與該頁實際綁定一致
- [ ] 選取文字後按「翻譯選取文字」快捷鍵：跳出結果卡並開始翻譯（沒有 key 時顯示缺 key 錯誤也算觸發成功）
- [ ] 按「切換全文翻譯」快捷鍵：開始全文翻譯；再按一次還原成原文
- [ ] 右鍵選取文字 →「翻翻吧：翻譯選取文字」：結果卡出現；在跨來源 iframe 內（如嵌入的文章）選字也有效
- [ ] 右鍵空白處 →「翻翻吧：翻譯整頁」：開始全文翻譯
- [ ] 浮球選單按「暫停」停用本站後，快捷鍵與兩個右鍵項目都沒反應；恢復後又能用
- [ ] 在輸入框打字時按快捷鍵，不會吃掉一般輸入（Mac 用 ⌃⇧ 組合，Option 字元照常能打）

### 結果卡：僅本次模型＋修改原文重查（需真 API key）
- [ ] 結果卡標題列已沒有模型選單；底部左邊「修改原文」、右邊模型選單＋「僅本次」
- [ ] 底部選單只列已設定金鑰的模型（外加目前主模型）；沒有「瀏覽器內建翻譯」
- [ ] 選另一個模型：這張卡立刻用它重查，「僅本次」變藍；打開 popup 確認主模型沒變
- [ ] 關卡再選新文字：卡片回到主模型
- [ ] 按「修改原文」改幾個字 →「重新查詢」（或 ⌘／Ctrl+Enter）：以新文字重查；Esc 取消
- [ ] 在原文輸入框裡用方向鍵移動游標、打字，卡片不會被收掉，網頁本身的快捷鍵也不會被觸發

### 頁面 UI 改用 DOM builder（實機，不需 API key 也能驗）
- [x] 在 Google 搜尋結果頁選一段文字：工具列出現，按翻譯後結果卡正常顯示（沒有 key 時顯示缺 key 錯誤也算正常）；DevTools Console 沒有 `TrustedHTML` 相關錯誤
- [x] 同一頁滑到右側浮球：選單圖示正常；開「收藏 / 紀錄」→「單字本」「最近查詢」面板都能開
- [x] 在一般網站點浮球「全文翻譯 Beta」：控制面板與譯文段落顯示正常，清單（• / 1.）排版與改版前相同

> **2026-11-21 實機驗（Claude 用 ego lite＋載入未封裝的 `dist/pkg`，build `d090f51ee51f`）**：Google 搜尋結果頁在這次測試**沒有強制** Trusted Types（頁內寫 `innerHTML` 不會丟錯），所以驗不到本項要驗的情境，改在 `news.google.com` 驗。這一頁的 CSP 帶 `require-trusted-types-for 'script'`，實測頁內寫 `innerHTML` 會丟「This document requires 'TrustedHTML' assignment」。1：選字後工具列出現（翻譯、解釋這個、優化精進、更多動作），按翻譯後結果卡顯示「請先在設定頁面輸入 Groq API Key」；2：浮球 4 個選單項目都有 SVG 圖示，「收藏 / 紀錄」、「單字本」（空）、「最近查詢」（無紀錄）三個面板都有內容。全程用 `securitypolicyviolation` 監聽，只記到 Claude 自己測試寫入的 `<b>x</b>` 那 1 筆，擴充沒有觸發任何違規。選字是用腳本設定選取範圍再送 mouseup，不是真的拖曳滑鼠；沒有另外讀 content script 的 Console 例外。3：見下方 2026-11-07「修復與複驗」第 3 列。

### 深色模式第一階段（實機，不需 API key 也能驗）
- [ ] 系統切到深色，在一般網站選字：工具列與結果卡是暗色，文字清楚；切回淺色後恢復原本樣子
- [ ] 深色下開浮球選單、「收藏 / 紀錄」→「單字本」「最近查詢」：面板、分頁、按鈕都是暗色，沒有殘留白底
- [ ] 深色下開「全文翻譯 Beta」：控制面板是暗色；插進網頁的譯文段落維持原本依頁面底色的配色
- [ ] 深色下用鍵盤 Tab 移動焦點：結果卡與面板上的焦點外框看得到
- [ ] 系統同時開「減少動態效果」：卡片出現與浮球沒有多出動畫

### 單字高亮：網頁新載入的內容自動補標記（2026-11-18，實機，不需 API key）
- [ ] 單字本先存 2～3 個常見英文字，在有無限捲動的英文網站（例如新聞列表或討論串）開浮球的單字高亮
- [ ] 往下捲到新載入的段落：裡面出現的單字約 0.3 秒內也被標記，滑上去看得到提示
- [ ] 關掉高亮後再捲新內容：新段落不再出現標記；整頁捲動沒有明顯卡頓
- [ ] 在 SPA 網站（例如換頁不重新整理的文件站）換頁後，新頁面的單字也被標記

### 自訂 OpenAI 相容端點（需一個真的相容端點與金鑰）
- [ ] 設定頁「自訂端點」卡填 `http://` 網址按儲存：被擋下、不跳權限詢問
- [ ] 填 https 網址＋模型名稱＋金鑰按儲存：瀏覽器詢問「只允許這個網域」；按拒絕 → 顯示「權限不足」且設定沒存（重整頁面欄位是舊值）
- [ ] 按允許後儲存成功；「測試自訂端點」顯示連線成功與模型名稱（模型名打錯時提示清單裡找不到）
- [ ] 金鑰故意打錯測試 → 顯示「認證失敗」；網址少了 `/v1` → 顯示「回應格式不相容」
- [ ] 主模型選「自訂端點」，在網頁選字翻譯一次：譯文正常、台灣用語
- [ ] 到 `chrome://extensions` 詳細資料撤銷該網站存取權，再翻譯一次：顯示「尚未授權連線到自訂端點」，不是模糊的網路錯誤
- [ ] 匯出設定（不勾金鑰）與雲端同步後，檔案裡有網址與模型名稱、沒有金鑰

### 設定頁「自訂動作」編輯器（實機，不需 API key）
- [ ] 設定頁多一個「自訂動作」分頁，清單有翻譯、解釋、優化、長難句分析四個內建動作，標「內建」、沒有編輯與刪除
- [ ] 新增一個動作：填名稱、挑圖示、按變數鈕插入 `{{selection}}`、加兩個欄位，切換三種版面時預覽跟著變；按 320／500 預覽寬度會變
- [ ] 欄位代號故意填 `1abc`：按儲存顯示錯誤原因、沒有存進清單
- [ ] 只用鍵盤（Tab／Enter／空白鍵／Esc）完成新增、上移下移、停用、編輯後取消
- [ ] 按「以此為範本」「複製」都會開一份新的自訂動作；刪除會先跳確認
- [ ] 「複製給 AI 的說明」只把說明文字複製到剪貼簿，貼到記事本看得到格式說明
- [ ] 匯出設定檔後刪掉一個自訂動作，再匯入：清單回到匯出時的樣子；雲端同步上傳後，雲端檔案裡沒有自訂動作
- [ ] 手機寬度（或把視窗縮到 390px）：清單名稱看得到，畫面沒有左右捲動

### 各功能使用的模型（實機，不需 API key；用全新測試 profile）
- [ ] 設定頁「模型與 API Key」有對照表：字典、翻譯、解釋、優化、各自訂動作、全文翻譯，預設都是「跟隨主模型」
- [ ] 某列選一個還沒填金鑰的模型：下方出現黃點提示「缺 ○○ API Key」，按「前往填寫」游標跳到那個金鑰欄位；填了金鑰提示消失
- [ ] 全文翻譯仍可選「瀏覽器內建翻譯」，選了不出現缺金鑰提示
- [ ] 解釋設成 A、主模型是 B，存檔後在網頁選一段話按解釋：結果卡底部模型顯示 A；長句翻譯顯示 B；選一個單字翻譯顯示字典設定的模型
- [ ] 手機寬度（390px）：提示文字與按鈕沒有被擠壞、畫面不左右捲動
- [ ] （需真 key）各列設不同供應商後實際各跑一次，確認真的是該模型回答

### 工具列與「⋯」更多動作選單（實機，不需 API key；用全新測試 profile，重用舊 profile 可能跑到快取的舊 background）
- [ ] 選字後工具列是翻譯、解釋、優化＋「⋯」；滑到「⋯」提示「更多動作」，打開選單後提示不會蓋住選單
- [ ] 選單列出所有已啟用動作（設定頁停用的不出現），焦點在第一個；上下方向鍵在動作與最下面的「編輯動作…」之間移動、Esc 關閉且焦點回「⋯」
- [ ] 選單裡沒有釘選、上移下移與拖曳（v1.12.0 起移到設定頁）。在設定頁「自訂動作」勾一個自訂動作的「工具列」：網頁工具列多一顆；已有 4 個在工具列時再勾，設定頁顯示上限提示、開關彈回、工具列不變
- [ ] 在設定頁「自訂動作」用 ↑↓ 調整順序：網頁上選單與工具列的順序跟著變、兩者一致；重新整理頁面後順序還在
- [ ] 在設定頁改動作清單，不重新整理已開的網頁：工具列直接跟著變
- [ ] 貼著視窗右下角選字：選單往上開、整個在視窗內；深色模式可讀
- [ ] 沒有金鑰時按自訂動作：結果卡標題是動作名稱、顯示缺金鑰錯誤（不是「未知的操作類型」）

### 長難句分析（實機部分不需 API key；用全新測試 profile）
- [ ] 選字後工具列仍是翻譯、解釋、優化＋「⋯」（長難句分析預設不上工具列）；「⋯」選單裡有「長難句分析」；在設定頁「自訂動作」勾它的「工具列」後，工具列多出這顆
- [ ] 沒有金鑰時從選單按「長難句分析」：結果卡標題是「長難句分析」、顯示缺金鑰錯誤；寶石鈕有出現
- [ ] 設定頁「模型與 API Key」對照表有「長難句分析」一列；「自訂動作」分頁按它的「以此為範本」會開一份原文標註版面的自訂動作
- [ ] （需真 key）選一段英文長句（含關係子句或名詞子句）跑一次：原文完整顯示，主詞／動詞／受詞／子句／修飾／連接詞各有不同底色；說明與譯文是台灣繁中；原文沒有的片段只列在下方、不亂標
- [ ] （需真 key）按「只看主幹」：只剩主詞／動詞／受詞有底色，下方說明只留這三類；按「斷句」：子句前後換行，逗號留在子句那一行
- [ ] （需真 key）換下一句再分析，兩個切換維持上次的選擇；按寶石鈕存入週記，內容是「［類型］片段：說明」加譯文
- [ ] 系統切深色：標記底色、切換鈕可讀

### 寫作批改（優化句子；實機部分不需 API key；用全新測試 profile）
- [ ] 沒有金鑰時選一句超過 20 字的英文按「優化」：結果卡標題是「優化」、顯示缺金鑰錯誤；選單字按「優化」仍是原本的單字優化
- [ ] （需真 key）選一段有小錯的英文 email 按「優化」：依序出現場合、原文（標題旁有錯誤／不自然／寫得好數量）、優化後、改動說明、總評；場合與總評是台灣繁中
- [ ] （需真 key）原文完整顯示，標記片段真的是原文裡的字、底色對應類型；模型回了原文沒有的片段時只列在下方、不亂標；沒有可標的就不顯示數量
- [ ] （需真 key）按優化後旁的複製鈕：貼上只有優化後全文、換行保留
- [ ] （需真 key）按寶石鈕存入週記：有場合、優化後、改動說明、原文標記、總評；從最近紀錄點回這筆，照新版顯示
- [ ] 系統切深色：數量標籤、標記底色、總評可讀

### 設定頁搜尋與新功能標籤（實機，不需 API key；用全新測試 profile）
- [ ] Mac 按 ⌘K、Windows 按 Ctrl+K：游標跳到左上搜尋框，框內提示顯示對應的鍵
- [ ] 輸入「vault」按 Enter：切到 Obsidian 分頁、該欄位短暫高亮、游標在輸入框；上下方向鍵可換選項，Esc 清空
- [ ] 全新 profile：「自訂動作」分頁、各功能使用的模型、自訂端點、長難句分析標「新增」，優化標「已更新」；模型與金鑰分頁有小圓點（字典卡、快捷鍵、結果卡的介紹已搬到歡迎頁「小技巧」）
- [ ] 點開「自訂動作」分頁：分頁上的「新增」消失、改顯示小圓點；點長難句分析那一列後它的標籤消失，重新整理後仍不出現
- [ ] 只用搜尋跳到「自訂端點」不會讓標籤消失；在卡片裡點一下才消失
- [ ] 手機寬度（390px）：搜尋框橫跨整列，結果清單在畫面內、不左右捲動

### 術語表（實機部分不需 API key；用全新測試 profile）
- [ ] 設定頁有「術語表」分頁（分頁上標「新增」）；新增兩列術語、一列只填原文，按「儲存設定」：顯示「術語表：第 n 列缺譯文」並停在術語表分頁，該列紅框；補上譯文後紅框消失
- [ ] 原文重複（大小寫不同也算）時不能儲存；網站欄填 `not a site` 時顯示看不懂的網站
- [ ] 匯入一份 CSV（含表頭、含一列 `=cmd` 開頭）：接在現有列後面，重複與缺欄位的列有說明；按儲存後重新整理仍在
- [ ] 匯出 CSV 用 Excel 開：中文正常、`=cmd` 那格顯示成文字不是公式
- [ ] 手機寬度（390px）：每列的輸入框與刪除鈕排得下，畫面不左右捲動
- [ ] 匯出設定檔再匯入：術語表回到匯出時的樣子；雲端同步上傳後在另一台（或清掉後）下載，術語表跟著回來，API Key 沒有
- [ ] （需真 key）加一條 `lead time → 前置時間`，選一段含 Lead Time 的英文按翻譯：譯文用「前置時間」；選一段不含它的文字，結果與沒有術語表時一樣
- [ ] （需真 key）網站欄只填某個網站：在該網站翻譯會套用，換一個網站不套用
- [ ] （需真 key）全文翻譯一篇含術語的文章：術語都用指定譯法；全文翻譯改選「瀏覽器內建翻譯」時不套用（預期行為）

### 模型比較（實機部分不需 API key；用全新測試 profile）
- [ ] 設定頁有「模型比較」分頁（標「新增」）；沒有任何金鑰時只列「瀏覽器內建翻譯」
- [ ] 沒輸入文字或沒勾模型按「開始比較」：顯示提示、不送出
- [ ] 在支援 Translator API 且模型可用的 Chrome 勾內建翻譯比較一段英文：卡片顯示譯文與耗時；不支援或模型無法使用時顯示錯誤卡，須另記環境與錯誤，不能勾成成功翻譯
- [ ] 手機寬度（390px）：卡片一欄排列、畫面不左右捲動
- [ ] （需真 key）填兩家金鑰並儲存，回到模型比較：只列這兩家的模型＋內建翻譯；勾三個以上一起比，卡片各自先後出現、耗時合理
- [ ] （需真 key）故意填一把錯的金鑰：只有那家的卡片紅框報錯，其他照常有譯文

### 單字卡四級評分（實機，不需 API key；用全新測試 profile）
- [ ] **舊單字本升級**：在尚未導入四級評分的舊版（先記錄 commit／建置）收藏幾個字、有「已記得」也有「還不熟」，升級到這版後打開單字本：單字都在、「已記得／還不熟」標籤沒變
- [ ] 「複習」分頁的卡片翻面後，下方有「忘了／吃力／記得／很熟」四顆，每顆寫幾天後再複習（還不熟的舊字是 1／1／1／4 天，已記得的舊字是 1／8／18／23 天）
- [ ] 對升級來的舊字各按一次：按完換下一張、不再出現在今天的複習裡；「記得／很熟」的字標成已記得、「忘了／吃力」的字留在「錯題回看」
- [ ] 設定頁匯出 JSON 再匯入（合併）：剛評過分的字複習日期不變；匯出 CSV 用 Excel 開，多了 ease／intervalDays／reps 三欄，沒評過分的舊字這三格空白
- [ ] 手機寬度（390px）：四顆按鈕排成一列、畫面不左右捲動；深色模式按鈕看得清楚

### 浮球面板不顯示「存到 Obsidian」（實機，不需 API key；用全新測試 profile）
- [ ] 點浮球「收藏 / 紀錄」：結果卡標題列看不到「存到 Obsidian」按鈕；切到「單字本」「最近查詢」分頁也一樣看不到
- [ ] 在「最近查詢」點一筆紀錄還原：按鈕重新出現；設好 Obsidian 資料夾後按下，週記裡記的原文是那筆紀錄的文字，不是「最近查詢」

### 自訂動作結果卡（需真 API key；從工具列或「⋯」選單觸發）
- [ ] 建一個 `fields` 版面的動作跑一次：欄位逐一出現、還沒到的欄位顯示骨架，結束後骨架全部消失
- [ ] `annotate` 版面：原文完整顯示、標註片段有底色，滑過顯示說明；模型回傳原文沒有的片段只列在下方、不亂標
- [ ] `compare` 版面：修改前是選取原文（或模型回傳的 before）、修改後有綠底
- [ ] 故意把 prompt 寫成「不要回 JSON」：卡片顯示「格式不符」與原始內容，不當掉
- [ ] 存檔目的地設 Obsidian 的動作：寶石鈕存入週記，內容是「粗體欄位名＋內容」；設「不存」的動作看不到寶石鈕
- [ ] 系統切深色：三種版面的標題、修改前／後底色可讀

### 預設模型實際翻譯＋404 備援（根 PLAN P-16；需真 Groq API key，與上面「需真 key」各節同一輪跑）
主模型是 `groq:openai/gpt-oss-120b`，備援是同家 `openai/gpt-oss-20b`（`models.js` 的 `DEFAULT_MODEL`／`GROQ_FALLBACK_MODEL_ID`）。`shouldFallbackModel` 只對 404／502／503 切備援，401／429 照實報錯。
- [ ] 設定頁只填 Groq 金鑰、主模型維持預設：網頁選一段英文按翻譯，結果卡有正常譯文，底部模型顯示 GPT-OSS 120B（①預設模型實際翻譯）
- [ ] 同上，全文翻譯一篇英文網頁：各段正常出譯文、沒有錯誤卡
- [ ] 404 備援：開 `chrome://extensions` → 翻翻吧「Service Worker」的 DevTools（**整段測試別關**，關掉 SW 可能休眠重啟，覆寫就失效），在 console 貼下面這段，只把下一次送主模型的請求假造成 404，備援請求照常打真的 Groq：
  ```js
  // 只攔一次主模型請求、回假 404；備援（gpt-oss-20b）的請求不攔
  const _fetch = self.fetch;
  let fakeOnce = true;
  self.fetch = (url, opts) => {
    if (fakeOnce && String(opts?.body || '').includes('"openai/gpt-oss-120b"')) {
      fakeOnce = false;
      return Promise.resolve(new Response(JSON.stringify({ error: { message: 'model not found' } }), {
        status: 404, headers: { 'Content-Type': 'application/json' }
      }));
    }
    return _fetch(url, opts);
  };
  ```
  回網頁選一段英文按翻譯：結果卡有正常譯文，並出現「原模型暫時無法使用，已自動改用 Groq 備援模型。」；SW 的 Network 分頁看得到第二筆送往 Groq、body 為 `openai/gpt-oss-20b` 的請求且 200（③404 備援實跑；404 是假造的，備援那段是真實 API）
- [ ] 再翻一次：`fakeOnce` 已用掉，回到主模型、沒有備援提示。測完在 console 執行 `self.fetch = _fetch` 還原
- [ ] 401 不切備援：設定頁把 Groq 金鑰改錯一碼存檔再翻譯，顯示「Groq驗證失敗，請檢查 API Key 或模型存取權限」，沒有備援提示；測完改回正確金鑰

### 2026-11-10 全文翻譯 P0 Chrome 腳本複驗

Windows Chrome 157.0.8103.50、隔離 profile、SW 指紋 `559f5b8d8db7`。使用本機頁面與固定供應商回應。三案皆通過，保留既有人工驗收勾選。

1. 「只看譯文」在等待與 HTTP 400 時顯示原文。點「重試此段」成功後才隱藏原文，切回雙語可見。
2. 同一個段落的原文從燈塔換成倉庫，撤掉舊譯文，只重送一筆新請求，面板顯示 `1/1`。按「還原」會清除譯文。
3. 請求在途時改原文，先放行舊回應，舊譯文未插回頁面。新譯文成功後面板顯示 `1/1`。

重跑命令為 `node e2e/run.js page-translation`，前置條件與測試 profile 見 `e2e/README.md`。

### 2026-11-07 Mac 腳本實測（不需 key 的部分；**不勾上面任何一格**）

環境：Mac、Google Chrome 155.0.8059.80、全新拋棄式 profile、`npm run package` build `59dfd3e3d37c`（SW 記憶體指紋一致）。以 Playwright 透過 CDP 驅動真 Chrome＋真擴充，fixture 頁為本機 127.0.0.1。依本節開頭規定，腳本實測不代替人工確認，所以上面各格維持未勾；本段只記證據與發現的問題，供人驗時對照。

| 小節 | 腳本通過 | 沒驗或只驗一部分 |
| :-- | :-- | :-- |
| popup 與設定頁改版 | 1、2、3、5（介面部分） | 4：390 px 不橫捲、減少動態效果時無光暈，兩項已量；淺色／深色的清楚度只看了截圖 |
| 快捷鍵＋右鍵選單 | 1（Mac 顯示 `⌃⇧S`／`⌃⇧A`，「變更」「更改」都開 shortcuts 頁） | 2～7：快捷鍵與原生右鍵選單由瀏覽器層處理，CDP 送不到 |
| 頁面 UI 改用 DOM builder | — | 1：Google 回機器人驗證頁，沒驗到；2：只在 Google 驗證頁驗過（圖示正常，單字本、最近查詢都能開）；3：用瀏覽器內建翻譯跑全文翻譯，面板與譯文正常，但清單有問題（見下方問題 3） |
| 深色模式第一階段 | 2、3、4 | 1：暗色已量，「切回淺色後恢復」沒有單獨驗；5：見下方問題 4 |
| 自訂 OpenAI 相容端點 | 1（`http://` 被擋，顯示「必須以 https:// 開頭」，設定沒存、沒拿到網域權限） | 是否跳權限詢問屬瀏覽器 UI，腳本看不到；其餘需 key |
| 設定頁「自訂動作」編輯器 | 1～6、8；7 的匯出→刪除→匯入 | 7 的雲端同步需要真 Google 帳號 |
| 各功能使用的模型 | 1、2（不含「填了金鑰提示消失」）、3、4、5 | 4 是用缺 key 卡底部的模型名驗的：解釋＝Gemini 3.8 Flash、長句翻譯＝GPT-OSS 120B、單字＝Gemma 4 31B |
| 工具列與「⋯」更多動作選單 | 1～7（拖曳用合成拖曳事件；深色看截圖） | — |
| 長難句分析 | 1、2、3 | 深色需要先有輸出 |
| 寫作批改 | 1 的長句部分 | 單字優化在沒 key 時外觀相同，分不出走哪條路徑 |
| 設定頁搜尋與新功能標籤 | 1（Mac ⌘K）、2、3、4、5 | 6 未通過，見問題 1；Win 的 Ctrl+K 沒驗 |
| 術語表 | 1、2、3、5；4 只驗了 CSV 內容（有 BOM，`=cmd` 前面加了 `'`）；6 的設定檔匯出入 | Excel 實際顯示、雲端同步 |
| 模型比較 | 1、2、3、4 | 3 的環境：`Translator.availability(en→zh-Hant)` 回 `downloadable`，比較成功（5.8 秒） |
| 單字卡四級評分 | 2、3、4（CSV 只驗欄位）、5 | 1 是用 SW 訊息塞舊格式資料驗的，不是真的從舊版升級 |
| 浮球面板不顯示「存到 Obsidian」 | 1 | 2：沒 key 時查詢不會進最近紀錄 |

**已重現的問題**（4 項皆已於同日修好，修法與證據見本段末「修復與複驗」）：

1. 設定頁縮到 390 px 時，搜尋框只有 320 px 寬，沒有橫跨整列。原因是 `options.html` 裡 `.settings-search { width: min(320px, 100%) }` 寫在窄螢幕的 `width: 100%` 後面，把它蓋掉了。
2. profile 從沒存過任何 key 時，每次按「儲存設定」都會跳出「Groq API Key 欄位目前是空的。要移除已儲存的 Groq API Key 嗎？」，存完狀態列寫「（Groq API Key 已移除）」。按取消就連 Obsidian、術語表這類無關的設定也存不了。這個確認是 2026-08-25 為了「清空欄位就能移除金鑰」刻意加的，但目前在 profile 從沒存過該 key 時也會跳出。觸發點是 `options.js` 儲存驗證的 `confirmRemoveProviderKey`：只有全文翻譯選了免 key 模型時才會跳過這個確認。
3. 全文翻譯有序清單：每一項的譯文各自包成一個 `<ol>`，所以每項都從「1.」開始編號；插入的譯文還會讓原頁面的編號跳號（原本第 2 項顯示成「3.」）。無序清單的譯文保留了「•」，但沒有轉成清單，只是一般段落。
4. 開啟減少動態效果時，浮球的「有新的段落可翻譯」提示仍有 0.12 秒的過場動畫。原因是 `#fanfanba-floating .ffb-continue-tip` 的 `!important` 權重高於減少動態規則的 `#fanfanba-floating *`。

**疑點**（未確認）：把設定欄位改回原值後，「未儲存」提示仍然在；單字本在 390 px 深色下，篩選分頁左邊有一個空白小框；全文翻譯面板「本頁重點」把無序清單譯文顯示成「• •關於…」（多一個點，複驗截圖看到，沒查原因）。

**修復與複驗**（2026-11-07，build `451ddc23b18a`；複驗前 SW 記憶體仍是舊指紋 `59dfd3e3d37c`，`chrome.runtime.reload()` 後才一致，結果以重載後那輪為準）：

| # | 修法 | 回歸測試 | 真 Chrome 複驗 |
| :-- | :-- | :-- | :-- |
| 1 | `options.html`：窄螢幕 `width: 100%` 移到 320 px 上限那行之後 | —（jsdom 不算 CSS 權重） | 390 px：搜尋框 358 px＝父層寬、無橫向捲動；1280 px 仍是 320 px |
| 2 | `options.js`：該家金鑰從沒存過就不跳移除確認、照常存 | `options.test.js` 新增 1 條（退回修復後該條＋既有免 key 那條變紅）；`options-overview.test.js` 擋存檔案例改成「已存金鑰被清空＋取消」 | 無已存金鑰改目標語言存檔：0 個對話框、狀態列「✓ 設定已儲存」 |
| 3 | `content.css`：譯文區塊 `display: block`（不再是 list-item，不吃宿主編號）；`page-translator-renderer.js`：有序清單保留原編號（`start`／`value`），`•` 後沒空白也認成清單 | `page-translator.test.js` 新增 1 條（退回修復後只有該條變紅） | 插入的譯文 li 皆 `display: block`；第 2 項譯文 `<ol start="2">`；截圖原文 1./2.、譯文 1./2.；無序清單譯文成 `<ul>` |
| 4 | `content.css`：減少動態規則每個 selector 加 `:not(#ffb-rm)` 多一個 ID 權重 | —（同 1） | 減少動態下工具列／結果卡／浮球全部 0 轉場、續看提示 `0s`；一般模式仍是 `0.12s` |

全套 Jest：51 suites／864 tests 全過、0 skip。

---

## 2026-12 介面重構（v1.12.0）— 待實機人驗

### 2026-12-30 P-2 彈窗雙捲軸修復複驗

Mac，Chrome for Testing 148.0.7778.96 無頭模式，全新設定檔。修前重播 `98d8df73d9a6`，修後打包與執行中背景服務均為 `46ba5ed07efc`。透過 `chrome.action.openPopup()` 開啟實際擴充彈窗。一般網頁與 `chrome://extensions/` 各測下列 7 組高度，模擬螢幕寬 1280 px，彈窗寬 304 px。

| 螢幕高 px | 修前一般網頁外層可捲 px | 修後彈窗高 px | 修後一般網頁外層可捲 px | 修後 Chrome 內部頁外層可捲 px |
|---:|---:|---:|---:|---:|
| 600 | 98 | 498 | 0 | 0 |
| 640 | 58 | 538 | 0 | 0 |
| 680 | 18 | 578 | 0 | 0 |
| 700 | 0 | 596 | 0 | 0 |
| 720 | 0 | 596 | 0 | 0 |
| 768 | 0 | 596 | 0 | 0 |
| 900 | 0 | 596 | 0 | 0 |

- 表中高度取模型清單展開時。另測 PDF 單獨展開及兩種順序同時展開，快捷鍵列都在畫面內。600 px 高時，兩者同開的模型清單在一般網頁高 92 px，內部頁顯示兩段停用原因時縮小上下留白，清單仍有 66 px 可用。
- Tab 進入清單，方向鍵依序選到最後一項「自訂端點」，每次焦點與選取項目一致且可見。Esc 回到「更換」，重開清單仍看得到剛選的模型。
- 另在 600、768 px 高度用 451 筆合成單字和測試金鑰重播。從已設定的模型切到缺金鑰的模型，顯示提示後外層仍可捲 0 px。
- Jest 60 套、1,123 項全過。E2E 執行 `ui-panels`，18 PASS、0 FAIL、0 PARTIAL。日常 Chrome 工具列圖示與操作手感仍待人驗。未涵蓋更矮螢幕或放大文字，空間不足一個完整選項時保留外層捲動以便操作。

### 2026-12-30 待人驗項目代驗

Mac，Chrome for Testing 148.0.7778.96 無頭模式，commit `52bb25b`，打包與背景服務均為 `98d8df73d9a6`。依 P-80 驗收總帳 §6 B 的 7 項日常、2 項條件式驗收補測。採全新設定檔、合成資料、測試金鑰及固定回應。保留原人工勾選狀態。

#### P-2｜矮螢幕展開模型清單出現雙捲軸（修前紀錄，見上方複驗）

在一般測試頁以 `chrome.action.openPopup()` 開啟實際擴充彈窗，按模型列「更換」。1280×600 時，彈窗高度只有 498 px，底部快捷鍵落在可視區外。外層能捲 98 px，模型清單還能獨立捲 82 px。先展開「開 PDF」再按「更換」也能重現。以下固定模擬螢幕寬 1280 px，量測展開模型清單後的高度與捲動距離。

| 模擬螢幕高度 px | 彈窗高度 px | 外層可捲 px | 清單可捲 px |
|---:|---:|---:|---:|
| 600 | 498 | 98 | 82 |
| 640 | 538 | 58 | 82 |
| 680 | 578 | 18 | 82 |
| 700 | 596 | 0 | 82 |
| 720 | 596 | 0 | 82 |
| 768 | 596 | 0 | 82 |
| 900 | 596 | 0 | 82 |

修前 `popup.js` 的 `fitModelListHeight()` 以 600 px 為高度上限，矮螢幕實際可用高度更小。

另在 1440×900 使用空單字本和 451 筆測試資料。按「單字本」或「複習」後，彈窗關閉並在網頁開到正確分頁。在 `chrome://extensions/` 按鈕停用且顯示原因。日常工具列圖示操作與實際手感仍待人驗。

#### 其餘介面項目

| 編號 | 代驗結果 | 仍待確認 |
|---|---|---|
| S-1 | 861 px 寬時，跨模型、語言與朗讀、Obsidian 修改四個值。點一次側欄即可換分類。 | 日常操作是否省步驟。 |
| S-2 | 儲存後重載總覽九列，核對 Gemini、日文、高亮開啟、4 個動作、1 筆術語限 1 個網站、指定 Vault、未備份與未登入。比較與隱私只有入口。 | 日常 Chrome 真實設定。 |
| P-1 | 實際彈窗七日圖依序 1、0、2、3、0、4、5，今日 5。評完 10 張後待複習從 451 變 441，七日圖不變。 | 真實收藏數字。 |
| V-1 | 從彈窗進入複習，交替使用空白鍵與數字 3、滑鼠翻面與評分。10 張不重複，進度到 11／451。 | 翻面與換卡節奏。 |
| V-2 | 今日待複習 441、還不熟 441、已記得 10，與測試資料一致。 | 日常單字本數字。 |
| V-9 | 200 → 400 → 451 筆，兩次載入分別維持捲動位置 26,168、52,568 px。Tab 保留 200 筆，Enter 後聚焦第 201 筆。視窗高 600 px，展開匯出後最後一列與面板下緣仍在畫面內。 | 真實單字本超過 200 筆時的捲動手感。 |
| M-2 | 更多動作顯示四個動作與數字鍵。按「編輯動作」會沿用已開設定頁並切到自訂動作，無設定頁時只新增一頁。 | 日常是否需要直接釘選或排序。 |
| W-4 | 320、375、480、481 px 的輔助功能樹皆有 2 個列標頭、4 個欄標頭、6 個資料格。窄版資料格含欄名，快捷鍵與 Mac 綁定相符。 | VoiceOver 實際報讀或略過原因。 |

另查 320 px 設定頁的原生模型選單。收合時 5 個模型名稱均可辨識，括號說明會截斷。無頭模式未取得原生展開畫面，仍待實機確認。

#### 獨立功能驗收（§6 C，部分代驗）

僅核對隔離環境可測的行為。週記檢查截至交給 Obsidian 前的 URI，複製文字以測試替身攔截。未連線至真實供應商或寫入日常資料。

| 編號 | 已驗 | 未驗 |
|---|---|---|
| F-1 | 透過內部命令與選單處理函式驗主頁及跨來源 iframe、全文還原、停用再恢復、輸入框。 | 作業系統快捷鍵與原生右鍵、Windows Ctrl+K。 |
| F-2 | 重新匯出兩份 CSV，UTF-8 BOM、中文、兩處公式前綴、單字本 17 欄與評分值 2.4／6／2、2.2／1／0、三欄空白均正確。 | Mac Excel 查詢逾時 -1712，未確認實際顯示。 |
| F-3 | 英中日字典、兩例句加粗、英文難度標示、切換模型與修改原文重查。 | 真實例句及難度判斷。 |
| F-4 | 深色長句分析標記，兩項切換換句後保留，核對週記 URI。 | 真實分析、寫入與返回原頁。 |
| F-5 | 深色批改、標示錯誤、攔截複製文字核對兩行、歷史重開、單字優化及週記 URI。 | 真實批改、系統剪貼簿及週記寫入。 |
| F-6 | 三種自訂版面、非 JSON 回顯、週記 URI 與不存檔時的按鈕。 | 真實回應及寫入。 |
| F-7 | 指定網站命中時，選字和全文請求皆附帶前置時間，未命中與換範圍後不夾帶。 | 真實語境、譯文採用和裝置端翻譯。 |
| F-8 | 缺金鑰提示、五條模型路由、三模型比較，其中一家回 401 時其他兩家成功，恢復後三家成功。 | 真實供應商。 |
| F-9 | 模擬 HTTP 阻擋、網域權限、成功、模型不存在、401、404、再拒絕。另從設定頁匯出未勾金鑰的檔案，保留網址和模型名，沒有測試金鑰或金鑰欄位。 | 真實 HTTPS 端點、原生授權撤權與譯文。 |

### 2026-12-30 介面修復複驗

Mac，Chrome for Testing 148.0.7778.96 無頭模式，全新設定檔、合成資料。從 `05ae7035eb18` 的 20 項發現開始，第一批 `a4e6112f55c0` 先通過 U-01～07 及 1,112 項 Jest，再修 U-08～20。最終打包與執行中背景服務均為 `98d8df73d9a6`。以下 20 項在最終版重播通過。

| 編號 | 操作與結果 |
|---|---|
| U-01 | A 先開設定，B 存 Gemini 與測試金鑰。A 只改語言後讀回兩者仍在。從 popup 改 Groq 也保留。兩頁同改語言時後存頁提示衝突，保留法文草稿。 |
| U-02 | 改原文、取消勾選後讓前一筆譯文回來，結果區保持空白。Jest 另驗舊回應不會解鎖新請求。 |
| U-03 | 連線測試中清空金鑰，遲到的成功回應不再顯示。再測會提示填入金鑰。 |
| U-04 | Vault 名填 8,300 個字元觸發同步儲存超額，提示未儲存，縮短後重試成功。Jest 另驗本機金鑰單獨寫入失敗後能改回原值再存。 |
| U-05 | 模擬同步讀取失敗，總覽不再誤報缺 Groq 金鑰。重試恢復顯示 Gemini 3.8 Flash。 |
| U-06 | 雲端狀態長網址可換行，320、390 px 內部超寬為 0，登出按鈕完整可見。 |
| U-07 | 鍵盤從浮球開收藏，空單字本和有到期單字各聚焦正確分頁。Tab 留在可見內容，Esc 回浮球。 |
| U-08 | 390 px 從總覽進入比較頁看見新增的模型。移除金鑰再進入只剩內建翻譯。 |
| U-09 | 只有 Gemini 金鑰、預設 Groq 時歡迎頁為 0／3，改用 Gemini 再開為 1／3。 |
| U-10 | 語言、術語表、Obsidian 都保留儲存按鈕，測試連線只在模型頁顯示。 |
| U-11 | 320、390、640 px 術語表每列都有原文、譯文、備註欄名。641 px 恢復單一表頭。 |
| U-12 | 由隱私返回總覽，390×560、320×600、860×560 的焦點列完整可見。 |
| U-13 | 搜尋自訂端點後按 Enter 聚焦展開標題，Tab 到網址欄。 |
| U-14 | popup 單選群組只有一個 Tab 停靠點，方向鍵同步切換焦點與模型，Esc 回更換。 |
| U-15 | 翻面、翻回、評分至第 2 張都沒有 `false`，評分鈕只在背面出現。 |
| U-16 | 歡迎頁和設定頁均說明 Vault 可留空，預設使用目前開啟的 Vault。 |
| U-17 | 警告與目前分類文字的對比，淺色為 10.47∶1、9.82∶1，深色為 10.26∶1、10.51∶1。 |
| U-18 | 304 px 空單字本提示可用整列，文字完整。另測有收藏的七日圖。 |
| U-19 | Obsidian 安裝說明在 1280 px 顯示一行，390 px 自然換行。 |
| U-20 | 歡迎頁示意工具列在 320、390、480、481 px 均留在示意框內。 |

- Jest 60 套、1,122 項全過。E2E 僅執行 `ui-panels`，18 PASS、0 FAIL、0 PARTIAL。451 筆資料分批載入 200 → 400 → 451，按 Enter 後焦點在第 201 筆。
- 明暗兩種模式各測設定總覽與 9 分類（9 種寬度）、歡迎頁與 PDF 空畫面（5 種寬度），共 200 組，整頁水平超寬均為 0。320 px 原生模型選單內容寬 295 px、可用 252 px，展開後能否辨認仍待實機確認。
- popup 以擴充頁模擬。延遲的連線與翻譯回應、讀取失敗都用測試替身。未驗真實服務、日常 Chrome、VoiceOver、觸控及 Windows。以下舊版實測和人驗勾選維持原狀。

### 2026-12-30 Mac 補驗

Chrome for Testing，全新測試設定檔，打包與執行中 service worker 同為 `05ae7035eb18`。保留底下的人驗勾選。

- Jest 60/60 套、1,112/1,112 項。啟用敏感頁檢查的全量 e2e 共 53 案，50 PASS、0 FAIL、3 PARTIAL。敏感頁 HTTP 200，浮球、工具列、結果卡皆 0。5,000 筆開面板 1,710 ms。
- §6-8 額外實測。在同一測試設定檔匯出 JSON、移除擴充並核對 ID 消失，重新安裝同一包，確認清單為空再匯入。3 → 0 → 3，所有欄位一致。未測舊版升級。
- 用 451 筆測試資料驗證 popup 七日柱狀圖依次為 1、0、2、3、0、4、5。連評 10 張後待複習 441、還不熟 441、已記得 10。Tab 到「再顯示」保留 200 列，Enter 後 400 列且焦點在第 201 筆，捲動至 451 列。
- YouTube 播放頁直接按 2 會跳到 3.79 秒，開選單按 2 只執行解釋，停在 13.25 秒。逐一短按 1–9 播放位置都不變，前四鍵執行對應動作，後五鍵沒有綁定。未涵蓋其他網站或長按。
- §1-2/§1-3 在主頁和跨來源 iframe 用固定模型回應測到結果卡，未驗真實供應商。§7-4 未驗 Google 登入同步。窄版表格驗到輔助功能樹，尚未聽 VoiceOver。CSV 內容通過，Excel 開檔逾時，未確認實際顯示。

> 都不需要 API key。先 `npm run package`，用**全新**測試 profile 載入 `dist/pkg`（重新打包後重用舊 profile 可能出現 `ERR_BLOCKED_BY_CLIENT` 或讀不到擴充，見 `e2e/README.md`）。標「日常 Chrome」的項目要在平常用的瀏覽器、真實設定與真實單字本下看；其他用測試 profile。
> 各寬度不溢出、數字與資料相符、鍵盤順序這類可以量的項目已由自動化測試與腳本驗過，這裡只列要靠人眼判斷，或只能在真實環境確認的部分。「確認……」的項目是請你判斷這樣的做法可不可以接受，不同意就記下來退回修改。

### 設定頁：側欄與總覽
- [ ] 視窗寬 861px 以上開設定頁，把平常最常改的 3～4 項設定各改一次：點左側分類直接切過去，不必先回總覽；整體比改版前少按一步
- [ ] 日常 Chrome、真實設定下開一次設定頁：總覽九列的摘要與狀態標籤跟實際設定一致
- [ ] 看左側欄：只有「模型與金鑰」「備份還原」「雲端同步」前面有狀態點，其他分類沒有狀態所以不畫點。確認看起來不像漏畫
- [ ] 看左側欄：分類只有文字、沒有圖示（圖示只出現在總覽的狀態列）。確認一樣好找
- [ ] 「模型與金鑰」→「各功能使用的模型」收合時，底下「全文翻譯建議選速度快的模型」「結果卡也能換模型」兩句也一起收起。確認收起來不會讓人錯過這兩句
- [ ] 視窗縮到 860px 以下：總覽列上看不到「這個分類裡有還沒看過的新功能」的小藍點（寬螢幕的側欄看得到）。確認可以接受

### 設定頁：自訂動作的「工具列」開關
- [ ] 設定頁「自訂動作」勾選某個動作的「工具列」，回到已開著的網頁選字：工具列多出那顆；取消勾選後再選字，那顆消失
- [ ] 勾選與取消時，狀態列分別顯示「✓ 已放上工具列」「✓ 已從工具列移除」。確認用詞通順
- [ ] 先讓工具列放滿 4 個，再把一個停用中、但「工具列」勾著的動作重新啟用：動作照樣啟用，「工具列」變成沒勾，並顯示「工具列最多放 4 個動作，「X」已啟用，但先不放上工具列」；計數維持 4／4，不會出現 5／4

### 設定頁：模型被換掉的提示（2026-12-08）
- [ ] 準備方式：DevTools 在設定頁執行 `chrome.storage.local.get('actionList')`，把某個自訂動作的 `model` 改成不存在的 id（如 `openrouter:gone/model:free`）後 `chrome.storage.local.set` 寫回，重新整理設定頁
- [ ] 「自訂動作」清單裡那一列下方出現黃底提示「原本指定的模型「…」已不在支援清單，現在改用主模型…」，其他列沒有。確認用詞看得懂、窄視窗不擠成一字一行
- [ ] 調順序、切「工具列」後重新整理，提示還在；按「知道了」提示消失、重新整理也不再出現；改在「各功能使用的模型」選別的模型存檔，提示也會消失

### Popup：今日摘要
- [ ] 日常 Chrome、真實單字本：「今天收了 N 個字」「N 個等你複習」與近 7 天長條圖，跟你對自己單字本的印象相符
- [ ] 從瀏覽器工具列的擴充功能圖示打開 popup（不是把 popup.html 當分頁開）：高度與手感合適、沒有雙捲軸；點「開 PDF」、點模型列的「更換」展開後也一樣
- [ ] 在一般網頁上，從工具列圖示打開 popup 按「複習 N」：彈窗關閉，網頁上打開單字本面板的「複習」分頁；沒有待複習時按鈕寫「單字本」，打開的是「單字本」分頁
- [ ] 摘要是文字在左、長條圖在右並排。確認好讀
- [ ] 系統切深色模式：「今天」那根長條是變亮（亮色模式是變深）。確認一眼看得出哪根是今天
- [ ] 在 `chrome://extensions` 這類擴充功能不能運作的分頁打開 popup：「複習」鈕停用，按鈕下方顯示原因（「目前無法在這個分頁開啟單字本…」）

### 歡迎頁（安裝後自動開啟；也可以開 `chrome-extension://<擴充 ID>/welcome.html`）
- [ ] 步驟 2 的示意圖（一段被選取的字，上面浮出「翻譯／解釋／優化」三顆按鈕）：沒用過的人看得懂這是「選字後會出現工具列」
- [ ] Mac 上看「小技巧」的快捷鍵表：「目前綁定」那欄顯示的鍵，跟 `chrome://extensions/shortcuts` 裡的設定一致（Windows 已驗過）
- [ ] 設好金鑰後回到歡迎頁：步驟 1 的按鈕從「設定金鑰」換成「修改金鑰」。確認用詞合適
- [ ] 視窗縮到 480px 以下（快捷鍵表改成每個功能一組堆疊），用螢幕閱讀器（macOS 旁白或 Windows 朗讀程式）讀這張表：每個功能都念得出功能名稱、欄位名稱與對應的鍵，不會只念出一串按鍵

### 單字本面板（浮球「收藏 / 紀錄」）
- [ ] 準備 10 個以上到期的單字，點浮球「收藏 / 紀錄」：直接開到「複習」分頁。連續做 10 張（點卡片或按空白鍵翻面，按 1–4 或點評分鈕）：翻面、評分、換下一張的節奏順手
- [ ] 日常 Chrome、真實單字本：「單字本」分頁頂端三格數字（今日待複習、還不熟、已記得）跟你的印象相符
- [ ] 到期單字很多時，複習進度會寫全部的數量，例如「3／120」（改版前的清單最多列 50 筆）。確認看到大數字不會有壓力或誤會
- [ ] 切到「單字本」分頁：清單預設顯示「全部」（改版前預設是今日複習）。確認合適
- [ ] 點「更多篩選」選「錯題回看」：按鈕上的字換成「錯題回看」。確認看得出目前套用的是哪個篩選
- [ ] 翻面後的四顆評分鈕都是同一種淡藍色，沒有用顏色區分「忘了」與「很熟」。確認不需要用顏色區分
- [ ] 面板標題列與分頁列之間有約 30px 空白（改版前就有，這次沒動）。確認要不要另外處理
- [ ] 把瀏覽器視窗拉矮到約 600px 高，開「單字本」分頁、清單捲到底：最後一筆完整看得到，面板不超出視窗；展開「匯出」後也一樣
- [ ] （2026-12-08 分批顯示）單字超過 200 個時，「單字本」分頁先列 200 筆，捲到接近底部自動接下一批，清單最後有「再顯示 200 筆（還有 N 筆）」按鈕。日常 Chrome、真實單字本連續往下捲：接續時不跳動、捲軸位置不亂跑；用 Tab 走到「再顯示」按 Enter，焦點落在新出現的第一筆。確認捲軸長度隨捲動變長可以接受

### 全文翻譯控制面板
- [ ] 在一般文章頁開全文翻譯，看控制面板的操作區：上列是三段切換「雙語｜譯文｜原文」，下列是「複製譯文」「複製雙語」與停止、還原。確認兩列的版面看起來順，要按的東西一眼找得到

### 工具列「⋯」更多動作選單
- [ ] 選字後打開「⋯」：每列只有圖示、名稱與右邊的數字鍵帽，最下面是「編輯動作…」。釘選到工具列與排序改到設定頁做；照平常的用法用幾天，確認不會不方便
- [ ] 在 YouTube、Gmail 這類有自己快捷鍵的網站選字，打開「⋯」按 1–9：只執行選單裡對應的那個動作並關閉選單，網站本身的快捷鍵不會被觸發（例如 YouTube 播放頁按數字會跳到影片的某個位置）
- [ ] 按「編輯動作…」：開到設定頁的「自訂動作」分類；設定頁原本就開著時，是切到那個分頁並換到「自訂動作」，不會再開一個新分頁

---

## 8. 送審前 gating（Tier 5；非 code，需你確認）
- [ ] 確認 manifest `oauth2.client_id` 是**正式**的 Google OAuth Client ID（非 placeholder）
- [ ] 1280×800 截圖（至少 1 張）
- [ ] 依 `STORE-SUBMISSION.md` 打包 → 上傳 Developer Dashboard → 填文案 → 送審

---

## 已知 deferred（非本批次範圍）
- `content.css` 整理（2708 行，純樣式重排，風險高、低價值）
- Phase C「續翻體驗打磨」：現有續翻流程已完整，無具體缺陷待修
