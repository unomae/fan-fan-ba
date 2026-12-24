# CHANGELOG — 翻翻吧

> 已結案的工作紀錄，新的在上。`PLAN.md` 只放「現在與下一步」，完成項搬來這裡。
> 更早的歷史脈絡在 `MANUAL-QA.md`、`project-overview.html`、`TESTING.md` 與 git 歷史。

## 2026-12-25 — 修正單字本「再顯示」的鍵盤焦點

用 Tab 移到清單尾端時，瀏覽器會自動捲動，原本會提前載入下一批並移除焦點所在的按鈕。現在按 Enter 才會載入，焦點移到新批第一列。滑鼠滾輪與觸控捲動仍會自動接續。

Mac Chrome for Testing 實測 451 筆，build `7af9d813a10c` 在 Tab 後已顯示 400 筆且焦點丟失。修正版 `05ae7035eb18` 在 Tab 後維持 200 筆，Enter 後顯示 400 筆、焦點在第 201 筆，繼續捲動可達第 451 筆。日常使用仍待人工驗收。

## 2026-12-19 — PLAN 第 7 項結案，瀏覽器內建全文翻譯

KAKA 看過雙語畫面，接受譯文品質。Mac 正式版 Chrome 159 全新使用者載入 v1.12.0（`7af9d813a10c`），免金鑰設定重開仍有效。W3C 長文首批 6 段成功，捲動後累計 14 段成功、0 失敗。翻譯途中停止及還原均通過。詳見 `MANUAL-QA.md`〈第 3、7 項補驗〉。本次只驗本機版本，未上架。

## 2026-12-12 — 內建翻譯沒有語言偵測模型時改顯示中文說明

- **起因**：12-12 Mac Chrome for Testing 1223 重驗第 7 項時，`LanguageDetector.availability()` 回 `unavailable`，擴充仍照樣建立偵測器，每段都顯示英文「Model not available」加「重試此段」，重試不會好，也沒提示改用雲端模型。
- **修法**（`background.js` `detectBuiltinSourceLanguage`）：`unavailable` 時不建立偵測器，直接回「此瀏覽器目前沒有內建語言偵測模型，重試也無法翻譯，請改用雲端模型」；偵測器建立失敗（`availability()` 說可用但 `create()` 仍丟錯）也包成中文並保留原因。「重試此段」按鈕照舊顯示（renderer 對所有錯誤一律提供），這次沒改。

**驗證**：Jest 60 suites／1112 tests 全過、0 skip（macOS）。新增 2 條測試（`tests/background.test.js`），換回舊程式剛好這 2 條紅，還原後全綠。
**實機**：重打包 `dist/pkg` 後，同一台 Chrome for Testing 1223＋全新 profile 跑 W3C 全文，6 段在 3 秒內全顯示上述中文說明（偵測模型仍 `unavailable`）。
**未涵蓋**：「重試此段」按鈕仍在，與「重試也無法翻譯」字面矛盾；要不要對這類錯誤隱藏按鈕待 KAKA 決定。

## 2026-12-08 — 自訂動作的模型被換掉時加提示

- **KAKA 12-08 裁決要提示**（原 PLAN〈整版 review 遺留〉「模型下架後，自訂動作的模型默默改成跟隨主模型」）。提示放設定頁「自訂動作」清單，結果卡不提示。
- **資料層**（`custom-actions.js`）：讀取時存的模型不在清冊，除了照舊改回 `default`，另把原本的 id 記在 `retiredModel`；存檔往返保留，所以調順序、切工具列等其他存檔不會把提示洗掉。改選別的模型時自動清掉。內建與自訂動作都適用。
- **設定頁**（`options/action-editor.js`、`options.html`）：該列下方整行黃底提示「原本指定的模型「X」已不在支援清單，現在改用主模型」，附「知道了」按鈕；按下後清掉 `retiredModel`、維持跟隨主模型。複製動作時副本不帶提示。

**驗證**：Jest 57 suites／1033 tests 全過、0 skip（Windows）。新增 5 條測試（`tests/custom-actions.test.js` 1 條、`tests/options-actions.test.js` 4 條），換回舊程式 4 紅；沒紅的是「副本不帶提示」，舊程式本來就沒有這個欄位，它防的是新行為。
**未涵蓋**：只在 jsdom 驗過，真實設定頁的版面與文案列在 `MANUAL-QA.md`〈設定頁：模型被換掉的提示〉。

## 2026-12-08 — Windows 全量 e2e、單字本分批顯示、內建翻譯偵測器逾時、cutover 佔用契約測試

- **Windows 全量 e2e（補 v1.12.0 缺口）**：Chrome for Testing（`chromium-1161`）＋全新 profile 跑 53 案，修正前 48 PASS／**1 FAIL**／4 PARTIAL。FAIL 是「5,000 筆下 UI 不卡死」：開面板 16.2 秒超過 15 秒門檻，重跑兩次 14.4、17.9 秒，穩定重現。同機用改版前 commit `9fceb99`（v1.11.1）跑同一 suite 三次：8.4／9.8／11.3 秒，確認是 v1.12.0 的退步（同期搜尋反而從約 5 秒變約 2 秒）。
- **單字本分批顯示**（`content/floating-ball.js`、`content.css`）：CDP 量測顯示一次插入 5,000 列（約 9.5 萬個節點）後，排版約 2 秒、樣式約 0.7 秒，其餘時間落在繪製；清單本身有正確限高 360px，IPC 只要 0.2–0.4 秒。改成先畫 200 列、捲到離底部 600px 內自動補下一批，尾端放「再顯示 200 筆（還有 N 筆）」按鈕給鍵盤與報讀器（按下後焦點移到新的第一筆）；刪除、切熟悉度時保留已展開的列數。篩選、搜尋、匯出仍針對全部資料。Windows 實測開面板 2.9／3.0／3.1／4.3 秒、搜尋 44–157ms。
- **內建翻譯長文全段逾時的疑似根因**（`background.js`，PLAN 第 7 項）：全新 profile 的語言偵測模型也要下載，舊程式在送 `download-start` 前就 `LanguageDetector.create({ signal })`，30 秒逾時把下載一起砍掉、下一段重下載，吻合 11-25 W3C 長文 0/7。改成偵測模型未就緒先送 `download-start`（偵測加翻譯一個請求只送一次），偵測器全 service worker 共用、建立不綁單一請求的 signal，建立失敗清快取重試。**未在真瀏覽器重驗**。
- **cutover 舊 DB 佔用情境**（`tests/vocabulary-store-cutover.test.js`）：補 `onblocked` 與 `deleteDatabase` 直接 throw 兩條契約測試，見 `MANUAL-QA.md` Tier 1〈還沒驗到的〉。產品程式未改。**KAKA 12-08 裁決接受現狀結案**（低機率、契約已鎖、舊 DB 只存在 v1.10.0 以前升級上來的使用者），不補多 context e2e，PLAN 該項移除。

**驗證**：Jest 57 suites／1028 tests 全過、0 skip（Windows）。新測試都做了 fail-then-pass：分批顯示換回舊程式 1 紅；偵測器修正換回舊程式 2 紅；cutover 把刪庫改成等刪完才繼續的突變 5 紅，還原後全綠。修正後 Windows 全量 e2e 53 案＝49 PASS／0 FAIL／4 PARTIAL（PARTIAL 同改版前四條：需要金鑰、連外或帳號）。
**未涵蓋**：分批顯示的捲動手感與內建翻譯真模型長文，列在 `MANUAL-QA.md`（單字本面板節、第 3、7 項補驗節）。
**macOS 補跑（同日）**：`master` `73d24f2`、build `2cfff9c9ccdc`，Chrome for Testing `chromium-1223`（arm64）＋全新 profile 跑全量 53 案＝49 PASS／0 FAIL／4 PARTIAL，PARTIAL 與 Windows 同四條（需要金鑰、連外或帳號）；「5,000 筆下 UI 不卡死」開面板 1,987ms、搜尋 19ms、切狀態 846ms（門檻 15s／5s／5s）。

## 2026-12-03 — v1.12.0：設定頁側欄、popup 今日摘要、單字本複習卡、歡迎頁與選單改版

**範圍**：分支 `feat/ui-restructure`，只改介面。色票的值、`chrome.storage` 的鍵與資料形狀、複習排程的計算、隱私權政策都沒有動。設定頁的部分**取代 2026-10-23 的「總覽首頁＋卡片」**（見下方 2026-10-23 條目）；窄螢幕仍保留那時的「總覽 → 詳細頁 → 返回」流程。

