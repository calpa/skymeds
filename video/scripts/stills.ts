// 審片用：一次 bundle，照指定的秒數出定格（2026-12-04 站長：「一支影片每 3 到 5 秒截一張圖，全部看過」）。
// 第 0 格一定要看：地雷 13，第一個鏡頭不淡入，第 0 幀就要有畫面。
// 用法（在 video/）：npx tsx scripts/stills.ts --at 0,7.5,13.7 [--lang zh] [--out output/stills]
// 沒給 --at 就每一段挑開始、中間、結束前三個時間點。出圖之後一張一張看（read 讀得到圖）。
import { execSync } from "node:child_process";
import { bundle } from "@remotion/bundler";
import { renderStill, selectComposition } from "@remotion/renderer";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildScenes } from "../src/script";
import type { Lang } from "../src/content";

const args = process.argv.slice(2);
const opt = (name: string, fallback: string): string => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : fallback;
};
const lang = opt("--lang", "zh") as Lang;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.resolve(opt("--out", "output/stills"));
mkdirSync(out, { recursive: true });

// 守衛（跟 scripts/render-guard.sh 同樣的兩個檢查）：抽定格一樣會開 headless Chrome，
// 已經有渲染在跑、或可用記憶體不到 1 GB，就不要開（這台 8 GB 的機器為此 panic 過）
const alive = (pattern: string): boolean => {
  try {
    execSync(`pgrep -f ${JSON.stringify(pattern)}`, { stdio: "pipe" });
    return true;
  } catch {
    return false;
  }
};
if (alive("remotion render") || alive("\\.remotion/.*chrome-headless-shell")) {
  console.error("已經有渲染在跑，不可以再抽定格。先確認：ps -A | grep -E 'remotion render|chrome-headless-shell'");
  process.exit(2);
}
const vm = execSync("vm_stat").toString();
const pages = (label: string): number => Number((vm.match(new RegExp(`Pages ${label}:\\s+(\\d+)`)) ?? [0, "0"])[1]);
const freeMb = Math.round(((pages("free") + pages("inactive") + pages("speculative")) * 16384) / 1048576);
const compMb = Math.round((pages("occupied by compressor") * 16384) / 1048576);
if (freeMb < 1024 || compMb > 3072) {
  console.error(`記憶體太緊，不抽定格：可用 ${freeMb} MB、壓縮器 ${compMb} MB。關掉別的程式或等一下再試。`);
  process.exit(3);
}

const serveUrl = await bundle({ entryPoint: path.join(root, "src", "index.ts"), publicDir: path.join(root, "public") });
const inputProps = { lang };
const composition = await selectComposition({ serveUrl, id: "SkyMeds", inputProps, chromiumOptions: { gl: "swangle" } });

const given = opt("--at", "")
  .split(",")
  .filter(Boolean)
  .map(Number);
const scenes = buildScenes(lang);
const times = given.length ? given : scenes.flatMap((scene) => [scene.from, scene.from + (scene.to - scene.from) * 0.55, scene.to - 0.35]);

for (const [i, seconds] of times.entries()) {
  const frame = Math.max(0, Math.min(composition.durationInFrames - 1, Math.round(seconds * composition.fps)));
  const file = path.join(out, `t${seconds.toFixed(2).padStart(6, "0")}.png`);
  await renderStill({ composition, serveUrl, output: file, frame, inputProps, imageFormat: "png", chromiumOptions: { gl: "swangle" } });
  console.log(`[${i + 1}/${times.length}] ${seconds.toFixed(2)} 秒（第 ${frame} 格）→ ${path.relative(root, file)}`);
}
