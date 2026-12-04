# 部署與上線驗收手冊

這份手冊對應 Live Access：<https://skymeds.calpa.me>（舊網址 <https://skymeds-hk.calpa.me> 保留到新的計畫書送出為止）（備援：<https://skymeds-hk.calpa.workers.dev>）。部署只在 PR 合併到 `main` 之後做；不要直推 `main`，也不要在審查中的分支偷偷部署正式流量。

## 前置條件

- Node.js 22.18 或以上；本專案 `.nvmrc` 有指定版本。
- 已登入 Cloudflare 的 `cf` CLI：`npx cf auth whoami` 能看到帳號。 unattended/CI 用 `CLOUDFLARE_API_TOKEN`。
- `cloudflare.config.ts` 內已有：
  - `worker.domains: ["skymeds.calpa.me", "skymeds-hk.calpa.me"]`（新的排前面，舊的先留著）
  - Workers AI binding：`AI`
  - Rate Limiting binding：`AGENT_RATE_LIMIT`（每 60 秒 4 次）
- 最新的 `main` 已經包含要上線的 PR；本地工作樹乾淨。

## 每次部署的固定流程

```bash
git checkout main
git pull --ff-only origin main
npm run check > /tmp/skymeds-check.log 2>&1 || true
npm test > /tmp/skymeds-test.log 2>&1 || true
npm run build > /tmp/skymeds-build.log 2>&1 || true
cat /tmp/skymeds-check.log /tmp/skymeds-test.log /tmp/skymeds-build.log
npx cf deploy
```

確認三件事才繼續：

1. `vue-tsc` 沒有錯誤。
2. vitest 全部通過。
3. `cf deploy` 最後列出 `https://skymeds-hk.calpa.workers.dev` 與 `skymeds.calpa.me (custom domain)`。

## 上線後驗收

### API

```bash
curl -sS https://skymeds.calpa.me/api/health
curl -sS https://skymeds-hk.calpa.workers.dev/api/health
```

兩個網址都應回 `ok: true`，`communities` 應是 `211`（2021 年人口普查小合併組的公開資料筆數）。

### 瀏覽器端對端

站長用 iPhone Safari，所以 WebKit 是必要驗收；Chromium 也要看。不要只用 Vite dev server：開發伺服器的 MapLibre worker 在 WebKit 可能載不起來，必須看正式建置或正式網址。

檢查項目：

- 手機寬 402 px（必要時再補 320/375/390 px）：頁首沒有橫向溢出，「資料與限制」按鈕點得到。
- 地圖 canvas 出現，沒有「地圖載入失敗」。
- 切到「規則版」按「開始規劃」：結果卡、據點比較、每一條航線與輸出驗證都出現。
- 畫面仍寫明「航線與時間是規劃用的估計，並非任何單位批准的飛行航線」。
- 若要試 AI 代理，注意 `/api/agent` 與 `/api/agent/stream` 每分鐘 4 次；回 429 是保護機制，不是網站壞掉。

## 回退方式

先列出版本：

```bash
npx cf workers versions list --worker skymeds-hk --per-page 10
```

選一個已知良好的 `version_id`，先 dry-run，再把 100% 流量切回該版本：

```bash
npx cf workers deployments create --worker skymeds-hk \
  --versions '[{"version_id":"<已知良好的 version_id>","percentage":100}]' \
  --dry-run

npx cf workers deployments create --worker skymeds-hk \
  --versions '[{"version_id":"<已知良好的 version_id>","percentage":100}]'
```

回退後重跑上面的 `/api/health` 與瀏覽器驗收。

## 常見問題

| 問題 | 處理 |
| --- | --- |
| `cf auth whoami` 沒有登入 | 用 `npx cf auth login`；遠端或無瀏覽器環境加 `--no-browser`。CI 改用 `CLOUDFLARE_API_TOKEN` |
| 自訂網域 522/523 或沒有指向 Worker | 先確認 `npx cf deploy` 有列出 `skymeds.calpa.me (custom domain)`；DNS/zone 問題不要猜著改，回報給有 Cloudflare 權限的人 |
| WebKit 地圖空白但 Chromium 正常 | 這是已知的 Vite dev server 地雷。用 `npm run build` 後的 assets 或正式網址驗收 |
| API 回 429 | 速率限制生效；等 `Retry-After` 的 60 秒再試 |
| AI 很慢或失敗 | 代理正常一次約 15 到 35 秒；畫面應退回規則版。正式排障用 `npx wrangler tail skymeds-hk`（`cf` 目前不支援 live tail） |

## 2026-12-01 部署紀錄

- git commit：`a7a71b56baeb734e194269b601b3d8754df88c9e`（PR #1 合併後的 `main`）
- Node.js：`v26.13.1`
- Worker version：`6e88931a-5eef-4c4a-b4a6-5e7602941d88`（version 9）
- 部署時間：2026-12-01 14:05 UTC 左右
- 綁定：`AI`、`AGENT_RATE_LIMIT`（4 requests / 60 s）
- `npm run check`：通過；`npm test`：34/34 通過；`npm run build`：成功
- `https://skymeds.calpa.me/api/health`：`ok: true`、`communities: 211`
- `https://skymeds-hk.calpa.workers.dev/api/health`：`ok: true`、`communities: 211`
- Playwright WebKit 27.2（402 × 874）：地圖 canvas 正常、無 console error、規則版結果卡/據點比較/航線/輸出驗證/免責聲明都出現
- Playwright Chromium（Google Chrome，402 × 874）：同上