- **設定頁**：
  - 寬度 861px 以上改成左側常駐分類清單（「總覽」加九個分類），點一下直接換分類，不必先回總覽。分類前的狀態點沿用綠／黃／灰；有未儲存變更的分類標「未儲存」。總覽改成九列狀態摘要，整列可點。
  - 「各功能使用的模型」預設收合，摘要寫目前的狀態（全部跟隨預設模型，或點名另外指定的功能；有指定時自動展開）。
  - 供應商改成一列一家（Groq、Gemini、OpenRouter 各一列：名稱、狀態、金鑰、取得金鑰連結）；自訂端點收進「進階」，已填網址時自動展開。搜尋命中收合區裡的欄位時會先展開。
  - 「自訂動作」每列多一個「工具列」開關，清單標題顯示「工具列 N／4」；滿 4 個時擋下並說明。重新啟用一個勾著「工具列」的動作時若工具列已滿，照樣啟用但先不放上工具列，並說明原因。
- **Popup**：最上面是今日摘要（日期、「今天收了 N 個字」「N 個等你複習」、近 7 天新收單字的長條圖），數字由單字本既有的時間算出、不新增任何儲存。整個彈窗只有「翻譯這一頁」是實心主按鈕；「開 PDF」點開才顯示兩個選項；模型收成一列「模型／名稱／更換」。新增「複習 N」鈕（沒有待複習時是「單字本」），在網頁上打開單字本面板的對應分頁。
- **單字本面板**（浮球「收藏 / 紀錄」）：拿掉只有兩顆按鈕的中繼畫面，直接開面板；頂端三個分頁「複習／單字本／最近查詢」，有到期單字開「複習」，否則開「單字本」。
  - 單字本：頂端三格數字（今日待複習、還不熟、已記得）點了就是篩選；搜尋欄獨占一列（改版前在 1280 寬的視窗裡被篩選鈕擠到只剩 22px 寬）；其餘篩選收進「更多篩選」、匯出收進「匯出」；清單預設顯示「全部」。
  - 複習：一次一張卡，點一下或按空白鍵翻面，翻面後「忘了／吃力／記得／很熟」四顆評分、各寫幾天後再複習，可按 1–4；做完顯示「今天複習完了」與「再看一次還不熟的 N 個」。評分寫回的資料與改版前相同。
- **歡迎頁**：標題下方顯示「已完成 N／3」與進度條；步驟 1「設定金鑰」（完成後「修改金鑰」）、步驟 3「設定 Obsidian」直接開到設定頁對應分類；步驟 2 加一張選字後浮出工具列的示意圖。快捷鍵改成表格，「目前綁定」欄讀瀏覽器實際綁定的鍵。
- **全文翻譯控制面板**：模式鈕由「雙／譯／原」改成三段切換「雙語｜譯文｜原文」，複製鈕寫成「複製譯文」「複製雙語」；操作區分上下兩列，面板寬度不變。
- **「⋯」更多動作選單**：每列只有圖示、名稱、數字鍵帽；選單開著時按 1–9 執行對應動作，按鍵不傳給網頁。拿掉拖曳、釘選、上移、下移（改在設定頁「自訂動作」做）；最下面加「編輯動作…」，開到設定頁的「自訂動作」分類。動作多時只有清單捲動。

**驗證**：Jest 57 suites／1017 tests 全過、0 skip（2026-12-03）。e2e 49 案（新增「單字本分頁在矮視窗不超出畫面」）：45 PASS／0 FAIL／4 PARTIAL，PARTIAL 是改版前就有的四條（需要金鑰、連外或帳號）；5,000 筆單字下開面板、搜尋、切狀態的時間都在門檻內。這兩組數字是 macOS 上量的，Windows 尚未重跑全量 e2e。
**未涵蓋**：真實瀏覽器的觀感與真實資料下的數字要人看，逐條步驟在 `MANUAL-QA.md`〈2026-12 介面重構（v1.12.0）〉。商店截圖與宣傳圖還是改版前的介面。

## 2026-11-24 — 全文翻譯「本頁重點」的生字候選改從原文抓，並支援中日文

**裁決**：KAKA 在 Tier 3「中日文頁生字只抓英文」那格回覆「要抓中日文」，並核准「生字一律改從原文抓」。

- **順帶發現的問題**：生字原本取 `translatedText || text`，也就是有譯文就先用譯文。英文頁譯成繁中時譯文是中文，英文正規式抓不到東西，生字區平常多半是空的；日文頁同理，日文詞永遠不會出現。11-20 補驗抓得到 backlog／dashboard，是因為模擬 provider 把原文照抄成譯文；單元測試的 `translatedText` 也寫成英文，所以一直沒抓到。這個判斷來自讀碼加片段實測，沒有在真模型上重現「修前是空的」。
- **改了什麼**（`content/page-translator-collector.js`、`content/page-translator-state.js`）：
  - `buildPageLearningSummary`：關鍵句照舊優先用譯文（給人讀）；生字改成只從原文 `item.text` 抓。
  - 新增 `extractPageLearningCjkWords`：用瀏覽器內建 `Intl.Segmenter` 斷詞，依空白切塊、每塊有假名就用日文斷詞，否則用中文。保留 2 字以上的中日文詞，排除純平假名（助詞、語尾）與中文常用虛詞（`PAGE_LEARNING_CJK_STOP_WORDS`）。不支援 `Intl.Segmenter` 時只回英文生字。
  - 英文規則（6 字母以上＋停用詞）與上限 8 個不變，中英日一起依次數排序。
- **測試**：新增 4 案（英文頁譯成中文仍抓英文原文、日文頁、中文頁、中英日混排）；舊的摘要案把第 2 段譯文改成中文，接線案改成斷言「原文的詞出現、只在譯文裡的 `buffers` 不出現」。5 案先在舊程式上跑紅，改完轉綠；全套 56 suites／925 tests 全過、0 skip。
- **實機**：`npm run package`（build `455ce2ef8f49`）後，用 Chrome for Testing 1161、全新拋棄式 profile 載入 `dist/pkg`，service worker 的 fetch 換成固定中文譯文（不用真 key、不連外）。日文頁生字為「旅館 ×2、温泉 ×2、オンライン、予約、富士山、新幹線、東京、泊まり」，中文頁「庫存 ×2、供應、倉儲、即時、團隊、安全、掌握、採購」，英文頁「inventory ×2、procurement…」且沒有中文譯文的詞，3 案全過。一次性腳本與截圖不進 repo。
- **未涵蓋**：真模型、真網頁的長文；韓文沒處理；中文停用詞表是手列的小清單，實際頁面可能還有常見詞混進來。

## 2026-11-21 — 設定頁、popup、網頁浮層與歡迎頁改版實機觀感驗收，PLAN 項目結案

KAKA 看完截圖集回覆「全部 OK 結案」。**沒有改程式**。

- **客觀 5 項**（ego lite 載入 `dist/pkg`，build `d090f51ee51f`，全過）：popup「填寫金鑰」直達 `options.html#model`；改語言欄位不存就回總覽，出現「有未儲存的變更／回去儲存」且未寫入；勾「加密包含 API Keys」才出現密碼欄；總覽頁尾 ⌃⇧S／⌃⇧A＝`chrome.commands.getAll()`＝快捷鍵頁；金鑰狀態標籤（缺 Key／未填）與 ⓘ 說明有內容。
- **觀感**：17 組亮暗截圖（popup、設定頁總覽、模型分類、歡迎頁；工具列、結果卡、浮球選單、收藏紀錄在白色／深色／圖片多的網站，加全文翻譯面板），KAKA 全部判 OK。
- **未涵蓋**：不是 KAKA 日常 Chrome；沒填 key，結果卡與全文翻譯只看到錯誤狀態；popup 以 400px 分頁模擬；深色是瀏覽器模擬 `prefers-color-scheme`；選字用腳本觸發。

## 2026-11-21 — 強制 Trusted Types 的頁面實機驗過，PLAN 項目結案

KAKA 指示用 ego lite 驗收。**沒有改程式**。

- **背景**：2026-09-30 content script 的 HTML 字串寫入點全部改用 DOM builder，但當時只有 jsdom 模擬的證據；實機驗卡在自動化 Chrome 被 Google 導到機器人驗證頁。
- **這次怎麼驗**：`npm run package`（build `d090f51ee51f`）後，把 `dist/pkg` 用「載入未封裝項目」裝進 ego lite。Google 搜尋結果頁這次測試**沒有強制** Trusted Types（頁內寫 `innerHTML` 不會丟錯），驗不到要驗的情境，改用 `news.google.com`：它的 CSP 帶 `require-trusted-types-for 'script'`，實測頁內寫 `innerHTML` 會丟錯。
- **結果**：選字後工具列出現，按翻譯後結果卡顯示缺 key 錯誤；浮球 4 個選單圖示正常；「收藏 / 紀錄」、「單字本」、「最近查詢」三個面板都打得開。`securitypolicyviolation` 只記到 Claude 自己測試寫入的那 1 筆，擴充沒有觸發任何違規。詳見 `MANUAL-QA.md`「頁面 UI 改用 DOM builder」。
- **未涵蓋**：選字是用腳本設定選取範圍再送 mouseup，不是真的拖曳滑鼠；沒有讀 content script 的 Console 例外，判斷依據是 UI 實際有畫出來，加上沒有收到違規事件；全文翻譯清單排版沿用 2026-11-07 的複驗結果，這次沒有重跑。

