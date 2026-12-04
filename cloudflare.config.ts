import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./worker/index.ts" with { type: "cf-worker" };

// Worker 名稱 skymeds-hk（沿用）。示範網址 skymeds.calpa.me（站長 2026-12-04：名稱是 SkyMeds，不要 HK）；舊的 skymeds-hk.calpa.me 保留到新的計畫書送出為止（自訂網域，網域 calpa.me 在同一個帳號），workers.dev 的網址也保留。
// 這個專案沒有任何祕密：AI 走 Workers AI 綁定，資料是公開的政府開放資料。
export default defineConfig({
  accountId: "75c5e8e4977bce38b2f03154210bd1aa",
  worker: {
    name: "skymeds-hk",
    entrypoint,
    compatibilityDate: "2026-11-21",
    workersDev: true,
    // 自訂網域：部署時自動在 calpa.me 建立連到這個 Worker 的紀錄（新的排前面；舊的 skymeds-hk 先留著，舊計畫書與舊影片上印的是它）
    domains: ["skymeds.calpa.me", "skymeds-hk.calpa.me"],
    assets: { notFoundHandling: "single-page-application" },
    env: {
      // 本機開發沒有 Workers AI 的模擬器，綁定一律連到正式的 AI 服務。vitest 不載入這支外掛，所以 CI 不需要憑證。
      AI: bindings.ai({ dev: { remote: true } }),
      AGENT_RATE_LIMIT: bindings.rateLimit({ namespace: "2026120101", simple: { limit: 4, period: 60 } }),
    },
    observability: { enabled: true },
  },
});
