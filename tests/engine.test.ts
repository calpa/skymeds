// 引擎測試：用真實的公開資料（public/data）驗證計算，所有斷言都對得上官方公布的數字。
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { FeatureCollection, MultiPolygon, Polygon } from "geojson";
import {
  baselineMinutes,
  buildPlan,
  FERRY_BASELINE,
  buildWorld,
  distanceKm,
  landmassSummary,
  parseIntent,
  planFromIntent,
  rankHubs,
  Router,
  runTool,
  shareClass,
  summarize,
  targetFromCode,
  validatePlan,
} from "../shared/engine";
import type { GeoWorld } from "../shared/engine";
import type { Community, DataMeta, Facility } from "../shared/types";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const json = <T>(name: string): T => JSON.parse(readFileSync(join(ROOT, "public", "data", name), "utf8"));

const world: GeoWorld = buildWorld(
  json<FeatureCollection<Polygon | MultiPolygon, Partial<Community>>>("stpug.geojson"),
  json<FeatureCollection<{ type: "Point"; coordinates: [number, number] }, Partial<Facility>>>("hospitals.geojson"),
  json<FeatureCollection<Polygon, Record<string, unknown>>>("land.geojson"),
  json<DataMeta>("meta.json"),
  json<never>("places.geojson"),
  json<never>("service-points.geojson"),
);
const router = new Router(world);

describe("世界資料", () => {
  it("人口總數與 65 歲及以上人口對得上 2021 年人口普查的公布數字", () => {
    const s = summarize(world);
    expect(s.communities).toBe(211);
    expect(s.tPop).toBe(7_411_945);
    expect(s.elderly).toBe(1_451_444);
    expect(s.elderlyShare).toBeCloseTo(0.1958, 3);
  });

  it("醫院管理局的每一間機構都落在陸地上", () => {
    const sea = world.facilities.filter((f) => f.landmassName === "海上");
    expect(sea).toEqual([]);
    expect(world.facilities).toHaveLength(44);
  });

  it("長洲醫院在長洲上，瑪麗醫院在香港島上", () => {
    const cheungChau = world.facilities.find((f) => f.nameTc === "長洲醫院");
    const mary = world.facilities.find((f) => f.nameTc === "瑪麗醫院");
    expect(cheungChau?.landmassName).toBe("長洲");
    expect(mary?.landmassName).toBe("香港島");
  });

  it("五類政府服務點會與小合併組做空間疊置，長洲的服務脈絡完整可數", () => {
    expect(world.servicePoints).toHaveLength(1256);
    const cheungChau = world.communities.find((c) => c.code === "920")!;
    expect(cheungChau.displayName).toBe("長洲");
    expect(cheungChau.servicePoints).toEqual({ elderlyCentres: 1, careHomes: 4, primaryClinics: 1, specialistClinics: 1, ferryPiers: 1, total: 8 });
    const counted = world.communities.reduce((sum, c) => sum + c.servicePoints.total, 0);
    expect(counted).toBe(world.servicePoints.filter((p) => p.communityCode).length);
  });

  it("南丫島的社區取藥一定要過海", () => {
    const lamma = world.communities.filter((c) => c.landmassName === "南丫島");
    expect(lamma.length).toBeGreaterThan(0);
    expect(lamma.every((c) => !c.nearestHospital.sameLandmass)).toBe(true);
  });

  it("島上沒有醫院的陸地會被列出來", () => {
    const islands = landmassSummary(world).filter((l) => !l.hasHospital && !l.roadConnected);
    expect(islands.map((l) => l.name)).toEqual(expect.arrayContaining(["南丫島", "坪洲"]));
    expect(islands.map((l) => l.name)).not.toContain("青衣");
  });

  it("三個離島的長者人數對得上計畫書與影片印的數字（坪洲 1,102、南丫島 754、長洲 4,450，合計 6,306）", () => {
    // 這幾個數字印在計畫書（deliverables/proposal.html）與影片的字幕上；資料換了就要同步改，所以在這裡守住
    const elderlyOf = (name: string): number => world.communities.filter((c) => c.landmassName === name).reduce((sum, c) => sum + c.elderly, 0);
    expect(elderlyOf("坪洲")).toBe(1102);
    expect(elderlyOf("南丫島")).toBe(754);
    expect(elderlyOf("長洲")).toBe(4450);
    expect(elderlyOf("坪洲") + elderlyOf("南丫島") + elderlyOf("長洲")).toBe(6306);
  });
});