## 2026-11-21 — 字串型 error code 不對映成 HTTP 語意（結案：不做）

**裁決**：KAKA 同意「不做，有真實樣本再重開」，從 `PLAN.md` 缺資料區移除。只讀了程式碼，沒有改程式。

- **為什麼不做**：
  - `rate_limit_exceeded` 對映成 429 不會改變行為。`withRetry` 只包住 HTTP fetch，body 層的 `data.error` 在 retry 外面才解析，所以非串流路徑就算 body 寫數字 `'429'` 也不會重試（`handleOpenAICompatRequest` 讀碼確認；`streamOpenAICompat` 沒查）。429 本來就刻意排除在備援之外。
  - 只有 `model_not_found` 對映成 404 會多觸發備援，而且只影響有設 `fallbackModelId` 的 Groq／OpenRouter 模型。真正的模型下架通常回 HTTP 404，`checkedFetch` 已經接住；「HTTP 200＋body `model_not_found`」會不會發生不知道，repo 裡唯一的樣本是 `tests/background.test.js` 的 mock。
  - 「QA 不配 key」的裁決下拿不到真實 provider 樣本，不憑猜測建表。
- **重開條件**：真實 log 出現 HTTP 200＋body `model_not_found`，而且備援沒啟動。屆時只補 `model_not_found → 404` 一條，不建整張表。
- **相關程式**：`background.js` 的 `handleOpenAICompatRequest`／`streamOpenAICompat`／`isRetryable`／`withRetry`；`models.js` 的 `shouldFallbackModel`。

## 2026-11-20 — Alt+T 翻過單段後，全文翻譯快捷鍵改成翻整頁

Tier 3／4 補驗時發現，KAKA 裁示修正。

- **問題**：先用 Alt+T 翻一段，再按全文翻譯快捷鍵（Alt+A，`toggle-page-translation`），不會翻整頁，反而把剛翻的那段也還原掉。原因是單段翻譯也會把 `pageTranslationState.activated` 設成 true，而 `content/main.js` 的 `runPageTranslationTrigger` 只看這個旗標，就把頁面當成「已在全文翻譯」。從浮球或右鍵開全文翻譯不受影響。
- **修法**：狀態加 `fullPage` 旗標，只有 `startPageTranslationBeta` 會設成 true，還原時歸零（`content/page-translator-state.js`、`content/page-translator-panel.js`）；切換快捷鍵改看 `fullPage`。整頁翻譯中途按「停止」後再按快捷鍵，仍是還原，行為不變。
- **追加（同日，KAKA 裁示「popup 那處也一起改」）**：popup 的狀態與開始／還原也改看 `fullPage`（`content/page-translator-panel.js` 的 `handlePageTranslationPopupAction`，回傳的 `active` 一律是布林）。Alt+T 翻過一段後打開 popup，按鈕是「翻譯這一頁」，按下去開整頁；popup 的「還原」不會收掉單段譯文。`tests/content/page-translator.test.js` 新增 1 條，退回舊判斷時這條紅；全套 Jest 53 suites／890 tests 全過、0 skip。**未涵蓋：真的 popup 畫面**。測試用的 Chrome 把 `popup.html` 當一般分頁開，這時連沒按過 Alt+T 的新頁面都回「目前無法在這個分頁翻譯」，屬測試環境限制，與這次改動無關，所以沒有 popup 實際畫面的證據。
- 驗證：`tests/content/shortcut-trigger.test.js` 新增 1 條（只翻過單段時改為開整頁），退回 `main.js` 舊判斷時這條紅、其餘 10 條綠；全套 Jest 53 suites／889 tests 全過、0 skip。真擴充（Chrome for Testing＋模擬 provider，build `5eff034873b5`）：Alt+T 翻一段後送 `toggle-page-translation`，譯文區塊 1 → 7、新增 2 筆請求，6 個段落各 1 個譯文區塊（不重複）；再送一次，譯文區塊 0、面板關閉。e2e `page-translation` 3 PASS／0 FAIL。

## 2026-11-19 — 結果卡計數改頓號、歡迎頁加色彩守門測試

承接 11-18 改版的合併前自審。

- **結果卡優化模式的計數**：「錯誤 2 · 不自然 1」改成「錯誤 2、不自然 1」（`content/result-card.js` 的 `.g-opt-counts`），跟全文翻譯面板同一套「不用『·』當分隔」規則。`tests/content/writing-review.test.js` 補斷言，退回舊實作時變紅。
- **歡迎頁色彩守門**：新增 `tests/welcome-tokens.test.js`（4 條）：`ui-tokens.css` 要在 `<style>` 之前載入、`<style>` 不寫死色碼、元素不用 inline style 設顏色、用到的 token 都要在 `ui-tokens.css` 有定義。寫回 `#999`、加回 inline 色、引用不存在的 token、拿掉 `ui-tokens.css` 四種突變各紅 1 條。
- **追加（同日，KAKA 裁示「兩個都改」）**：popup 翻譯路線改成「雲端：Groq」「裝置端：瀏覽器內建翻譯」；Obsidian 筆記標題改成「### 優化（10:00）」、來源行的日期前改用全形逗號。**舊筆記不會回頭改**，同一份筆記裡新舊區塊的標題格式會不同。測試：`popup.test.js` 改期望值，`writing-review.test.js` 加標題、來源行與「不含 ·」三條斷言（退回舊實作 2 條紅，還原全綠），全套 51 suites／865 tests 過。
- **追加（同日，KAKA 裁示「剩下三處也一起改」）**：隱私權政策頁尾改成「翻翻吧原始碼在 GitHub，本政策隨擴充功能版本更新而修訂」；PDF 閱讀器分頁標題改「翻翻吧 PDF 閱讀器」；`screenshots/promo-marquee.html`、`promo-small.html` 的「·」「・」改頓號（這兩個是 10-14 換新版前的舊原始檔，新版 HTML 沒進 repo，改了不影響現行 PNG）。**商店小圖 `promo-small.png` 現行版本上有「翻譯・解釋・優化」**：用 LINE Seed TW Regular 18px 重畫成「翻譯、解釋、優化」，只替換文字那一條（像素變動僅 x 91–350、y 226–244）；原圖是 ClearType 次像素渲染，新的那行是灰階反鋸齒，放大看筆畫略細。**要重新上傳到 Chrome 線上應用程式商店才會生效**。`content/` 裡的「・」是條列符號的解析規則，保留。全套 53 suites／888 tests 過。
- 驗證：全套 Jest 53 suites／888 tests 全過、0 skip。沒跑 e2e：改動只有一行文案與測試，優化結果卡需要 API key，e2e 本來就驗不到。

## 2026-11-19 — 深色網頁上的錯誤譯文區塊改成看得清楚

- **問題**：全文翻譯失敗時插進網頁的錯誤區塊（`.ffb-page-translation-error`），底色寫死成淺粉色；但網頁底色偏深時，`getPageTranslationContrastTheme` 會把譯文字換成白色 `#f8fafc`，結果是淺粉底配白字。前一條改版的截圖時發現，改版前就是這樣。
- **修法**：錯誤區塊的底色與邊線改走 `--ffb-page-translation-error-bg`／`-border` 變數，深色網頁時由 `getPageTranslationContrastTheme` 一起換成半透明紅（`content/page-translator-renderer.js`）；「重試此段」鈕改用譯文動作鈕同一組 `--ffb-page-translation-action-*` 變數。淺色網頁的預設值與原本相同，外觀不變。
- 驗證：新增 2 條斷言（深色主題會帶錯誤底色、CSS 的錯誤底色與重試鈕走變數），退回舊實作時這 2 條變紅；全套 Jest 52 suites／884 tests 全過、0 skip。e2e（build `2c5f3f27d445`）：ui-panels＋legacy-regression＋page-translation 36 案＝32 PASS／0 FAIL／4 PARTIAL，PARTIAL 同既有。真擴充截圖在 `#121212` 網頁上改成深紅底白字；算得白字 14.3:1、重試鈕字 8.37:1。
- **未處理的疑點（計算所得，未在真實網站重現）**：深淺判斷門檻是 luminance 0.34，網頁底色剛好在門檻下方的中灰（約 `#9b9b9b`）時，白色譯文字對比只有約 2.7:1。一般譯文段落也一樣，是門檻本身的問題，不是錯誤區塊特有，這次沒動。

## 2026-11-18 — 網頁浮層與歡迎頁改用 Radix Colors（保留毛玻璃）

