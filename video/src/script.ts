// 一分鐘影片的腳本（第六版「晨光」，2026-12-04 站長：「畫面偏暗，其實這個是充滿光明的一個道路」「說故事的技巧其實不太充足」）。
// 三段：問題與為什麼要緊 → 信（如果十五分鐘就送到）→ 怎麼做到（一句話、AI 代理、空間數據共享平台、驗證）→ 望（省下的分鐘）→ 愛（三座島一年省下的時間）。
// 畫面：晨光的亮色、沒有黑邊、60 fps；總長 55 到 59 秒（大會上限 60 秒）。
// 文字（旁白、字幕、畫面上的每一句）在 content.ts；每一段的長度依實際的旁白音檔（timing.<語言>.json）排，再留時間給畫面演完。
import { COPY, SCENE_IDS, type Lang, type SceneId } from "./content";
import timingEn from "./timing.en.json";
import timingZh from "./timing.zh.json";

/** 晨光的顏色：奶油白與天空藍當底，字用深墨綠，重點用醫療綠、朝陽金與珊瑚紅 */
export const COLORS = {
  ink: "#15262B",
  ink2: "#3A4F55",
  muted: "#62757C",
  teal: "#0B8A82",
  tealDeep: "#06655F",
  gold: "#E8A23A",
  amber: "#C97712",
  coral: "#D9484D",
  green: "#1E9E6A",
  cream: "#FFF8EE",
  sky: "#D8ECFF",
  white: "#FFFFFF",
  line: "#E1E7EA",
};

export type Visual = "problem" | "risk" | "turn" | "agent" | "plans" | "route" | "scale" | "logo";

export interface Scene {
  id: SceneId;
  /** 開始秒數 */
  from: number;
  /** 結束秒數 */
  to: number;
  /** 眉標（左下角的章節） */
  eyebrow: string;
  /** 章節的大字：信、望、愛 */
  mark?: string;
  /** 旁白 */
  vo: string;
  /** 字幕（單行，放在畫面最下面；數字用阿拉伯數字） */
  subtitle: string;
  /** 畫面主標 */
  title: string;
  /** 視覺 */
  visual: Visual;
}

/** 60 fps：鏡頭推移與圖卡動作在 YouTube 上才順；所有時間常數以 30 fps 的「格」為單位撰寫，執行時換算 */
export const FPS = 60;

const VISUAL: Record<SceneId, Visual> = { "s01-problem": "problem", "s02-risk": "risk", "s03-turn": "turn", "s04-agent": "agent", "s05-plans": "plans", "s06-route": "route", "s07-iot": "scale", "s08-logo": "logo" };

/** 每一段旁白之後留給畫面演完的秒數 */
const GAP: Record<SceneId, number> = { "s01-problem": 0.6, "s02-risk": 0.6, "s03-turn": 0.5, "s04-agent": 0.6, "s05-plans": 0.6, "s06-route": 0.6, "s07-iot": 0.8, "s08-logo": 1.6 };
/** 畫面的動作需要的最短秒數（大字換完、工具清單亮完、據點選完、數字數完） */
const MIN: Record<SceneId, number> = { "s01-problem": 8.6, "s02-risk": 6.0, "s03-turn": 3.4, "s04-agent": 9.6, "s05-plans": 7.2, "s06-route": 6.5, "s07-iot": 8.5, "s08-logo": 5.0 };

type Durations = Record<SceneId, number>;
export const TIMING: Record<Lang, Durations> = { zh: timingZh as Durations, en: timingEn as Durations };

const round = (n: number): number => Math.round(n * 100) / 100;

/** 依一種語言的旁白長度排出八個場景 */
export function buildScenes(lang: Lang, durations: Durations = TIMING[lang]): Scene[] {
  let from = 0;
  return SCENE_IDS.map((id) => {
    const to = round(from + Math.max(MIN[id], durations[id] + GAP[id]));
    const scene: Scene = { id, from, to, ...COPY[lang].lines[id], visual: VISUAL[id] };
    from = to;
    return scene;
  });
}

/** 影片總長（秒） */
export const totalOf = (scenes: Scene[]): number => scenes[scenes.length - 1].to;

/** 預設語言（普通話）的場景 */
export const SCENES: Scene[] = buildScenes("zh");

/** 坪洲的候選據點（rankHubs 前六名，buildPlan 加 validatePlan 的結果，2026-12-03 用正式資料算）；名稱在 content.ts 的 hubNames */
export const HUBS = [
  { minutes: 15.5, km: 9.4, ok: true },
  { minutes: 15.5, km: 9.5, ok: true, chosen: true },
  { minutes: null, km: 10.6, ok: false },
  { minutes: 18.8, km: 11.8, ok: true },
  { minutes: 19.0, km: 11.9, ok: true },
  { minutes: 19.1, km: 12.0, ok: true },
] as const;
