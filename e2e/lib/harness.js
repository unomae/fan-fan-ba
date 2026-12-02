// e2e 共用骨架：設定解析、瀏覽器啟動、fixture 站、常用 UI 操作、結果記錄。
// 設計前提（讀 e2e/README.md 有完整說明）：
// - 優先路徑：FFB_E2E_EXECUTABLE 指向 Chrome for Testing → --load-extension 自動安裝，免人工前置。
// - 備援路徑：品牌版 Chrome + 「已經手動載入未封裝擴充」的拋棄式 profile（Chrome 137 封鎖
//   --load-extension、133 起 unpacked 綁開發人員模式開關，自動化重啟會把擴充停用／移除）。
// - 用 playwright-core，不下載瀏覽器。
// - 測試會改寫該 profile 的擴充資料，**只能指向拋棄式 profile**，絕不可指向日常瀏覽器。
const { chromium } = require('playwright-core');
const http = require('http');
const path = require('path');
const fs = require('fs');
const { readBuildId, checkBuildId } = require('../../scripts/build-id');

const DEFAULT_EXT_ID = 'cegcbfkgfobpoiaobdedldlabbddbghk';

function loadConfig() {
  const profile = process.env.FFB_E2E_PROFILE;
  if (!profile) {
    throw new Error(
      'FFB_E2E_PROFILE 未設定。這支 e2e 需要一個「已用『載入未封裝項目』裝好 dist/pkg」的拋棄式 Chrome profile；\n'
      + '  例：FFB_E2E_PROFILE="C:\\tmp\\ffb-qa\\p2" npm run e2e\n'
      + '  前置步驟見 e2e/README.md。絕對不要指向你日常在用的 profile。');
  }
  if (!fs.existsSync(profile)) throw new Error(`FFB_E2E_PROFILE 指到不存在的路徑：${profile}`);
  const executable = process.env.FFB_E2E_EXECUTABLE;
  if (executable && !fs.existsSync(executable)) throw new Error(`FFB_E2E_EXECUTABLE 指到不存在的路徑：${executable}`);
  return {
    profile,
    extId: process.env.FFB_E2E_EXT_ID || DEFAULT_EXT_ID,
    channel: process.env.FFB_E2E_CHANNEL || 'chrome',
    executable,
    port: Number(process.env.FFB_E2E_PORT || 4801),
    artifacts: process.env.FFB_E2E_ARTIFACTS || path.join(__dirname, '..', '.artifacts'),
  };
}

// ── fixture 頁 ──────────────────────────────────────────────
const ARTICLE = `<p id="p1">Machine translation quality depends on context and domain knowledge.</p>
<p id="p2">The merge strategy decides which device wins when two clients disagree about progress.</p>
<p id="p3">A snapshot is the last rescue rope when a user deletes the whole vocabulary by accident.</p>`;

function buildPages(port2) {
  return {
    '/plain': `<h1>Plain article</h1>${ARTICLE}`,
    '/frames': `<h1>Frames host</h1>${ARTICLE}
      <iframe id="same" src="http://127.0.0.1:${port2 - 1}/plain" width="320" height="140"></iframe>
      <iframe id="cross" src="http://127.0.0.1:${port2}/plain" width="320" height="140"></iframe>`,
    '/shadow': `<h1>Shadow host page</h1>${ARTICLE}
      <div id="host"></div>
      <script>
        const r = document.getElementById('host').attachShadow({mode:'open'});
        r.innerHTML = '<p>Shadow paragraph one about translation.</p>' +
                      '<p>Shadow paragraph two about vocabulary.</p>' +
                      '<p>Shadow paragraph three about snapshots.</p>';
      <\/script>`,
    '/shadow-controls': `<h1>Controls only</h1>${ARTICLE}
      <div id="host"></div>
      <script>
        const r = document.getElementById('host').attachShadow({mode:'open'});
        r.innerHTML = '<button>OK</button><button>Cancel</button><input type="text">';
      <\/script>`,
    // 跨來源 http iframe 會被判 ready（走 frame-script bridge），
    // data: iframe 才會被判 blocked ——「N 個讀不到」那條要靠它才驗得到
    '/embeds': `<h1>Embeds page</h1>${ARTICLE}
      <iframe src="http://127.0.0.1:${port2}/plain" width="300" height="120"></iframe>
      <iframe src="data:text/html,<p>unreachable</p>" width="200" height="80"></iframe>
      <svg width="220" height="80"><text x="8" y="24">Chart label alpha</text>
        <text x="8" y="48">Chart label beta</text></svg>`,
    '/highlight': `<h1>Highlight page</h1>
      <p>The merge strategy and the snapshot rope are both important for word0001 and word0002.</p>
      <form><label>merge <input type="text" value="snapshot"></label>
        <button type="button">word0001</button></form>
      <pre><code>const merge = require('snapshot'); // word0002</code></pre>`,
  };
}