**裁決**：KAKA 看過三版 mockup（A 現況、B Radix＋毛玻璃、C Radix 實色）後選 B，也就是 2026-10-24 試作 `604f776` 的做法。試作分支直接併回 master 會在 `content.css` 等 6 檔衝突，所以在現行 master 上重做；試作分支 `origin/worktree-overlay-radix-eval` 留著沒刪。

- **浮層 `content.css`**：以試作版為底，套回 master 在試作之後的改動（刪掉 `.g-num`、`.g-chevron`、Diff View、`.ffb-page-translation-mark` 等沒有 JS 會產生的樣式；譯文區塊 `display: block`；只看譯文模式改用 `.ffb-page-source-ready`；減少動態時 selector 加 `:not(#ffb-rm)` 權重）。結果與試作相同：olive／lime／blue／red／amber／violet 各 12 階 token 只定義在 5 個浮層根節點，元件不寫色碼；深色模式改成重新定義同一組 token，`--ffb-dark-*` 全數移除；錯誤色收成 red 一種（原 `#f87171` 白底 2.8:1），焦點外框收成 lime 8 一種（原藍綠紫三套）。原 Sprint 3 併入本項的亮色錯誤色、焦點外框就此解決；glass 參數（透明度、blur）依裁決照舊。`content.css` 3,389 行 → 2,951 行。
- **全文翻譯面板文案**：「·」分隔改成逗號或括號，例如「已完成 0/4，失敗 4」「可見區域翻譯完成（8/8）」「本頁重點（已譯 1 段）」（`content/page-translator-panel.js`）。
- **歡迎頁**：`welcome.html` 改用 `ui-tokens.css`，跟 popup、設定頁同一套色彩，淡色光暈背景、毛玻璃外框；因此也有了深色模式（原本沒有）。三個供應商圓點的內嵌色碼改成 class，「推薦・免費」改「推薦、免費」，小於 12px 的字調到 12px，logo 光暈在減少動態時關閉。
- 新增 `tests/content/css-tokens.test.js`（5 條，取自試作）；`tests/content/css.test.js`、`tests/content/page-translator.test.js` 跟著改。`design.md` 1.5 節與第 2 節改成浮層、歡迎頁都已跟上。
- 驗證：全套 Jest 52 suites／883 tests 全過、0 skip（基準 51／878，多出的就是 css-tokens 5 條）；把一個元件色改回寫死的 `#1a73e8`，css-tokens 測試轉紅 1 條，還原後全綠。e2e（Chrome for Testing `chromium-1228`＋全新 profile，build `1189318af8fd`）：ui-panels＋legacy-regression 33 案＝29 PASS／0 FAIL／4 PARTIAL，與改動前同一套件的基準完全相同，PARTIAL 是既有的需 key／連外／重裝項；自動截圖看得到全文翻譯面板、單字本已換新色與新文案。另用同一套 harness 截真擴充 18 張圖（亮／暗 × 白色、深色、彩色漸層網頁 × 工具列、結果卡、全文翻譯面板＋浮球），各元件都正確換色、深色時跟著切換。截圖時看到深色網頁上插進網頁的錯誤譯文區塊（`.ffb-page-translation-error`）是淺粉底配淺色字、不好讀；那條規則在根節點外、這次沒動，改版前就是這樣。對比依現行 `content.css` 的 token 重算 94 組：白色網頁與深色模式全部 ≥ 4.5:1；亮色浮層疊在黑色網頁上有 10 組低於 4.5:1（工具列圖示最低 1.25:1），這是 `design.md` 已記的保留毛玻璃的代價，改版前也一樣。歡迎頁在瀏覽器實開亮、暗兩種，console 沒有錯誤。**未涵蓋**：日常 Chrome 實機觀感與各種真實網站上的毛玻璃效果，記在 `PLAN.md` 的實機觀感項等 KAKA 看。

## 2026-11-18 — Sprint 3 中期結案：單字高亮接網頁變動

- **單字高亮會跟著網頁變動補標記**：開著高亮時用 MutationObserver 監聽 `document.body`，新加入或文字改變的區塊等 250 ms 防抖動後只掃那一塊（`content/vocabulary-highlighter.js` 的 `startVocabularyHighlightObserver`／`flushVocabularyHighlightRescan`）。沿用整頁 80 個標記上限與原本的略過清單（翻翻吧自己的 UI、表單、程式碼等）；自己插入標記產生的變動用 `takeRecords()` 丟掉，不會回頭重掃；關閉高亮就停止監聽。比對器沿用上次整頁掃描的結果，期間新存的單字要等下次開啟或重整才算進去。
- **Sprint 3 四件事的結算**：dom.js innerHTML 改寫、深色模式第一階段、術語表已於 2026-09-30 完成；全文翻譯接網頁變動已在 2026-10-27（`cd0f9b7`，`bindPageTranslationContentWatcher`）隨自動接續一起做掉，PLAN 原本誤寫成「未開始」。亮色錯誤色、焦點外框與 glass 參數同在 `content.css`，和「網頁浮層套用 Radix token」〔待裁決〕要定的毛玻璃去留是同一件事，改併入該項，不在這裡先改亮色外觀。
- 驗證：新增 4 條 Jest（動態段落會標記、自家 UI 不標、關閉後不標、上限守住）。退回舊實作時「動態段落會標記」那條變紅；另做兩個突變（上限改成從 0 算、關閉時不停監聽）各紅 1 條。測試補上 afterEach 停掉各 vm context 的 observer（共用同一份 jsdom document，不停會讓上一個測試替下一個測試補標記）。全套 Jest 51 suites／878 tests 全過、0 skip。`npm run package` 成功（build `a505e4f095dc`；Mac 本機要先 `npm ci`，原本少裝 `pdfjs-dist` 會打包失敗）。e2e 用 Chrome for Testing（`chromium-1228`）＋全新 profile：48 案＝44 PASS／0 FAIL／4 PARTIAL，PARTIAL 是既有的需 key／連外／重裝項。真網站的無限捲動與 SPA 換頁還沒人驗，步驟見 `MANUAL-QA.md`「單字高亮：網頁新載入的內容自動補標記」。

## 2026-11-11 — 移除文件測試數 gate、修隱私權政策連結、歷史資料移出 repo

KAKA 同日裁決，承接下一條的審核。

- **文件不再記測試數，`check-docs` 整組移除**：刪 `scripts/check-doc-numbers.js`、`npm run check-docs`、CI 的兩個步驟，以及 `TESTING.md`／`MANUAL-QA.md`／`PLAN.md`／`project-overview.html` 的 `ffb:suites`／`ffb:tests` 標記與數字。理由：這組 gate 只保護「文件裡的數字」，數字本身對使用者沒有價值，卻在 11-10 讓 master CI 變紅而產品沒壞；測試有沒有過由 CI 的 Jest 步驟證明。本檔更早條目裡的 `check-docs` 字樣是歷史紀錄，保留原文。
- **隱私權政策連結**：歡迎頁與設定頁原本連到 `privacy-policy.html`，但該檔不在打包白名單、安裝後是壞連結。改連正式網址 `https://unomae.github.io/fan-fan-ba/privacy-policy.html`（實測 HTTP 200）。
- **刪 `replaceAll` 的 `clearing` 參數**與其 1 條測試：從未有呼叫端。「不從資料形狀推論清空意圖」的教訓留在註解；`PLAN.md` 對應技術債項移除，`MANUAL-QA.md` 該條改標不適用（計數不變）。
- **Jest 覆蓋率改為預設不開**：沒有任何工具或 CI 讀它，要量時跑 `npx jest --coverage`。
- **歷史資料移出公開 repo**：`archive/`（10 檔，含兩份決策看板）與 `qa-reports/`（73 檔）搬到知識庫 `40_Todo/archive/fan-fan-ba-repo-history/`，搬前以 `diff -rq` 確認兩邊一致；刪 `screenshots/` 內無引用的 Snipaste 5 張與 `mockups/` 6 張。git 歷史仍保有這些檔。
- 沒動：金鑰 sync→local、IndexedDB cutover、`MODEL_MIGRATIONS` 三組舊資料遷移（刪錯的代價是資料遺失，維持保留）。
- 驗證：Jest 51 suites／865 tests 全過、0 skip；`npm run package` 成功，`dist/pkg` 兩頁連結已是正式網址；`check-models --selftest` 7/7；`ci.yml` 可解析。未跑 e2e，兩個連結未在真瀏覽器點過。

## 2026-11-11 — 刪除零引用程式與孤兒檔、修正打包誤帶字型