describe("航線規劃", () => {
  it("數碼港到長洲醫院：全程在海面直飛，時間對得上政府公布的 18 分鐘", () => {
    const hospital = world.facilities.find((f) => f.nameTc === "長洲醫院")!;
    // 政府公布案例的起點是數碼港；這裡用數碼港海邊的座標
    const cyberport: [number, number] = [114.129, 22.252];
    const route = router.plan(cyberport, [hospital.lng, hospital.lat]);
    expect(route.method).toBe("direct");
    expect(route.landHits).toBe(0);
    expect(route.distanceKm).toBeGreaterThan(11);
    expect(route.distanceKm).toBeLessThan(11.5);
    expect(route.minutes).toBeGreaterThanOrEqual(17.5);
    expect(route.minutes).toBeLessThanOrEqual(18.5);
  });

  it("直線會穿過香港島的兩點，會繞出去而且不經過陸地", () => {
    const stanley: [number, number] = [114.213, 22.22];
    const repulseBay: [number, number] = [114.1915, 22.2345];
    const straight = distanceKm(stanley, repulseBay);
    const route = router.plan(stanley, repulseBay);
    expect(route.method).toBe("astar");
    expect(route.landHits).toBe(0);
    expect(route.samples).toBeGreaterThan(50);
    expect(route.distanceKm).toBeGreaterThan(straight * 1.4);
    expect(route.expanded).toBeGreaterThan(100);
  });

  it("落在示意禁飛區內的起降點，找不到航線", () => {
    // 赤鱲角機場跑道中間（示意禁飛區內）
    const route = router.plan([113.934, 22.312], [114.129, 22.252]);
    expect(route.method).toBe("blocked");
    expect(Number.isNaN(route.minutes)).toBe(true);
  });
});

describe("需求與可達性", () => {
  it("同一塊陸地用道路估計，隔海用渡輪估計", () => {
    const mary = world.facilities.find((f) => f.nameTc === "瑪麗醫院")!;
    const onIsland = world.communities.find((c) => c.landmassName === "香港島" && c.code !== mary.code)!;
    const cheungChau = world.communities.find((c) => c.landmassName === "長洲")!;
    expect(baselineMinutes(mary, onIsland).note.startsWith("道路")).toBe(true);
    expect(baselineMinutes(mary, cheungChau).minutes).toBe(80);
  });

  it("渡輪航程有運輸署第一手來源與查證日期，轉乘仍標為估計", () => {
    expect(Object.keys(FERRY_BASELINE).sort()).toEqual(["南丫島", "坪洲", "長洲"].sort());
    expect(FERRY_BASELINE.長洲.sailingMinutes).toBe(55);
    expect(FERRY_BASELINE.南丫島.sailingMinutes).toBe(30);
    expect(FERRY_BASELINE.坪洲.sailingMinutes).toBe(30);
    for (const ferry of Object.values(FERRY_BASELINE)) {
      expect(ferry.verified).toBe(true);
      expect(ferry.sourceUrl).toContain("td.gov.hk");
      expect(ferry.checkedAt).toBe("2026-12-01");
      expect(ferry.source).toContain("接駁仍是估計");
    }
  });

  it("長者比例分成五級", () => {
    expect([0.1, 0.16, 0.21, 0.26, 0.31].map(shareClass)).toEqual([0, 1, 2, 3, 4]);
  });
});