function serve(port, pages) {
  return http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><meta charset="utf-8"><title>ffb e2e</title>${pages[req.url] || pages['/plain']}`);
  }).listen(port, '127.0.0.1');
}

// ── 單字本資料層（一律經 VOCABULARY_STORE 訊息，與 production 同一條路）──
const send = (page, action, extra = {}) =>
  page.evaluate(([a, e]) => chrome.runtime.sendMessage({ type: 'VOCABULARY_STORE', action: a, ...e }), [action, extra]);
// seed 一律 snapshot:false：造狀態不該燒掉 24 小時一次的快照輪替額度
const seed = (page, items) => send(page, 'replaceAll', { items, snapshot: false });
const listWords = async page => (await send(page, 'list')).items.map(i => i.word);
const snapshots = async page => (await send(page, 'snapshots')).snapshots;

// ── UI 操作 ────────────────────────────────────────────────
// 浮球選單有展開動畫，Playwright 的 actionability 會卡在「element is not stable」直到逾時。
// 這裡等元素可見＋讓動畫跑完，再用 force 點——語意仍是點那顆真按鈕，只是不等它靜止。
async function clickStable(page, selector, settleMs = 450) {
  await page.waitForSelector(selector, { state: 'visible', timeout: 20000 });
  await page.waitForTimeout(settleMs);
  await page.click(selector, { force: true });
}
// 浮球先插在頁面靜態位置（左側），等 restoreFloatingBallPosition 的 storage 讀取回來才移到右緣
// 並寫入 style.top。storage 慢時（新 profile／重新打包後首跑）若在這段空窗展開選單，
// 球移走後游標不在球上 → mouseleave → 選單 220ms 後自己收起，接下來的點擊全部落空。
// 所以「就緒」的訊號是 style.top 已寫入，不是 .ffb-ball-main 出現。
async function waitBallReady(page) {
  await page.waitForFunction(() => {
    const f = document.getElementById('fanfanba-floating');
    return !!(f && f.style.top && f.querySelector('.ffb-ball-main'));
  }, null, { timeout: 20000 });
}
// 收起的選單是 opacity 0＋pointer-events none，Playwright 仍判 visible，
// 所以「選單開著」要看 ffb-menu-open 與轉場跑完（opacity 1），不能用 waitForSelector(visible)
async function waitMenuOpen(page, timeout = 10000) {
  await page.waitForFunction(() => {
    const f = document.getElementById('fanfanba-floating');
    const menu = f?.querySelector('.ffb-ball-menu');
    return !!(menu && f.classList.contains('ffb-menu-open') && getComputedStyle(menu).opacity === '1');
  }, null, { timeout });
}
async function expandBall(page) {
  await waitBallReady(page);
  await clickStable(page, '.ffb-ball-main', 250);
  await waitMenuOpen(page);
}
// 點浮球選單項目：點之前確認選單真的開著（被收起就重新展開），點之後確認 click 事件
// 真的送達該按鈕。force click 打在 pointer-events none 的元素上會穿透到底下的頁面、
// 不報錯，以前會變成「mode {}→{}」「（無面板）」這類難懂的假 FAIL。
async function clickBallItem(page, action) {
  const sel = `[data-action="${action}"]`;
  const isOpen = () => page.evaluate(() =>
    !!document.getElementById('fanfanba-floating')?.classList.contains('ffb-menu-open'));
  if (!await isOpen()) await expandBall(page);
  await waitMenuOpen(page);
  // 主世界的監聽器與 content script 收到的是同一個 DOM 事件，可當送達證據
  await page.evaluate(s => {
    window.__ffbDelivered = false;
    document.querySelector(s).addEventListener('click', () => { window.__ffbDelivered = true; }, { once: true, capture: true });
  }, sel);
  await page.click(sel, { force: true });
  if (!await page.evaluate(() => window.__ffbDelivered)) {
    throw new Error(`浮球選單「${action}」的點擊沒有送達（選單在點擊前被收起）`);
  }
}
async function openLibrary(page) {
  await clickBallItem(page, 'library');
  await page.waitForSelector('#gemini-result-card.g-show', { timeout: 10000 });
  await page.waitForTimeout(400);
}
// 一律走「浮球 → 收藏/紀錄 → 點「單字本」分頁」：收藏面板有到期單字時預設開「複習」分頁，
// 不點分頁就等不到清單；樂觀直點 vocabulary（不先開面板）也會空等到逾時
async function openVocabPanel(page) {
  await openLibrary(page);
  await clickStable(page, '[data-library-action="vocabulary"]', 250);
  await page.waitForSelector('.g-vocab-panel-list', { timeout: 30000 });
  await page.waitForTimeout(500);
}
// 複習分頁的卡片：未翻面就先點卡片翻面，再點指定評分；回傳被評分的單字 id。
// 只負責「點」，寫入結果由呼叫端自己讀 storage 驗。
async function reviewCardGrade(page, grade) {
  const card = page.locator('#gemini-result-card .g-review-card');
  await card.waitFor({ state: 'visible', timeout: 20000 });
  if (await card.getAttribute('aria-expanded') !== 'true') await card.click();
  const sel = `#gemini-result-card .g-review-grade[data-review-grade="${grade}"]`;
  await page.waitForSelector(sel, { state: 'visible', timeout: 10000 });
  const id = await page.locator(sel).getAttribute('data-vocab-review');
  await page.locator(sel).click();
  // 成功才換下一張：等這個 id 的評分鈕消失（換張或進完成畫面）
  await page.waitForFunction(x => !document.querySelector(`.g-review-grade[data-vocab-review="${x}"]`), id, { timeout: 15000 });
  return id;
}
// options 是分頁版面；#vocabularyBackupStatus 沒字時零尺寸會被判 hidden，
// 所以用按鈕當就緒訊號
async function openOptionsPanel(page, panel) {
  await page.evaluate(p => document.querySelector(`[data-panel="${p}"]`).click(), panel);
  await page.waitForTimeout(500);
}
async function openBackupTab(page) {
  await openOptionsPanel(page, 'backup');
  await page.waitForSelector('#btnImportVocabulary', { state: 'visible', timeout: 10000 });
}
// 匯入前先清空狀態列再等非空：連續兩案的成功訊息可能字字相同，
// 用「文字有沒有變」當完成訊號會永遠等不到
async function importVocabFile(page, filePath) {
  await page.evaluate(() => { document.getElementById('vocabularyBackupStatus').textContent = ''; });
  await page.setInputFiles('#vocabularyImportFile', filePath);
  await page.waitForFunction(
    () => document.getElementById('vocabularyBackupStatus').textContent.trim() !== '',
    null, { timeout: 20000 });
  return (await page.locator('#vocabularyBackupStatus').innerText()).trim();
}