- 打包：`fonts/` 內的 LINE Seed TW（兩顆 woff2＋授權檔）只給 GitHub Pages 上的 `privacy-policy.html` 用，擴充本體不載入，卻自 2026-10-28 起被整夾收進 zip。改列入 `PRUNE`，zip 由 10.2 MB 回到 3.2 MB，內含字型只剩 `jf-openhuninn-2.1.ttf`。
- 刪除沒有任何執行期呼叫端的程式：`renderDiff`（`content/utils.js`，優化卡早已不用 diff 檢視）與其測試、`CHEVRON_SVG`（`content/result-card.js`）、單字本的 `mergeItems` 與 `merge` 訊息 action（`vocabulary-store.js`；匯入與還原走的是 `vocabulary-backup.js` 的 `mergeBackup`＋`replaceAll`，不受影響）。
- 刪除沒有任何 JS 會產生的樣式：`.g-diff-*`、`.g-num`、`.g-chevron`、`.ffb-page-translation-mark(-error)`（含深色模式對應規則），`content.css` 少 96 行。
- 刪除孤兒檔：`tests/setup.js`（沒被任何設定或測試引用，生效的是 `jest.setup.js`）、根目錄三個 6 月的一次性預覽頁（`floating-ball-layout-preview.html`、`page-translation-card-color-preview.html`、`generate-icons.html`）；`.gitignore` 移除 Vitest 時代的殘留規則。
- 文件測試數由 864 更正為 866：改動前實跑是 867（文件自 11-10 起過期，master CI 的 `check-docs --verify` 因此是紅的），本次刪掉 `renderDiff` 的 1 條測試後為 866。
- 驗證：Jest 51 suites／866 tests 全過、0 skip；`npm run check-docs -- --verify` exit 0；`npm run package` 成功並核對 zip 清單。未跑 e2e 與真瀏覽器（本次沒有改到任何仍在使用的執行路徑）。

## 2026-11-10 — 修正全文翻譯的原文顯示與舊譯文

- 「只看譯文」模式下，等待中和失敗的段落會保留原文，成功後才隱藏。
- 原文變動或來源節點被移除時會撤掉舊譯文。仍在全文翻譯範圍內的段落會接續重翻。單段與批次都會核對原文和當前請求，過期結果不寫入畫面或計數。
- Windows Chrome 157（build `559f5b8d8db7`）用固定供應商回應複驗 3 案，原文顯示、同節點換文、在途舊回應皆通過。驗收說明見 `MANUAL-QA.md`，案例已加入 `e2e/run.js page-translation`。

## 2026-11-07 — 修腳本實測重現的 4 個問題

- 設定頁 390 px：搜尋框改成撐滿整列（窄螢幕規則原本被寫在後面的 320 px 上限蓋掉）。
- 儲存設定：該家金鑰從沒存過就不再問「要移除已儲存的金鑰嗎」，直接存其他設定；清空已存金鑰仍會確認，按取消仍會擋下存檔。
- 全文翻譯清單：插入的譯文區塊不再算成原頁 `<ol>` 的一項（原文第 2 項不會被推成 3.）；有序清單譯文保留原編號；「•」後沒空白也認成無序清單。
- 減少動態效果：浮球、工具列、結果卡、全文翻譯的轉場全部關掉（含續看提示），一般模式不變。
- Jest：51 suites／864 tests 全過、0 skip；新增 2 條回歸測試，退回修復都會變紅。真 Chrome 155、build `451ddc23b18a`（SW 指紋重載後一致）複驗 4 項通過，證據見 `MANUAL-QA.md`「2026-11-07 Mac 腳本實測」段。
- 未處理的疑點：全文翻譯面板「本頁重點」把無序清單譯文顯示成「• •關於…」。

## 2026-10-27 — 全文翻譯自動接續、免 key 設定與 OAuth 分類

- 全文翻譯維持每輪段落／字數限制，完成後自動接下一輪；捲動、內部捲動容器及新增文字內容會接續收集。單段翻譯維持按需執行。
- 自動接續保留累計與全部譯文；停止／還原會取消觀察與待處理請求，舊請求回傳不污染新 session，停止後可立即重新翻譯未完成段落。
- 主模型沒有存過金鑰且全文翻譯選內建模型時，可以在金鑰留空的情況下儲存；移除既有金鑰仍須確認。首次請求等待設定讀回，也處理設定早於全文翻譯腳本載入的時序。
- OAuth 只依明確的 `invalid_client`／`unauthorized_client` 分類為 Client ID 問題，取消或一般 client 請求錯誤不再直接歸為設定不正確；未調整 Google Cloud 設定或驗證正式登入。
- Jest：51 suites／862 tests 通過，0 failed、0 skipped。全新 Chrome 155 測試 profile、真 storage／真內建模型（build `0c72fb4c1ca3`）通過無 key 儲存重開、18 段捲動接續、動態追加、停止與還原。
- 測試環境：Chrome 149＋Playwright 預設啟動時模型回 `Model not available`；Chrome 155 移除停用背景網路／元件更新的預設旗標後真翻譯成功。此差異不能當作所有 Chrome 版本皆已驗證。
- e2e 浮球桌機靜置檢查先把滑鼠移出浮球再量測，維持原半藏斷言；未修改版也會在 hover 時量到 `-2px`，不能拿 hover 當靜置。
- 更新後 scoped e2e（ui-panels＋legacy-regression）：29 PASS／0 FAIL／4 PARTIAL；ui-panels 13/13。4 項仍保留原有未涵蓋部分：需 key 的翻譯、敏感頁連外、以清空 storage 模擬重裝、設定備份僅驗匯出結構，不能宣稱完整真人驗收通過。
- KAKA 2026-10-27 接受保留這 4 個既有 PARTIAL，核准本輪提交與推送；正式 OAuth 登入、人眼譯文品質與上架驗收未結案。

## 2026-10-23 — e2e 啟動時確認 service worker 是現行版

**問題**：同一個測試 profile＋同一個版本號時，Chrome 會一直跑快取的舊 `background.js`；原本 `launch` 只比 manifest 版本號，看不出來。p2 profile 因此長期測到舊 background（PLAN「實機測試發現 2026-10-22」）。
**修法**：
- `scripts/build-id.js`（新）：算整包內容的 sha256 前 12 碼；`npm run package` 在 dist/pkg（與 zip）的 `background.js` 尾端加 `self.FFB_BUILD_ID = '…'`。原始碼不帶指紋。
- `e2e/lib/harness.js` 的 `launch`：叫醒 SW 讀指紋跟磁碟比。一致就放行；不一致自動 `chrome.runtime.reload()` 一次再比；仍不一致或 dist 沒指紋就停並說明原因。每次 relaunch 都會再檢查。

**驗證**：Jest 50 suites／842 tests 全過（新增 `tests/build-id.test.js` 11 條：指紋讀寫、重複蓋不疊行、任一檔變就換指紋、原始碼無指紋、判斷函式六種情境）。e2e 在 p2 實跑：
- 舊版 SW（無指紋）→ 偵測到、reload、確認現行版 ✓；打包後未 reload（舊指紋）→ 同樣自動修正 ✓；正常情況直接通過 ✓。
- 「reload 後仍不一致」的停止路徑真實環境造不出來，只有單元測試覆蓋。
- 全套 41 PASS／0 FAIL／4 PARTIAL（4 個 PARTIAL 同既有，都需 API key 或外部帳號）。
- **合併前自審補修（同日）**：①任何一步丟錯都先關瀏覽器再丟（原本 options 頁載入失敗會留 Chrome 鎖住 profile）；②讀 SW 指紋每次限 3 秒（原本卡住的 worker 會讓檢查永遠掛著）；③reload 前的 worker 物件不再採信（原本可能讀到還沒終止的舊 SW 而誤判失敗）；測試暫存夾跑完會清掉。新增 `tests/e2e-sw-check.test.js` 7 條（假 context），三項修正各做一次突變都會讓對應測試轉紅。Jest 51 suites／849 tests 全過；e2e 全套 41／0／4，另造一次「dist 內容變了但 SW 沒換」跑 ui-panels，自動 reload 後 13/13。
- **未重現的疑點**：第一輪全套出現 1 次 T8 FAIL（收藏後 2 秒按鈕仍是「收藏中」，但單字已寫入）。那輪跑到一半時另一個 session 重新打包了 dist/pkg，可能是原因但無法證明；之後 ui-panels 連跑 2 次、全套 1 次，T8 都通過。

## 2026-10-23 — popup 與設定頁改用 Radix Colors，精簡元素與文案

**追加（同日）**：KAKA 看過後，色彩與刪掉的重複文字保留，但視覺要回到上一版。改回：淡黃／淡綠光暈背景、毛玻璃外框與陰影、圓角 16／14、1px 線、卡片 hover 上浮、模型大卡漸層、Groq 卡淡綠底、淡綠次要按鈕、膠囊狀態標籤、標題 24／22、欄位高 42 與聚焦光圈；popup 回到 32px logo 綠黃光暈（減少動態效果時關閉）、實心圓點、膠囊供應商標籤。氛圍與陰影收進 `ui-tokens.css`（`--page-bg`、`--shell-bg`、`--shadow-*`），色值仍是 Radix。

