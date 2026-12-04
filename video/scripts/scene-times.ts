// 審片圖的時間點：每一段挑「元素都到齊」的時刻（結束前 0.9 秒），交給 scripts/review-sheets.py。
// 依實際的旁白時間軸算（buildScenes），換了旁白或畫面的最短秒數就跟著換，不再寫死秒數。
import { COPY } from "../src/content";
import { buildScenes } from "../src/script";

const scenes = buildScenes("zh");
process.stdout.write(
  JSON.stringify(
    scenes.map((scene, i) => {
      const length = scene.to - scene.from;
      const at = +(scene.to - (length > 4 ? 0.9 : 0.4)).toFixed(2);
      return { at, name: `${String(i + 1).padStart(2, "0")} ${COPY.zh.lines[scene.id].eyebrow || "結局"}` };
    }),
  ),
);