const isoHoursAgo = h => new Date(Date.now() - h * 36e5).toISOString();

// ── 結果記錄 ────────────────────────────────────────────────
function createRecorder() {
  const rows = [];
  return {
    rows,
    pass: (id, ok, detail) => { rows.push({ id, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${id} — ${detail}`); },
    partial: (id, detail) => { rows.push({ id, ok: 'partial', detail }); console.log(`PART ${id} — ${detail}`); },
    fail: (id, detail) => { rows.push({ id, ok: false, detail }); console.log(`FAIL ${id} — ${detail}`); },
  };
}

async function launch(cfg) {
  const extDir = path.join(__dirname, '..', '..', 'dist', 'pkg');
  // FFB_E2E_EXECUTABLE（建議指向 Chrome for Testing）：用 --load-extension 自動安裝，
  // 免人工前置。品牌版 Chrome 137 起封鎖 --load-extension、133 起 unpacked 擴充只在
  // 開發人員模式開啟時啟用（自動化重啟會把擴充停用／移除），所以品牌版 Chrome
  // 只能走「手動載入未封裝」的舊路。
  const launchOpts = cfg.executable
    ? {
        executablePath: cfg.executable,
        headless: false,
        args: ['--no-first-run', `--load-extension=${extDir}`, `--disable-extensions-except=${extDir}`],
      }
    : {
        channel: cfg.channel,
        headless: false, // MV3 擴充在 headless 下不載入
        // Playwright 預設會關擴充，逐項丟掉才載得起 profile 內已安裝的未封裝擴充
        ignoreDefaultArgs: ['--disable-extensions', '--disable-component-extensions-with-background-pages'],
        args: ['--no-first-run'],
      };
  const ctx = await chromium.launchPersistentContext(cfg.profile, launchOpts);
  // 先確認擴充真的裝在這個 profile，否則後面每案都會以難懂的方式失敗。
  // 判準用「options 頁載得起來、讀得到 manifest」——**不要用 service worker 是否存在**：
  // MV3 背景閒置就會停，剛啟動時常常還沒醒，會誤判成沒安裝（開發時踩過）。
  const probe = await ctx.newPage();
  let version = null;
  try {
    await probe.goto(`chrome-extension://${cfg.extId}/options.html`, { waitUntil: 'domcontentloaded', timeout: 20000 });
    version = await probe.evaluate(() => chrome.runtime?.getManifest?.().version || null);
  } catch { /* 下面統一報錯 */ }
  await probe.close().catch(() => { });
  if (!version) {
    await ctx.close();
    throw new Error(
      `profile「${cfg.profile}」裡讀不到擴充 ${cfg.extId}。\n`
      + '  多半是：該 profile 沒裝過這顆擴充、或裝的是別的路徑／別的 ID。\n'
      + '  請照 e2e/README.md 用「載入未封裝項目」指向 dist/pkg 裝一次（--load-extension 在 Chrome 151 會被靜默忽略）。');
  }
  cfg.detectedVersion = version;
  cfg.buildId = await assertCurrentServiceWorker(ctx, cfg.extId, extDir);
  return ctx;
}

// 同 profile＋同版本號時 Chrome 可能一直跑快取的舊 background.js（memory
// feedback_extension_stale_sw_profile），版本號比不出來，所以比對打包時蓋的建置指紋：
// 一致就放行；不一致先 reload 擴充一次（options 頁 chrome.runtime.reload() 會換成磁碟現行版），
// 還是不一致就停，不讓後面的案例測到舊 background。
async function assertCurrentServiceWorker(ctx, extId, extDir) {
  let diskId = null;
  try {
    diskId = readBuildId(fs.readFileSync(path.join(extDir, 'background.js'), 'utf8'));
  } catch { /* 沒有 dist/pkg 由下面統一報錯 */ }

  let running, verdict;
  try {
    running = await readRunningBuildId(ctx, extId);
    verdict = checkBuildId(diskId, running.id);
    if (verdict === 'reload') {
      console.log(`⚠️  service worker 不是現行版（磁碟 ${diskId}、執行中 ${describeRunning(running)}），reload 擴充後再比一次`);
      // reload 前的 worker 物件記下來，reload 後不再採信它們（舊 SW 可能還沒被終止）
      const staleWorkers = new Set(ctx.serviceWorkers());
      await reloadExtension(ctx, extId);
      running = await readRunningBuildId(ctx, extId, staleWorkers);
      verdict = checkBuildId(diskId, running.id, { reloaded: true });
    }
  } catch (error) {
    // 任何一步丟錯都要先關瀏覽器，否則 Chrome 留著會鎖住 profile，下次 e2e 起不來
    await ctx.close().catch(() => { });
    throw error;
  }
  if (verdict === 'fail') {
    await ctx.close();
    if (!diskId) {
      throw new Error(`dist/pkg/background.js 沒有建置指紋（${extDir}）。請先跑 npm run package 再跑 e2e。`);
    }
    throw new Error(
      `reload 後 service worker 仍不是現行版（磁碟 ${diskId}、執行中 ${describeRunning(running)}）。\n`
      + '  多半是：這個 profile 載入的擴充不是 dist/pkg 這個路徑，或擴充在 chrome://extensions 被停用。\n'
      + '  請到 chrome://extensions 確認該擴充的「來源」是 dist/pkg，必要時移除後重新「載入未封裝項目」。');
  }
  console.log(`✅ service worker 是現行版（build ${diskId}）`);
  return diskId;
}

function describeRunning(running) {
  if (!running.found) return '找不到 service worker';
  return running.id || '無指紋（舊版）';
}

const SW_EVALUATE_TIMEOUT_MS = 3000;

// 叫醒本擴充的 service worker，讀它記憶體裡的建置指紋。回傳 { found, id }
// ignore：reload 前就存在的 worker 物件，不採信它們的回答
async function readRunningBuildId(ctx, extId, ignore = new Set()) {
  const prefix = `chrome-extension://${extId}/`;
  const page = await ctx.newPage();
  try {
    await page.goto(`${prefix}options.html`, { waitUntil: 'domcontentloaded', timeout: 20000 });
    // 送一則任意訊息把閒置的 SW 叫醒；它回什麼不重要
    await page.evaluate(() => chrome.runtime.sendMessage({ type: 'FFB_E2E_PING' }).catch(() => null)).catch(() => { });
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      for (const sw of ctx.serviceWorkers().filter(worker => worker.url().startsWith(prefix) && !ignore.has(worker))) {
        // 失效或卡住的 worker：evaluate 丟錯或逾時都當沒讀到，換下一個／下一輪，不讓 deadline 失效
        const id = await withTimeout(sw.evaluate(() => self.FFB_BUILD_ID ?? null), SW_EVALUATE_TIMEOUT_MS)
          .catch(() => undefined);
        if (id !== undefined) return { found: true, id };
      }
      await new Promise(r => setTimeout(r, 300));
    }
    return { found: false, id: null };
  } finally {
    await page.close().catch(() => { });
  }
}

function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`逾時 ${ms}ms`)), ms); });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// 從 options 頁呼叫 chrome.runtime.reload()：SW 換成磁碟上的現行版，擴充頁面會被關掉
async function reloadExtension(ctx, extId) {
  const page = await ctx.newPage();
  await page.goto(`chrome-extension://${extId}/options.html`, { waitUntil: 'domcontentloaded', timeout: 20000 });
  await page.evaluate(() => { setTimeout(() => chrome.runtime.reload(), 0); }).catch(() => { });
  await page.waitForEvent('close', { timeout: 10000 }).catch(() => { });
  await page.close().catch(() => { });
  await new Promise(r => setTimeout(r, 1500));
}

module.exports = {
  loadConfig, buildPages, serve, launch, createRecorder,
  send, seed, listWords, snapshots,
  clickStable, waitBallReady, expandBall, clickBallItem, openLibrary, openVocabPanel, reviewCardGrade, openOptionsPanel, openBackupTab, importVocabFile,
  isoHoursAgo, DEFAULT_EXT_ID,
  // 只給 tests/e2e-sw-check.test.js 用假 context 驗失敗路徑
  assertCurrentServiceWorker, withTimeout,
};