**範圍**：KAKA 給一份 11 條的介面優化準則（不用「·」分隔、去冗餘說明、Radix Colors、光學對齊與同心圓角、0.5px 線、少動畫、字級 ≤ 4 種、少判斷、少裝飾圓角陰影與左側色條、去 eyebrow），套到 popup 與設定頁。浮層（`content.css`）與歡迎頁不在這次範圍。
- **token**：新增 `ui-tokens.css`（Radix lime／olive／amber／red／blue，含 dark），popup 與設定頁共用，打包清單加入。設定頁原本約 130 行的暗色覆寫規則整段刪除，改由 token 切換。
- **popup**：拿掉副標、「目前狀態」卡、三格健康狀態、底部 API 狀態燈與「已切換」提示（都在重複模型清單已表達的事）。只在選的模型缺金鑰時顯示紅色提醒，「填寫金鑰」直接開設定頁 `#model`。模型右側標籤改成供應商名稱，五色徽章改成同一種灰字。logo 光暈與狀態燈脈衝動畫移除。新增深色模式（token 免費得到）。
- **設定頁**：拿掉跟 h1 重複的「設定總覽」與跟卡片重複的三格數字列；麵包屑只留「← 返回總覽」；面板標題統一成卡片名稱；刪掉所有 `panel-badge`、供應商卡的「備用／進階／OpenAI 相容」標籤、三段只是重述標題的說明句；Obsidian 與隱私的綠色說明框改成一般段落；上限改寫在欄位標籤（最多 20 個／500 筆）。金鑰標籤視覺上只顯示「API Key」，供應商名稱留給搜尋與螢幕閱讀器（`visually-hidden`）。儲存成功訊息從黃色改成品牌綠；「新增」標籤從紅色改成資訊藍，紅色只留給錯誤。
- **文案**：模型說明、總覽摘要、模型比較耗時、診斷摘要、快照標籤裡的「·」「・」改成逗號或頓號；模型比較與隱私卡片的說明式摘要拿掉。
- **順手修**：設定頁深色區塊結尾有一條缺 `{` 的空選擇器（`#vocabularyBackupStatus, #vocabularyBackupReminder,`），隨整段刪除。

**驗證**：Jest 49 suites／831 tests 全過（新增 4 條：面板標題＝卡片名稱、popup 缺金鑰提醒 3 條；改掉依賴已刪元素的斷言）。本機注入假 `chrome.*` 的預覽伺服器看過設定頁總覽、模型、隱私、備份（淺色、深色）與 popup（缺金鑰）。真擴充（Chromium 載入 dist/pkg）截過設定頁與 popup 淺色、深色，console 錯誤 0；e2e 全套 41 PASS／0 FAIL／4 PARTIAL，與基準相同。

## 2026-10-23 — e2e T4/T7 在 Win 失敗：125% 縮放的次像素誤差

**根因**：Windows 125% 顯示縮放讓貼齊右緣的主球量到 +0.2px，T4/T7 寫死「溢出 ≤ 0」才判 FAIL；版面本身正常（四鈕 -7.8、拖上下緣 0、桌機半藏 24px）。對照實驗：同一顆球強制 DPR 1 溢出 0、1.25 溢出 0.2，class 與 transform 相同（`468b4de`）。先前記的「四鈕超出 7.8px」實測是 -7.8。
**修法**（KAKA 選 A）：`e2e/suites/ui-panels.js` 的主球與四鈕溢出判準容許 0.5px（`SUBPIXEL`），不到 1 個實體像素、看不出裁切。

**驗證**：Win 連跑 3 次 ui-panels 皆 13/13（Chrome for Testing 全新 profile 2 次、品牌版 p2 1 次）。突變：把取消半藏的 `max-width: 480px` 改成 `1px`，T4/T7 轉紅（主球溢出 24.2px），還原後回綠。另有一筆疑點未重現：改完第一次跑出 12 案 11 PASS／1 FAIL，原文沒留下，之後 4 次都是 13/13。

## 2026-10-23 — 設定頁說明文字精簡（補做報告第 1、2、3、5 項）

**範圍**：KAKA 問「報告列的是不是都做了」，對照後有 3 項沒做、5 項換了做法；KAKA 指示補第 1、2、3、5 項（第 4、6、7 項維持現行做法）。
- **解釋語言**：選單第一項改成「跟隨翻譯語言（建議）」（`models.js` 的 `EXPLANATION_LANGUAGE_OPTIONS`）。
- **`{{pageUrl}}`**：自訂動作編輯器的變數按鈕與「複製給 AI 的說明」不再列它，說明文字也不用再解釋。驗證仍沿用 `CustomActions.VARIABLES`，已經寫了 `{{pageUrl}}` 的動作照常能存、照常換成空白。
- **快捷鍵**：總覽頁尾顯示瀏覽器實際綁定的兩組快捷鍵（`chrome.commands.getAll()`，沒綁的寫「未設定」），旁邊「更改」開 `chrome://extensions/shortcuts`；頁尾連結改名「使用說明」。
- **內建動作**：「內建」標籤加鎖頭，滑過說明「只能停用或調整順序；要改內容請按「以此為範本」」，拿掉原本的 ⓘ「內建動作能改什麼？」；「用 AI 協助設定」改名「複製給 AI 的說明」。

**驗證**：Jest 49 suites／829 tests 全過（新增 4 條：選項文字、變數按鈕與 AI 說明不含 pageUrl、內建列鎖頭與按鈕名稱、總覽快捷鍵含未設定與讀不到時收起）。真擴充淺色、深色：總覽快捷鍵顯示 ⌃⇧S／⌃⇧A、4 個內建動作有鎖頭、變數按鈕 4 顆、解釋語言選項文字、380px 無橫向捲動，頁面錯誤 0。e2e 全套 41 PASS／0 FAIL／4 PARTIAL，與基準相同。

## 2026-10-23 — 設定頁說明文字精簡（第二、三階段：ⓘ、金鑰狀態、拆備份卡、功能介紹搬歡迎頁）

**範圍**：接續同日第一階段，KAKA 指示「go 第二階段、第三階段」。動 `options.html`、`options.js`、`welcome.html` 與測試、文件。
- **ⓘ 說明**：規則細節收進可點開的 `details.more-info`（結果卡換模型、自訂端點連線權限、內建動作能改什麼、術語表比對規則與 CSV 格式、模型比較用的設定、單字本自動快照）。原本報告建議用 `popover`，改用 `<details>`：不用處理定位、鍵盤與螢幕閱讀器原生支援，jsdom 也測得到。
- **金鑰狀態**：「必填／選填」換成依表單上選的模型（含各功能）即時顯示「使用中／缺 Key／已填／未填」（`renderProviderKeyStates`），自訂端點要網址、模型名稱、金鑰都填才算已填；主模型下拉改變時也會重算。
- **備份**：拆成「設定檔」「單字本」兩張卡；密碼欄只在勾選「加密包含 API Keys」後出現。匯入加密備份卻沒填密碼時，會打開密碼欄、聚焦並說明原因，什麼都不寫入（原本是丟「密碼至少 8 個字元」）。匯入舊版明文備份時，成功訊息後面提醒重新匯出成加密版。
- **隱私**：分頁改名「隱私」，功能與快捷鍵介紹搬到歡迎頁「小技巧」；總覽頁尾加「使用說明與快捷鍵」連到歡迎頁。字典卡、快捷鍵、結果卡三個「新增」標籤隨介紹一起拿掉。
- **樣式統一**：欄位旁提示 `label .hint` 從 `#98a2b3`（白底約 2.6:1）改用 `--muted`；單字本狀態、診斷說明的行內樣式改用 `.field-note`；刪掉只給功能介紹用的 CSS。順手修掉診斷說明裡粗體被 `.security-note strong` 撐成獨立一行的既有問題。

**驗證**：Jest 49 suites／825 tests 全過（新增 4 條：金鑰狀態隨模型與欄位變化、自訂端點三欄都填才算已填、密碼欄隨勾選顯示、加密備份缺密碼時打開密碼欄且不寫入；原本依賴功能介紹標籤與明文匯入訊息的 7 條測試改成新行為）。e2e 全套 41 PASS／0 FAIL／4 PARTIAL，與基準相同。真擴充淺色、深色：總覽、未儲存提示、存檔、網址直達、搜尋跳轉、勾選加密出現密碼欄、ⓘ 展開、380px 備份頁無橫向捲動、歡迎頁小技巧，頁面錯誤 0。

## 2026-10-23 — 設定頁說明文字精簡（第一階段：只改文案）

