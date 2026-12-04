import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { FeatureCollection, MultiPolygon, Polygon } from "geojson";
import { buildWorld, FERRY_BASELINE, landmassSummary, parseIntent, planFromIntent, Router, runTool } from "../shared/engine";
import type { GeoWorld } from "../shared/engine";
import type { Community, DataMeta, Facility, PlanMetrics, ValidationReport } from "../shared/types";
import { groundedRationale, runAgent } from "../worker/agent";
import type { AiBinding } from "../worker/agent";
import { EXAMPLES } from "../src/features/agent/examples";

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

interface FacilityRow {
  code: string;
  nameTc: string;
  kind: string;
  hubEligible: boolean;
  landmassName: string;
  rank: number | null;
  weightedMinutes: number | null;
}

describe("預設範例", () => {
  it("示範的目標是沒有醫院、不靠道路連外的島（長洲有長洲醫院，不能再當「藥在對岸」的主角）", () => {
    const intent = parseIntent(EXAMPLES[0].text, world)!;
    const islands = landmassSummary(world).filter((l) => intent.landmasses.includes(l.name));
    expect(islands.map((l) => l.name)).toEqual(["坪洲"]);
    expect(islands.every((l) => !l.hasHospital && !l.roadConnected)).toBe(true);
  });

  it("示範指明港島的瑪麗醫院當據點，跟「中環搭渡輪」的傳統方式在同一側，航線 20 分鐘內", () => {
    const result = planFromIntent(world, EXAMPLES[0].text, router)!;
    expect(result.plan.hub.nameTc).toBe("瑪麗醫院");
    expect(result.plan.hub.landmassName).toBe("香港島");
    expect(result.plan.legs[0].baselineMinutes).toBe(FERRY_BASELINE["坪洲"].sailingMinutes + FERRY_BASELINE["坪洲"].transferMinutes);
    expect(result.plan.legs[0].droneMinutes).toBeLessThan(20);
    expect(result.validation.ok).toBe(true);
  });
});

describe("代理工具", () => {
  it("帶目標查醫院時，第一名是 rank 1，而且排除目標所在的島", () => {
    const cheungChau = world.communities.find((c) => c.landmassName === "長洲")!;
    const result = runTool(world, router, "getMedicalFacilities", { targetCodes: [cheungChau.code] });
    expect(result.ok).toBe(true);
    const list = result.result as FacilityRow[];
    expect(list.length).toBeGreaterThan(5);
    expect(list[0].rank).toBe(1);
    expect(list.every((f) => f.kind === "hospital" && f.hubEligible)).toBe(true);
    expect(list.every((f) => f.landmassName !== "長洲")).toBe(true);
    expect(list.every((f) => f.weightedMinutes !== null)).toBe(true);
    for (let i = 1; i < list.length; i++) expect((list[i - 1].rank ?? 99) <= (list[i].rank ?? 99)).toBe(true);
  });

  it("一次查多個陸地時，前 20 筆不會全被大陸地吃掉", () => {
    const result = runTool(world, router, "getPopulationDistribution", { landmassNames: ["香港島", "南丫島"], top: 20 });
    expect(result.ok).toBe(true);
    const list = result.result as { landmassName: string; servicePoints?: { total: number } }[];
    expect(list.some((c) => c.landmassName === "香港島")).toBe(true);
    expect(list.some((c) => c.landmassName === "南丫島")).toBe(true);
    expect(list.every((c) => c.servicePoints && typeof c.servicePoints.total === "number")).toBe(true);
    expect(result.codes?.length).toBe(list.length);
  });

  it("查目標社區的服務點時，會回長洲的長者中心、安老院、診所與渡輪碼頭", () => {
    const result = runTool(world, router, "getServicePoints", { communityCodes: ["920"], top: 30 });
    expect(result.ok).toBe(true);
    expect(result.summary).toContain("8 個服務點");
    expect(result.summary).toContain("長者中心 1");
    expect(result.summary).toContain("安老院 4");
    expect(result.summary).toContain("家庭醫學 1");
    expect(result.summary).toContain("專科門診 1");
    expect(result.summary).toContain("渡輪碼頭 1");
    const list = result.result as { nameTc: string; communityCode: string; category: string }[];
    expect(list.every((p) => p.communityCode === "920")).toBe(true);
    expect(list.some((p) => p.nameTc === "溫浩根長者鄰舍中心" && p.category === "elderly-centre")).toBe(true);
    expect(list.some((p) => p.nameTc.includes("長洲渡輪碼頭") && p.category === "ferry-pier")).toBe(true);
  });

  it("規劃航線會回 preview、評估指標與輸出驗證的結構化結果", () => {
    const lamma = world.communities.filter((c) => c.landmassName === "南丫島").sort((a, b) => b.elderly - a.elderly)[0];
    const mary = world.facilities.find((f) => f.nameTc === "瑪麗醫院")!;
    const routes = runTool(world, router, "findDeliveryRoutes", { hubCode: mary.code, targetCodes: [lamma.code] });
    expect(routes.ok).toBe(true);
    expect(routes.preview?.hub.code).toBe(mary.code);
    expect(routes.preview?.legs).toHaveLength(1);
    expect(routes.preview?.legs[0].target.code).toBe(lamma.code);
    expect(routes.metrics?.hub.code).toBe(mary.code);

    const evaluation = runTool(world, router, "evaluateDeliveryPlan", { hubCode: mary.code, targetCodes: [lamma.code] });
    const metrics = evaluation.metrics as PlanMetrics;
    expect(evaluation.ok).toBe(true);
    expect(metrics.weightedDroneMinutes).not.toBeNull();
    expect(metrics.weightedBaselineMinutes).not.toBeNull();
    expect(metrics.savedMinutes).toBeCloseTo((metrics.weightedBaselineMinutes ?? 0) - (metrics.weightedDroneMinutes ?? 0), 1);

    const validation = runTool(world, router, "validateDeliveryPlan", { hubCode: mary.code, targetCodes: [lamma.code] });
    expect(validation.ok).toBe(true);
    expect((validation.validation as ValidationReport).checks.length).toBeGreaterThan(5);
  });
});