describe("配送方案與輸出驗證", () => {
  const result = planFromIntent(world, "改善長洲及南丫島長者的藥物配送服務，請分析適合的配送據點與配送方案。", router)!;

  it("規則版的一條龍會走完六個工具並通過驗證", () => {
    expect(result.steps.map((s) => s.tool)).toEqual([
      "parseIntent",
      "getPopulationDistribution",
      "getServicePoints",
      "getMedicalFacilities",
      "findDeliveryRoutes",
      "evaluateDeliveryPlan",
      "validateDeliveryPlan",
    ]);
    const landmasses = new Set(result.plan.legs.map((l) => l.target.landmassName));
    expect(landmasses).toEqual(new Set(["長洲", "南丫島"]));
    expect(result.validation.ok).toBe(true);
    expect(result.plan.hub.kind).toBe("hospital");
    expect(["長洲", "南丫島"]).not.toContain(result.plan.hub.landmassName);
  });

  it("據點的座標被改過就會被驗證抓到", () => {
    const tampered = { ...result.plan, hub: { ...result.plan.hub, lng: result.plan.hub.lng + 0.01 } };
    const report = validatePlan(world, tampered, router);
    expect(report.ok).toBe(false);
    expect(report.checks.find((c) => c.id === "hub.coords")?.status).toBe("fail");
  });

  it("航線的時間或陸地取樣被改過就會被驗證抓到", () => {
    const tampered = { ...result.plan, legs: result.plan.legs.map((l, i) => (i === 0 ? { ...l, droneMinutes: 1, landHits: 3 } : l)) };
    const report = validatePlan(world, tampered, router);
    expect(report.ok).toBe(false);
    const failed = report.checks.filter((c) => c.status === "fail").map((c) => c.id);
    expect(failed.some((id) => id.startsWith("route.land."))).toBe(true);
    expect(failed.some((id) => id.startsWith("route.time."))).toBe(true);
  });

  it("據點排行不會挑到目標所在陸地上的醫院", () => {
    const targets = ["長洲"].flatMap((name) => world.communities.filter((c) => c.landmassName === name).map((c) => targetFromCode(world, c.code)!));
    const ranking = rankHubs(world, targets, { excludeTargetLandmass: true });
    expect(ranking.length).toBeGreaterThan(5);
    expect(ranking.every((r) => r.facility.landmassName !== "長洲")).toBe(true);
    for (let i = 1; i < ranking.length; i++) expect(ranking[i - 1].unreachable <= ranking[i].unreachable || ranking[i - 1].weightedMinutes <= ranking[i].weightedMinutes + 100).toBe(true);
  });

  it("方案裡每條航線的長者人數都來自普查資料", () => {
    for (const leg of result.plan.legs) {
      const community = world.communities.find((c) => c.code === leg.target.code)!;
      expect(leg.target.elderly).toBe(community.elderly);
      expect(leg.droneMinutes).toBeGreaterThanOrEqual(2);
    }
    expect(result.plan.totals.elderly).toBe(result.plan.legs.reduce((s, l) => s + l.target.elderly, 0));
  });

  it("buildPlan 對不存在的據點會報錯", () => {
    expect(() => buildPlan(world, "NOPE", ["1"])).toThrow();
  });
});

describe("工具的參數檢查", () => {
  it("據點代碼不存在時回錯誤，不會算出方案", () => {
    const r = runTool(world, router, "findDeliveryRoutes", { hubCode: "NOPE", targetCodes: ["914"] });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/不在醫管局目錄/);
  });

  it("目標代碼認不得時回錯誤：不可以靜默改成子集", () => {
    const hubCode = world.facilities[0].code;
    const allUnknown = runTool(world, router, "evaluateDeliveryPlan", { hubCode, targetCodes: ["zzz"] });
    expect(allUnknown.ok).toBe(false);
    expect(allUnknown.error).toMatch(/zzz/);
    const lamma = world.communities.filter((c) => c.landmassName === "南丫島").sort((a, b) => b.elderly - a.elderly)[0];
    const mixed = runTool(world, router, "evaluateDeliveryPlan", { hubCode, targetCodes: [lamma.code, "zzz"] });
    expect(mixed.ok).toBe(false);
    expect(mixed.error).toMatch(/zzz/);
  });

  it("沒有這個工具", () => {
    expect(runTool(world, router, "teleport", {}).ok).toBe(false);
  });

  it("正常的呼叫會回方案與驗證", () => {
    const lamma = world.communities.filter((c) => c.landmassName === "南丫島").sort((a, b) => b.elderly - a.elderly)[0];
    const mary = world.facilities.find((f) => f.nameTc === "瑪麗醫院")!;
    const routes = runTool(world, router, "findDeliveryRoutes", { hubCode: mary.code, targetCodes: [lamma.code] });
    expect(routes.ok).toBe(true);
    const validation = runTool(world, router, "validateDeliveryPlan", { hubCode: mary.code, targetCodes: [lamma.code] });
    expect(validation.ok).toBe(true);
  });
});

describe("意圖辨識", () => {
  it("認得地名、醫院名稱與小合併組代碼", () => {
    const mary = world.facilities.find((f) => f.nameTc === "瑪麗醫院")!;
    expect(parseIntent("以瑪麗醫院為據點，送藥到坪洲", world)).toMatchObject({ landmasses: ["坪洲"], hubCode: mary.code });
    expect(parseIntent("小合併組 914 的長者需要送藥", world)?.codes).toEqual(["914"]);
    expect(parseIntent("離島都要", world)!.landmasses).toContain("南丫島");
  });

  it("年份與數量不會被當成小合併組代碼；認不出就回 null", () => {
    expect(parseIntent("2021 年有 111 位長者", world)).toBeNull();
    expect(parseIntent("今天天氣很好", world)).toBeNull();
  });
});