**範圍**：KAKA 看過文案精簡報告後選「先只改文案」；只動 `options.html` 的說明文字、placeholder 與兩條沒人用的 CSS，不改 JS 與版面。
- 刪掉各區開頭的導言（總覽卡片已有摘要）、與欄位名稱或選單選項重複的說明（翻譯目標語言、解釋語言、朗讀語音、Obsidian 資料夾）。
- 同一件事只講一次：「API Key 不會同步」從 4 處收成雲端同步區一處；備份區重複說明加密規則的「API Key 備份提醒」整塊拿掉。
- 金鑰取得方式改成「取得 Key ↗」連結，格式交給既有 placeholder（`gsk_…`、`AIza…`、`sk-or-…`）；Vault 留空規則、術語表「含子網域」改寫進 placeholder。
- 上傳／下載會覆蓋哪一邊，原本就有確認框說明，頁面上那行提示拿掉。
- 說明文字（不含隱私區的功能介紹）實測 2,113 → 671 字。

**驗證**：Jest 49 suites／821 tests 全過；重新打包 `dist/pkg` 後，真擴充互動腳本淺色、深色各一輪（總覽、未儲存提示、存檔、網址直達、搜尋跳 Obsidian、380px 無橫向捲動），頁面錯誤 0。只動靜態文字，這輪沒重跑整套 e2e。

## 2026-10-23 — 設定頁改成總覽首頁＋卡片，加上未儲存提示與深色模式

**範圍**：KAKA 從三個設計提案選定「總覽首頁＋Bento 卡片」；只動 `options.html`、`options.js` 與測試、文件。
- **總覽**：打開設定先看預設模型、已填金鑰數、雲端同步三個數字；「需要注意」只列會讓功能壞掉的事（預設模型、字典、全文翻譯選的模型缺金鑰）。9 個分類改成卡片，各自顯示目前已儲存的值與狀態（綠＝已設定、黃＝要處理、灰＝未設定）；模型卡較大，逐家列出金鑰有沒有填。摘要讀 storage，不讀表單，storage 一變就重畫。
- **詳細頁**：點卡片進入，上方「← 總覽 / 分類名稱」。網址帶 `#分類`（例如 `options.html#cloud`）可直接開到該分類，瀏覽器上一頁回總覽。搜尋框移到頁首，總覽與詳細頁都能用 Ctrl／⌘K。
- **儲存**：仍是「儲存設定」一顆按鈕（模型與金鑰要交叉驗證、自訂端點要在點擊當下要權限、術語表有衝突偵測，這輪不改成自動儲存）。儲存列改成 sticky 貼在視窗底；不經這顆按鈕的分類（動作、比較、備份、雲端、隱私）不顯示它。改了欄位會顯示「有未儲存的變更」，回總覽會列出是哪個分類，有沒存的東西時關頁會跳瀏覽器確認。存檔被擋下時提示留著。
- **深色模式**：跟著系統，色票沿用 `design.md` 的 `--ffb-dark-*`。新增配色的文字對比實測都在 4.5:1 以上（最低 4.68）；「← 總覽」改用 `#3f7a1c`，因為品牌綠 `#5a9a2e` 在白底只有 3.4:1。
- 卡片沿用 `.settings-tab[data-panel]`，搜尋、新功能標籤、e2e 的 `openOptionsPanel` 都不用改；唯一改的既有斷言是選中分類的屬性從 `aria-selected` 換成 `aria-current`（`aria-selected` 不該用在一般按鈕上）。

**驗證**：新增 `tests/options-overview.test.js` 20 條（卡片與分類對應、進出詳細頁、網址直達與 popstate、儲存鈕只在該出現的分類、摘要各種狀態、提醒規則、未儲存提示與關頁攔截、存檔成功清除／失敗保留）。Jest 49 suites／821 tests 全過。真擴充（Chrome for Testing＋拋棄式 profile）跑互動腳本：淺色、深色各一輪，含 380px 寬無橫向捲動、搜尋跳轉、網址直達，頁面錯誤 0。e2e 全套 41 PASS／0 FAIL／4 PARTIAL（與改版前基準相同，4 項 PARTIAL 都是需要金鑰、連外或帳號的既有限制）。KAKA 實機看觀感仍在 `PLAN.md`。

## 2026-10-23 — Wikipedia 全文翻譯收集得到段落

**範圍**：`PLAN.md`〈實機測試發現〉的 Wikipedia 一條，只動 `content/page-translator-collector.js`。
- 原因：Wikipedia 載入後在 `<body>` 加 `uls-dialog-sticky-hide`，排除彈出視窗的規則 `[class*="dialog" i]` 往上找命中 `<body>`，整頁段落都被當成在對話框裡，面板只顯示「目前沒有新段落」。不分模型，全文翻譯、Shadow DOM 收集與單段翻譯都受影響（三者共用 `isPageTranslatableElement`）。
- 修法：class 名稱比對抽成 `isInsideOverlayLikeClass`，最近的命中是 `<html>` 或 `<body>` 時不算。段落外面若有真正的 modal／popup，`closest` 會先碰到它，照樣排除。`role`、`aria-hidden`、`nav` 等語意規則與字詞清單不變。

**驗證**：新增 4 條測試（body 帶 dialog、html 帶 modal 照樣收集；真正的 modal、cookie-popup 照樣排除）。兩個方向的突變各紅 2 條（拿掉例外紅「照樣收集」兩條、永不排除紅「照樣排除」兩條），還原後 SHA-256 一致；全套 48 suites／801 tests exit 0、0 skipped。e2e（p2 重載後逐組跑）：ui-panels 12/13（T4/T7 為既有失敗）、hostile-data 5/5、legacy-regression 16 PASS／4 PARTIAL、vocab-import 7/7。真 Chrome 156 對 Wikipedia「Supply chain」用內建翻譯：第一輪 5/5、繼續翻譯 6/6、0 錯誤。

## 2026-10-22 — 內建翻譯第一次下載模型不再逾時

**範圍**：`PLAN.md`〈實機測試發現〉的三條：首次下載整輪逾時、進度條倒退與卡住、`translate()` 錯誤是英文。
- 串流請求原本一律 30 秒逾時；收到 `download-start`／`download-progress` 後改成「5 分鐘沒有新進度才逾時」，每次進度重新計時。非內建翻譯仍是 30 秒（`background.js` 的 `ai-stream` 監聽）。
- `create()` 前先查 `availability()`，不是 `available` 就送 `download-start`；只用來延長逾時，不畫進度條（SW 的 availability 偏保守）。
- 同一組語言同時只建立一個翻譯器（`acquireBuiltinTranslator`）：後到的請求接上同一個下載、先補一次目前進度；建立時不帶請求的 signal，單一請求逾時或取消只放棄自己的等待（`waitWithSignal`），最後一個使用者用完才 destroy。
- `translate()` 失敗包成「瀏覽器內建翻譯失敗（來源 → 目標）：原因」。
- 一輪全文翻譯結束就收起下載進度條，失敗時不再卡在「正在下載翻譯模型 0%」（`hidePageTranslationDownloadProgress`）。

**驗證**：新增 7 條測試（`background` 6、`page-translator` 1），原本的進度事件測試改為先收到 `download-start`。七個突變各跑一次皆紅（下載不延長逾時、不送 download-start、不共用建立、取消不放棄等待、錯誤不包、一般逾時放寬、結束不收進度條），還原後 SHA-256 一致；全套 48 suites／797 tests exit 0、0 skipped。e2e（p2，先 `chrome.runtime.reload()` 確認是新版 background）：hostile-data 5/5、legacy-regression 16 PASS／4 PARTIAL、vocab-import 7/7、ui-panels 12/13——T4/T7 換回修改前的程式同樣失敗，另記 PLAN。真 Chrome 156 實測（目標語言暫改日文觸發新下載）：第一輪 4/4、繼續翻譯 7/7、0 錯誤。**未驗**：這次 en→ja 下載只花約 6 秒，超過 30 秒的長下載只有單元測試涵蓋。

## 2026-10-22 — PLAN 第 6 項結案：同類專案調研兩條線索都已實作

**範圍**：`PLAN.md` 原第 6 項〈同類專案調研的兩條待裁線索〉，兩條都已做完，從 PLAN 移除。
- **Chrome 內建 AI 翻譯** → 已做成內建翻譯 provider 與下載進度條（見 2026-09-21 兩條）；真實網頁人驗仍留在 PLAN 第 7 項。
- **自訂 OpenAI 相容端點**（`kiss-translator`／`MTranServer` 顯示是本品類標配，與 `check-models.js` 一個偵測、一個逃生）→ 已實作（見 2026-09-30）。

**保留的實測紀錄**（2026-09-20，Chrome 152，Mac；細節另見 memory `reference_chrome_builtin_ai_probe`）：
- en→zh-Hant 首次含下載 4.8 秒；模型就緒後 20 段批次 313 ms（15.7 ms/段），並行沒有加速；譯文為全形標點；磁碟增量約 776 MB（`df` 差值，不是純語言包大小）。
- MV3 service worker 對從未下載過的 en→ko 直接 `create()`，不需手勢就會下載（含下載 14.8 秒）；手勢限制只在一般網頁。SW 的 `availability()` 偏保守，要看 `create()` 結果。
- `downloadable` 不是承諾：下載 100% 後仍拋過 `NotSupportedError`，`create()` 失敗要當正常路徑處理並退回雲端 provider。
- 只能翻譯，做不到詞典結構化輸出與 optimize；Prompt API 在 Chrome 152 存在，但 KAKA 2026-09-20 裁決不驗。Edge 結果不外推 Chrome（Edge Beta 154 沒有 Prompt API、標點為半形）。

