import { defineConfig } from "vitest/config";
import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import vue from "@vitejs/plugin-vue";

// cloudflare() 必須零參數（外掛自己讀 cloudflare.config.ts）
export default defineConfig({
  // vitest 不載入 Cloudflare 外掛：它會為 AI 綁定啟動遠端代理，CI 沒有憑證就會失敗；引擎測試也用不到 Worker
  plugins: process.env.VITEST ? [vue(), tailwindcss()] : [vue(), tailwindcss(), cloudflare()],
  test: {
    // 引擎測試在 Node 跑純計算；元件測試才需要 DOM（Node 26 內建的 localStorage 與 jsdom 相衝，所以用 happy-dom）
    environment: "node",
  },
});