describe("代理流程", () => {
  it("非 JSON 回覆會要求繼續，最終方案仍由引擎重建與驗證", async () => {
    const lamma = world.communities.filter((c) => c.landmassName === "南丫島").sort((a, b) => b.elderly - a.elderly)[0];
    const mary = world.facilities.find((f) => f.nameTc === "瑪麗醫院")!;
    let calls = 0;
    const ai: AiBinding = {
      async run() {
        calls++;
        if (calls === 1) {
          return {
            choices: [
              {
                message: {
                  content: "先評估候選據點",
                  tool_calls: [{ id: "call_1", function: { name: "evaluateDeliveryPlan", arguments: JSON.stringify({ hubCode: mary.code, targetCodes: [lamma.code] }) } }],
                },
              },
            ],
          };
        }
        if (calls === 2) return { choices: [{ message: { content: "我還在整理候選結果" } }] };
        return { choices: [{ message: { content: JSON.stringify({ hubCode: mary.code, targetCodes: [lamma.code], rationale: "選擇瑪麗醫院。" }) } }] };
      },
    };
    const result = await runAgent({ ai, world, router, prompt: "送藥到南丫島" });
    expect(calls).toBe(3);
    expect(result.ok).toBe(true);
    expect(result.plan?.hub.code).toBe(mary.code);
    expect(result.validation?.ok).toBe(true);
    expect(result.steps.some((s) => s.tool === "engine.rebuild")).toBe(true);
    expect(result.steps.some((s) => s.tool === "engine.validate")).toBe(true);
  });

  it("一直呼叫工具但不給最終答案時，每個模型最多跑 12 回合", async () => {
    const counts = new Map<string, number>();
    const ai: AiBinding = {
      async run(model) {
        counts.set(model, (counts.get(model) ?? 0) + 1);
        return { choices: [{ message: { content: "先查醫院", tool_calls: [{ id: "call_1", function: { name: "getMedicalFacilities", arguments: "{}" } }] } }] };
      },
    };
    const result = await runAgent({ ai, world, router, prompt: "送藥到南丫島" });
    expect(result.ok).toBe(false);
    for (const count of counts.values()) expect(count).toBe(12);
    expect(result.error).toContain("超過 12 回合上限");
  });

  it("代理判斷裡提到其他據點的數字會保守移除", () => {
    const seen = new Set(["56.6", "47.0"]);
    const text = "瑪麗醫院每件省 56.6 分鐘。葛量洪醫院只有 47.0 分鐘，所以瑪麗醫院較好。";
    expect(groundedRationale(text, seen, ["葛量洪醫院"])).toBe("瑪麗醫院每件省 56.6 分鐘。");
  });
});