## 2026-10-22 — 浮球面板不再把面板名存進 Obsidian 週記

**範圍**：`PLAN.md`〈介面與操作體驗（續 3）〉浮球三面板假 `savedSel` 一條。
- 新增 `resultCardPanelMode` 旗標（`content/state.js`）。浮球「收藏 / 紀錄」「最近查詢」「單字本」三個面板開啟時呼叫 `setResultCardPanelMode(true)`，隱藏寶石鈕並收起 Obsidian 面板（`content/result-card.js`、`content/floating-ball.js`）。
- 從最近查詢還原一筆（`applyHistoryState`）或發出新查詢（`triggerAction`）時離開面板模式；寶石鈕回來，存入用的是真的原文（`content/main.js`）。
- `saveToObsidian` 在面板模式下直接不送出，防之後有其他入口繞過按鈕（`content/obsidian.js`）。

**驗證**：新增 5 條測試（`floating-ball` 4、`card-model-override` 1）。四個突變各跑一次皆紅（面板不設模式紅 3、存入不擋紅 3、還原不離開面板紅 1、新查詢不清旗標紅 1），還原後 SHA-256 一致；全套 48 suites／790 tests exit 0、0 skipped（主樹實跑）。e2e（`C:/tmp/ffb-qa/p2`）：最後一次完整跑 41 PASS／0 FAIL／4 PARTIAL，與修改前基準相同；同一份程式前兩次完整跑分別出現 7 個與 1 個 FAIL，失敗案每次不同（第二次只有 T8 收藏按鈕停在「收藏中」），四組分開跑全過，原因未查明，記為全量跑不穩定。實機三面板操作列入 `MANUAL-QA.md`，未驗。

## 2026-10-22 — 整版 review 遺留：多分頁術語表覆蓋、被刪動作復活

**範圍**：`PLAN.md`〈整版 review 遺留〉的前兩條，只動 `options.js`。
- 術語表在別處被改（其他設定分頁、設定檔匯入、雲端同步）：編輯器沒動過就換上最新內容並提示；動過就保留手上的內容並提示（`initGlossarySync`）。
- 存檔前再讀一次 storage，開頁後被別處改過且這頁也改了，就不寫術語表、其他設定照存，訊息講明術語表沒有存。自己寫入觸發的變更事件用 `glossaryPendingWrite` 認出來，不誤報（`writeGlossary`）。
- 編輯中的自訂動作在別處被刪：存檔時跳確認，選另存就用新 id 存成新動作，選取消就放棄編輯、不寫入（`saveActionFromEditor`）。

**驗證**：新增 6 條測試（`options-glossary` 4、`options-actions` 2）。五個突變各跑一次皆紅（不監聽紅 2、不比對 storage 紅 2、不認自己寫入紅 1、拿掉刪除檢查紅 2、不換新 id 紅 1），還原後 SHA-256 一致；全套 48 suites／785 tests exit 0、0 skipped（主樹實跑）。未驗：e2e、實機兩個設定分頁同時操作。

## 2026-10-19 — 合併前自審：補修 3 條，3 條記入 PLAN

**範圍**：`fix/review-data-loss` 合併前跑 `/code-review` 自審，找到 9 條；修掉這次修法帶進來或放大的 3 條。
- 損毀（非物件）的術語表存檔不再被當成空表匯出、清掉還原端的術語表（`options.js`，`278140f`）。
- 術語表讀取失敗時，頁面上方的儲存訊息改為錯誤樣式並講明術語表沒有存（`options.js`，`6b6b76c`）。
- 從最近紀錄還原時作廢進行中的請求，舊串流不再把還原的卡片蓋回原本的動作（`content/result-card.js`，`375989c`）。
- 多分頁編輯術語表互相覆蓋、編輯中被刪的自訂動作會復活、模型下架改跟隨主模型無提示：記入 `PLAN.md`〈整版 review 遺留〉。

**驗證**：修前各自實跑皆紅、修後皆綠；全套 48 suites／779 tests exit 0、0 skipped。

## 2026-10-19 — 整版 review 第三批：修 4 個低風險問題

**範圍**：同一輪 review 的低風險項，分支 `fix/review-data-loss`。
- 新手引導把自訂端點的金鑰也算進「已設定 API Key」（`welcome.js`，`b54cc00`）。
- 雲端上傳訊息與同步紀錄的一般設定數不再把術語表算成一個設定（`cloud-sync.js` `countCloudGeneralSettings`，`1b32a6d`）。
- 存過但清空的術語表也帶進設定檔與雲端，還原端跟著清空；從沒存過才不帶（`options.js` `buildSettingsBackupPayload`，`412dee4`）。
- 術語表或自訂端點網址／模型名稱改變時清空回應快取，不再拿舊譯法或舊端點的結果（`content/main.js`，`6f1220c`）。

**驗證**：新增 6 條測試，修前各自實跑皆紅（R-02 先只加計數函式，確認紅在計數 3≠2 而非函式不存在）、修後皆綠；全套 48 suites／775 tests exit 0、0 skipped（worktree 內實跑）。未驗：e2e、實機擴充、真雲端同步。

## 2026-10-19 — 整版 review 第二批：修 6 個功能出錯的問題

**範圍**：同一輪 review 的功能出錯類，分支 `fix/review-data-loss`。
- popup 快選不再列出只能全文翻譯的瀏覽器內建模型；選成主模型會讓選字翻譯、解釋、優化全部被拒（`popup.js`，`e20d16e`）。
- 匯入設定檔／雲端下載時，全文翻譯「跟隨主模型」（空字串）不再被補成預設 Groq（`options.js` `normalizeImportedSetting`，`ef213bf`）。
- 自訂動作圖示名稱是 `constructor` 這類物件內建屬性時退回預設圖示，不再讓動作清單渲染失敗（`content/custom-action-render.js`，`82a7f3c`）。
- 從最近紀錄還原後，換模型或改原文重查跑的是還原的那個動作，不再沿用還原前的動作（`content/result-card.js`、`content/floating-ball.js`，`dd7b0cc`）。
- 自訂動作編輯器帶 `hidden` 時真的隱藏；原本被 `.field` 的 `display: grid` 蓋掉，一直顯示（`options.html`，`201ad8b`）。
- 內建翻譯下載進度條的寬度改以 important 寫入，壓得過 `content.css` 的 `width: 0% !important`；原本長條永遠是 0（`content/page-translator-panel.js`，`a8d3072`）。

**驗證**：新增 9 條測試，修前各自實跑皆紅、修後皆綠；全套 48 suites／769 tests exit 0、0 skipped（worktree 內實跑）。進度條與編輯器另在瀏覽器以原始 CSS 實測：進度條修前 0px、修後 84px；編輯器帶 hidden 時 display 由 grid 變 none。未驗：e2e、實機擴充、真實內建翻譯下載。

## 2026-10-19 — 整版 review 第一批：修 4 個會讓使用者資料不見的問題

**範圍**：v1.11.1..master 整版 review（主 session 跨模組四個重點＋Codex 逐檔）找出的資料遺失類問題，分支 `fix/review-data-loss`。
- 自訂動作指定的模型被移出清冊後，讀取時整筆被略過、下次存檔就永久刪掉；改成模型退回跟隨主模型、動作保留（`custom-actions.js` `normalizeActionList`，`22f3319`）。
- 術語表載入失敗時按「儲存設定」會寫回空表；兩個設定頁同時開著時，只改模型的那頁會把另一頁剛存的術語蓋回舊表。改成讀取失敗不寫、內容沒改不寫（`options.js`，`b93f40e`）。
- 自訂動作編輯器存檔以開啟當下的快照為底，會撤銷編輯期間在別處改的釘選／順序；改以清單最新的同一筆為底（`options.js` `readActionEditorDraft`，`68ae480`）。

**驗證**：新增 5 條測試，修前各自實跑皆紅、修後皆綠；全套 48 suites／760 tests exit 0、0 skipped（worktree 內實跑）。未驗：e2e、實機設定頁。

## 歷史封存索引

母檔只保留近期紀錄；舊段整段搬進 `docs/archive/`，內容原樣保留不重寫。PLAN／MANUAL-QA／design.md 寫「見 `CHANGELOG.md` 2026-09-xx」的指標，內容在下列封存檔。

- [`docs/archive/CHANGELOG-2026-08_10-01.md`](docs/archive/CHANGELOG-2026-08_10-01.md) — 2026-08-25～2026-10-01，37 條＋`v1.10.x` 摘要
