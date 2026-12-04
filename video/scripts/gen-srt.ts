// 從 script.ts 與 content.ts 產生兩種語言的字幕檔（字幕與時間軸只維護一份）：
// deliverables/skymeds-60s.zh.srt（普通話）與 deliverables/skymeds-60s.en.srt（英文）。
// 用法：cd video && npx tsx scripts/gen-srt.ts
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { SCENE_IDS, type Lang } from "../src/content";
import { buildScenes, totalOf } from "../src/script";

const stamp = (seconds: number): string => {
  const ms = Math.round(seconds * 1000);
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  const rest = ms % 1000;
  const pad = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${pad(h)}:${pad(m)}:${pad(s)},${pad(rest, 3)}`;
};

for (const lang of ["zh", "en"] as Lang[]) {
  const scenes = buildScenes(lang);
  if (scenes.length !== SCENE_IDS.length) throw new Error(`${lang} 的場景數不對`);
  const srt = scenes.map((scene, i) => `${i + 1}\n${stamp(scene.from)} --> ${stamp(scene.to)}\n${scene.subtitle}\n`).join("\n");
  const out = fileURLToPath(new URL(`../../deliverables/skymeds-60s.${lang}.srt`, import.meta.url));
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, srt);
  console.log(`deliverables/skymeds-60s.${lang}.srt：${scenes.length} 段，到 ${stamp(totalOf(scenes))}`);
}
