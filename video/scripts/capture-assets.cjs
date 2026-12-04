// 從正式站重新擷取影片素材。一定要用乾淨畫面：代理執行中的掃描覆層由影片層自己做，
// 不把產品內的紫色掃描特效拍進素材，否則會出現雙重特效。
// 第三版（2026-12-03）主角改住在坪洲：島上沒有醫院，藥在港島的瑪麗醫院。政府的 18 分鐘試驗在長洲醫院，渡輪從中環出發。
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright-core");

const ROOT = path.join(__dirname, "..");
const OUT = path.join(ROOT, "public");
const URL = process.env.SKYMEDS_URL || "https://skymeds.calpa.me";
// 坪洲取陸地代表點（scripts/data/build.ts 的 LANDMARKS）；長洲醫院與瑪麗醫院取醫管局資料集；中環碼頭用 Nominatim 查（2026-12-03）
const PENG_CHAU = [114.0443, 22.2859];
const ST_JOHN = [114.03151, 22.208059];
const QUEEN_MARY = [114.13117, 22.2704];
const CENTRAL_PIER = [114.1598936, 22.2860664];

async function waitForMap(page) {
  await page.waitForFunction(() => Boolean(window.__map), null, { timeout: 60000 });
  // 正式站的地圖與人口資料都沒有立即完成；固定等一段時間，再等地圖磚大致載入
  await page.waitForTimeout(3500);
  for (let i = 0; i < 12; i++) {
    const tiles = await page.evaluate(() => window.__map?.areTilesLoaded?.() ?? false);
    if (tiles) break;
    await page.waitForTimeout(500);
  }
}

async function openSite(browser, search = "/") {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 2 });
  page.on("pageerror", (error) => console.warn("pageerror:", String(error).slice(0, 240)));
  await page.addInitScript(() => localStorage.setItem("skymeds-consent-v1", "capture"));
  await page.goto(URL + search, { waitUntil: "domcontentloaded", timeout: 60000 });
  await waitForMap(page);
  return page;
}

async function save(page, name) {
  const file = path.join(OUT, name);
  await page.screenshot({ path: file, fullPage: false });
  console.log(name);
}

async function projected(page) {
  return page.evaluate(
    ({ pengChau, stJohn, queenMary, centralPier }) => ({
      pengChau: window.__map.project(pengChau),
      stJohn: window.__map.project(stJohn),
      queenMary: window.__map.project(queenMary),
      centralPier: window.__map.project(centralPier),
      center: window.__map.getCenter(),
      zoom: window.__map.getZoom(),
    }),
    { pengChau: PENG_CHAU, stJohn: ST_JOHN, queenMary: QUEEN_MARY, centralPier: CENTRAL_PIER },
  );
}

async function captureExplore(browser, meta) {
  // 2026-12-04 重新設計：一打開沒有地圖，探索要從網址進
  const page = await openSite(browser, "/?view=discover");
  await page.waitForTimeout(1200);
  // 開場三張地圖素材用電影構圖：右側資料面板在產品裡重要，但在影片裡太小、太吵。
  // 它本來就是絕對定位的覆層，隱藏不會改變地圖座標；關鍵數字由影片層放大標出。
  await page.addStyleTag({ content: "aside,body>div>header{display:none!important}" });

  // 開場：坪洲近景。點密度圖層會看到一點一點的長者，故事一開始就落在主角住的小島。
  await page.evaluate((center) => window.__map.jumpTo({ center, zoom: 13.2 }), PENG_CHAU);
  await page.waitForTimeout(3600);
  meta.density = await projected(page);
  await save(page, "shot-01-density.png");

  // 走廊：坪洲（左上）、港島北岸的瑪麗醫院與中環碼頭（右）、長洲醫院（左下）同時入鏡。
  // 渡輪段、雷達段與航線段共用這張乾淨地圖；鏡頭收到 12 級，坪洲到港島的航線在畫面上才夠長。
  await page.evaluate(() => window.__map.jumpTo({ center: [114.07, 22.242], zoom: 12 }));
  await page.waitForTimeout(3600);
  meta.corridor = await projected(page);
  await save(page, "shot-03-corridor.png");
  await page.close();
}

async function captureAgent(browser, meta) {
  // 2026-12-04 重新設計之後，一打開是「你在哪裡」，從網址直接進到坪洲的方案（?place=坪洲）
  const page = await openSite(browser, "/?place=" + encodeURIComponent("坪洲"));

  // 等代理完成：答案卡出現「每件省下」那一句，細節裡也有輸出驗證的摘要。
  await page.waitForSelector("[data-testid=saved]", { timeout: 240000 });
  await page.waitForSelector('summary:has-text("輸出驗證")', { timeout: 240000 });
  await page.waitForTimeout(3200);
  meta.result = await projected(page);
  await save(page, "shot-05-result.png");

  // 捲到方案與驗證，打開輸出驗證清單：給「每個數字都經過驗證」那一拍使用。
  const summary = page.locator("summary", { hasText: "輸出驗證" }).first();
  await summary.scrollIntoViewIfNeeded();
  await summary.click();
  await page.waitForTimeout(900);
  await save(page, "shot-06-validation.png");
  await page.close();
}

/** 讓代理自己比較據點的那一輪（網址帶著 ?q= 的一句需求）：給「代理逐步呼叫工具」那一拍使用，
 *  畫面上的據點是長洲醫院，跟著劇情到了「方案」才選瑪麗醫院。 */
async function captureGeneric(browser, meta) {
  const page = await openSite(browser, "/?q=" + encodeURIComponent("改善坪洲長者的藥物配送服務，請分析適合的配送據點與配送方案。"));
  await page.waitForSelector("text=代理的規劃紀錄", { timeout: 240000 });
  await page.waitForSelector('summary:has-text("輸出驗證")', { timeout: 240000 });
  await page.waitForTimeout(3200);
  meta.generic = await projected(page);
  await save(page, "shot-05b-generic.png");
  await page.close();
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const meta = { capturedAt: new Date().toISOString(), url: URL };
  try {
    await captureExplore(browser, meta);
    if (!process.argv.includes("--explore-only")) {
      await captureAgent(browser, meta);
      await captureGeneric(browser, meta);
    }
  } finally {
    await browser.close();
  }
  fs.writeFileSync(path.join(OUT, "capture-meta.json"), JSON.stringify(meta, null, 2));
  console.log("capture-meta.json");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
