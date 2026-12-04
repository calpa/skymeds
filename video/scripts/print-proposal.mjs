// 把 deliverables/proposal.html 印成 proposal.pdf（A4，頁尾有頁碼）。封面也是白底的文件頁，跟內文用同一組頁緣，
// 一次印完，頁碼從封面算起（2026-12-04 改成單一模擬印刷；之前的滿版封面才需要零頁緣分段再合併）。
// 每一節都要剛好塞進一頁：哪一節比可印的高度還高，就會把後面的節推到多出來的一頁，所以印之前先量，超過就不印。
// 用法：cd video && npm run proposal
import { fileURLToPath } from "node:url";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { chromium } from "playwright-core";

const html = fileURLToPath(new URL("../../deliverables/proposal.html", import.meta.url));
const pdf = fileURLToPath(new URL("../../deliverables/proposal.pdf", import.meta.url));
mkdirSync(dirname(pdf), { recursive: true });

const MARGIN = { top: "16mm", bottom: "18mm", left: "15mm", right: "15mm" };
const footer = `<div style="width:100%;padding:0 15mm;display:flex;justify-content:space-between;font-family:'PingFang TC',sans-serif;font-size:8px;color:#736E69;">
  <span>SkyMeds・藥到家・跨越山海｜空間數據共享平台大獎 2026・組別四</span>
  <span><span class="pageNumber"></span> / <span class="totalPages"></span></span>
</div>`;

const browser = await chromium.launch({ headless: true });
let sections;
try {
  // 量的時候視窗要跟可印的寬度一樣（A4 扣掉左右頁緣是 180mm，約 680px），用預設的 1280px 量，文字排得比紙上少、會量得比實際矮
  const page = await browser.newPage({ viewport: { width: 680, height: 900 } });
  await page.goto(`file://${html}`, { waitUntil: "load" });
  await page.emulateMedia({ media: "print" });
  sections = await page.evaluate(() => {
    // 可印的高度是 A4 扣掉上下的頁緣（16mm 與 18mm，跟下面的 MARGIN 一樣）；多留 1mm 給小數
    const limit = (297 - 16 - 18 + 1) * 96 / 25.4;
    return [...document.querySelectorAll(".cover, .page")].map((el) => ({
      title: (el.querySelector("h1, h2")?.textContent ?? "").replace(/\s+/g, " ").trim(),
      tooTall: el.getBoundingClientRect().height > limit,
    }));
  });
  const tall = sections.filter((s) => s.tooTall).map((s) => s.title);
  if (tall.length) {
    console.error(`這幾頁的內容超過一頁，沒有印：${tall.join("、")}`);
    process.exit(1);
  }
  await page.pdf({ path: pdf, preferCSSPageSize: true, printBackground: true, displayHeaderFooter: true, headerTemplate: "<span></span>", footerTemplate: footer, margin: MARGIN });
} finally {
  await browser.close();
}
console.log(`deliverables/proposal.pdf 已由 ${html.split("/").pop()} 重新產生，共 ${sections.length} 頁`);
