// 影片上的數字（2026-12-04 站長要影片「每 3 到 5 秒截一張圖全部看過」，畫面上的每個數字都要有來源）：
// 三座島的長者人數、一年省下的小時、候選據點、6 個步驟與 8 個資料集，都跟 repo 的資料與引擎對。
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { FeatureCollection, Geometry } from "geojson";
import { describe, expect, it } from "vitest";
import { buildWorld, islandPlaces } from "../shared/engine";
import { COPY } from "../video/src/content";
import { HUBS, buildScenes, totalOf } from "../video/src/script";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const json = <T>(name: string): T => JSON.parse(readFileSync(join(ROOT, "public", "data", name), "utf8"));

const world = buildWorld(json("stpug.geojson"), json("hospitals.geojson"), json("land.geojson"), json("meta.json"), json("places.geojson"), json("service-points.geojson"));

describe("影片上的數字", () => {
  const zh = COPY.zh;
  const chosenIndex = HUBS.findIndex((hub) => "chosen" in hub && hub.chosen);
  const chosen = HUBS[chosenIndex];

  it("三座島的長者人數跟人口普查（小合併組加總）一樣，合計 6,306", () => {
    const places = islandPlaces(world);
    for (const island of zh.scale.islands) {
      const found = places.find((place) => place.names.includes(island.name));
      expect(found?.elderly, island.name).toBe(island.elderly);
    }
    expect(zh.scale.islands.reduce((sum, island) => sum + island.elderly, 0)).toBe(zh.scale.total);
    expect(zh.scale.total).toBe(6306);
  });

  it("一年省下的小時：每人每月取一次、每次省 39.5 分鐘（55 減 15.5），6,306 × 12 × 39.5 ÷ 60 ≈ 49,817，字幕寫近 50,000", () => {
    expect(chosen?.minutes).toBe(15.5);
    const saved = 55 - chosen.minutes!;
    expect(saved).toBe(39.5);
    const hours = (zh.scale.total * 12 * saved) / 60;
    expect(Math.floor(hours)).toBe(zh.scale.hours);
    expect(Math.round(hours / 1000) * 1000).toBe(50000);
    expect(zh.lines["s07-iot"].subtitle).toContain("6,306 位長者");
    expect(zh.lines["s07-iot"].subtitle).toContain("近 50,000 小時");
    expect(zh.lines["s07-iot"].subtitle).toContain("示範情境");
    expect(zh.lines["s07-iot"].vo).toContain("六千三百零六");
    expect(zh.scale.eqTripValue).toBe("39.5 分鐘");
  });

  it("候選據點：6 個、5 個找到航線、選瑪麗醫院（15.5 分鐘、9.5 公里）", () => {
    expect(HUBS).toHaveLength(6);
    expect(HUBS.filter((hub) => hub.ok)).toHaveLength(5);
    expect(zh.hubNames).toHaveLength(HUBS.length);
    expect(zh.hubNames[chosenIndex]).toBe("瑪麗醫院");
    expect(chosen.km).toBe(9.5);
    expect(zh.lines["s05-plans"].subtitle).toBe("CSDI 8 個資料集｜6 個候選據點・5 個可行・選瑪麗醫院");
    expect(zh.lines["s06-route"].subtitle).toContain("9.5 公里・15.5 分鐘");
    expect(zh.lines["s06-route"].subtitle).toContain("快 39.5 分鐘・11 項驗證通過");
    expect(zh.route.verified).toBe("11 項輸出驗證・全部通過");
  });

  it("畫面上的 8 個資料集與筆數，跟 public/data 的檔案一樣", () => {
    const count = (name: string): number => json<FeatureCollection>(name).features.length;
    const points = json<FeatureCollection<Geometry, { category: string }>>("service-points.geojson").features;
    const byCategory = (category: string): number => points.filter((feature) => feature.properties.category === category).length;
    const shown = zh.csdiLayers.map((layer) => Number(layer.match(/\d+/)![0]));
    expect(shown).toEqual([count("stpug.geojson"), count("hospitals.geojson"), byCategory("elderly-centre"), byCategory("care-home"), byCategory("primary-clinic"), byCategory("specialist-clinic"), byCategory("ferry-pier"), count("districts.geojson")]);
    expect(shown).toEqual([211, 44, 216, 831, 88, 49, 72, 18]);
  });

  it("代理的 6 個步驟、8 個資料集，字幕跟著一樣；信、望、愛各有一段；普通話版不超過 59.5 秒", () => {
    expect(zh.pipeline).toHaveLength(6);
    expect(zh.csdiLayers).toHaveLength(8);
    expect(zh.lines["s04-agent"].subtitle).toContain("6 個步驟");
    expect([zh.lines["s03-turn"].mark, zh.lines["s06-route"].mark, zh.lines["s07-iot"].mark]).toEqual(["信", "望", "愛"]);
    const scenes = buildScenes("zh");
    expect(scenes.map((scene) => scene.mark)).toEqual([undefined, undefined, "信", undefined, undefined, "望", "愛", undefined]);
    expect(totalOf(scenes)).toBeLessThanOrEqual(59.5);
    expect(totalOf(scenes)).toBeGreaterThan(50);
  });
});
