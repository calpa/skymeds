// AI 代理可以呼叫的六個工具。工具只讀資料、只算數字；座標與時間都由引擎產生，模型不能自己編。
// 每個工具除了結果，還回傳給人看的標題（title）、這一步的依據（source）與航線預覽（preview）：畫面才不用自己猜工具名稱是什麼意思。
import { isAcrossWater, landmassSummary } from "../access";
import { buildPlan, planMetrics, rankHubs, targetFromCode, validatePlan } from "../plan";
import { Router } from "../routing";
import { facilityByCode } from "../world";
import type { GeoWorld } from "../world";
import type { PlanMetrics, RoutePreview, ValidationReport } from "../../types";

export interface ToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

const PLAN_PARAMS = {
  type: "object",
  properties: {
    hubCode: { type: "string", description: "配送據點的代碼，必須是 getMedicalFacilities 回傳的 code" },
    targetCodes: { type: "array", items: { type: "string" }, description: "目標的代碼，必須是 getPopulationDistribution 回傳的小合併組代碼。一次把所有目標放進同一個呼叫" },
  },
  required: ["hubCode", "targetCodes"],
};

export const TOOL_DEFINITIONS: ToolDefinition[] = [
  {
    name: "getMedicalFacilities",
    description: "列出醫院管理局轄下的醫院與機構：代碼、名稱、聯網、所在的陸地、座標、是否適合當配送據點（hubEligible）。可以用 kind（hospital／institution）、landmassName 或關鍵字篩選。帶 targetCodes（目標的小合併組代碼）時，會排除目標所在的陸地，並依到目標的直線飛行時間由短到長排序（rank 1 最快）：挑配送據點時一定要帶。",
    parameters: {
      type: "object",
      properties: {
        kind: { type: "string", enum: ["hospital", "institution"] },
        landmassName: { type: "string" },
        keyword: { type: "string" },
        targetCodes: { type: "array", items: { type: "string" }, description: "目標的小合併組代碼。帶了就依到目標的直線飛行時間排序，並排除目標所在的陸地" },
      },
      required: [],
    },
  },
  {
    name: "getPopulationDistribution",
    description: "依 65 歲及以上人口由多到少，列出小規劃統計區小合併組：代碼、所在的陸地、總人口、長者人數與比例、最近的醫院、是否要隔海。一次可以查多個陸地（landmassNames），不必每個陸地各查一次。acrossWaterOnly 只列取藥一定要過海的社區。",
    parameters: {
      type: "object",
      properties: {
        landmassNames: { type: "array", items: { type: "string" }, description: "要查的陸地名稱，可以一次放多個，例如 [\"坪洲\", \"南丫島\"]" },
        landmassName: { type: "string", description: "只查一個陸地時用這個" },
        acrossWaterOnly: { type: "boolean" },
        minElderly: { type: "number" },
        top: { type: "integer" },
      },
      required: [],
    },
  },
  {
    name: "getServicePoints",
    description: "列出政府服務點：長者鄰舍中心、安老院、家庭醫學／普通科門診、專科門診診所、渡輪碼頭。用 communityCodes 查目標社區內的服務脈絡，也可以用 landmassNames、category 或 keyword 篩選。回傳的 communityCode 是引擎做空間疊置的結果。",
    parameters: {
      type: "object",
      properties: {
        communityCodes: { type: "array", items: { type: "string" }, description: "小合併組代碼；查目標社區內的服務點時用這個" },
        landmassNames: { type: "array", items: { type: "string" } },
        landmassName: { type: "string" },
        category: { type: "string", enum: ["elderly-centre", "care-home", "primary-clinic", "specialist-clinic", "ferry-pier"] },
        keyword: { type: "string" },
        top: { type: "integer" },
      },
      required: [],
    },
  },
  {
    name: "findDeliveryRoutes",
    description: "以一間醫院為據點，到指定的小合併組規劃無人機航線，一次可以規劃多個目標。回傳每條航線的距離、飛行時間，以及是直飛還是繞行陸地。座標一律取自資料集。",
    parameters: PLAN_PARAMS,
  },
  {
    name: "evaluateDeliveryPlan",
    description: "評估配送方案：每個目標的無人機時間、傳統方式（道路或渡輪）的估計時間、加權後省下的分鐘、涵蓋的長者人數。",
    parameters: PLAN_PARAMS,
  },
  {
    name: "validateDeliveryPlan",
    description: "輸出驗證：據點與目標是否都在資料集裡、航線有沒有經過陸地或示意禁飛區、航程是否在上限內、時間是否與航線重算一致。最後一定要呼叫。",
    parameters: PLAN_PARAMS,
  },
];

export interface ToolResult {
  ok: boolean;
  result: unknown;
  summary: string;
  error?: string;
  /** 給人看的標題 */
  title: string;
  /** 這一步的依據：空間數據，或引擎的計算 */
  source: "data" | "engine";
  /** 規劃航線時附上航線，畫面在代理還在跑的時候就畫出來 */
  preview?: RoutePreview;
  metrics?: PlanMetrics;
  validation?: ValidationReport;
  /** 查人口分布時附上查到的小合併組代碼：畫面直接把這些社區選起來，不必再對地名 */
  codes?: string[];
}

type Args = Record<string, unknown>;

function str(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** 陸地名稱：接受單一字串、字串陣列，或 landmassNames 一次放多個 */
function namesOf(args: Args, key: string): string[] {
  const value = args[key];
  if (Array.isArray(value)) return value.map(str).filter(Boolean);
  const single = str(value);
  return single ? [single] : [];
}

function planArgs(args: Args): { hubCode: string; targetCodes: string[] } | string {
  const hubCode = str(args.hubCode);
  const targetCodes = Array.isArray(args.targetCodes) ? args.targetCodes.map(str).filter(Boolean) : [];
  if (!hubCode) return "hubCode 必須是字串";
  if (targetCodes.length === 0) return "targetCodes 必須是至少有一個代碼的陣列";
  return { hubCode, targetCodes };
}

const formatMin = (n: number | null) => (n !== null && Number.isFinite(n) ? `${n.toFixed(1)} 分鐘` : "—");

export function runTool(world: GeoWorld, router: Router, name: string, rawArgs: unknown): ToolResult {
  const args = (rawArgs && typeof rawArgs === "object" ? rawArgs : {}) as Args;
  const fail = (error: string, title: string): ToolResult => ({ ok: false, result: null, summary: error, error, title, source: "engine" });
  switch (name) {
    case "getMedicalFacilities": {
      const kind = str(args.kind);
      const landmass = str(args.landmassName);
      const keyword = str(args.keyword);
      const targetCodes = Array.isArray(args.targetCodes) ? args.targetCodes.map(str).filter(Boolean) : [];
      const targets = targetCodes.map((code) => targetFromCode(world, code)).filter((t): t is NonNullable<typeof t> => t !== null);
      const ranked = targets.length ? rankHubs(world, targets, { excludeTargetLandmass: true }) : [];
      const order = new Map(ranked.map((h, i) => [h.facility.code, i + 1]));
      const pool = targets.length ? ranked.map((h) => h.facility) : world.facilities;
      const list = pool
        .filter((f) => (kind ? f.kind === kind : f.kind === "hospital"))
        .filter((f) => (landmass ? f.landmassName === landmass || landmassSummary(world).some((l) => l.name === f.landmassName && landmass.includes(l.name)) : true))
        .filter((f) => (keyword ? `${f.nameTc} ${f.nameEn} ${f.clusterTc}`.includes(keyword) : true))
        .map((f) => ({ code: f.code, nameTc: f.nameTc, nameEn: f.nameEn, clusterTc: f.clusterTc, kind: f.kind, hubEligible: f.hubEligible, landmassName: f.landmassName, lng: f.lng, lat: f.lat, rank: order.get(f.code) ?? null, weightedMinutes: ranked.find((h) => h.facility.code === f.code)?.weightedMinutes ?? null }))
        .sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99));
      const eligible = list.filter((f) => f.hubEligible).length;
      const what = kind === "institution" ? "機構" : "醫院";
      const scope = [keyword ? `關鍵字 ${keyword}` : "", landmass ? landmass : ""].filter(Boolean).join("、");
      const top = list.filter((f) => f.rank !== null).slice(0, 2).map((f) => f.nameTc);
      return {
        ok: true,
        result: list,
        title: keyword ? `查找${keyword}` : top.length ? "依到目標的飛行時間排出候選醫院" : "列出醫院管理局的醫院",
        summary: `${list.length} 間${what}${scope ? `（${scope}）` : ""}${kind === "institution" ? "" : `，${eligible} 間適合當配送據點`}${top.length ? `；前兩名是 ${top.join("、")}` : ""}`,
        source: "data",
      };
    }
    case "getPopulationDistribution": {
      const landmasses = [...new Set([...namesOf(args, "landmassNames"), ...namesOf(args, "landmassName")])];
      const acrossOnly = args.acrossWaterOnly === true;
      const minElderly = typeof args.minElderly === "number" ? args.minElderly : 0;
      const top = typeof args.top === "number" && args.top > 0 ? Math.min(50, Math.floor(args.top)) : 20;
      const known = landmassSummary(world).map((l) => l.name);
      // 模型寫的陸地名稱可能只是開頭（「南丫」對「南丫島」）：對得到唯一的一個就照用
      const resolved = landmasses.map((n) => (known.includes(n) ? n : known.filter((k) => k.includes(n) || n.includes(k))[0] ?? n));
      const sorted = world.communities
        .filter((c) => (resolved.length ? resolved.includes(c.landmassName) : true))
        .filter((c) => (acrossOnly ? isAcrossWater(c) : true))
        .filter((c) => c.elderly >= minElderly)
        .sort((a, b) => b.elderly - a.elderly);
      let chosen = sorted.slice(0, top);
      if (resolved.length > 1) {
        const groups = new Map(resolved.map((name) => [name, sorted.filter((c) => c.landmassName === name)]));
        chosen = [];
        while (chosen.length < top) {
          let progressed = false;
          for (const name of resolved) {
            const next = groups.get(name)?.shift();
            if (next && chosen.length < top) {
              chosen.push(next);
              progressed = true;
            }
          }
          if (!progressed) break;
        }
      }
      const list = chosen.map((c) => ({
        code: c.code,
        landmassName: c.landmassName,
        tPop: c.tPop,
        elderly: c.elderly,
        elderlyShare: Math.round(c.elderlyShare * 1000) / 10,
        nearestHospital: c.nearestHospital,
        servicePoints: c.servicePoints,
        acrossWater: isAcrossWater(c),
      }));
      const elderly = list.reduce((s, c) => s + c.elderly, 0);
      const label = resolved.length ? resolved.join("、") : acrossOnly ? "取藥要過海的社區" : "全港";
      return {
        ok: true,
        result: list,
        codes: list.map((c) => c.code),
        title: `查看${label}的人口分布`,
        summary: `${list.length} 個小合併組，65 歲以上合計 ${elderly.toLocaleString("en-US")} 人`,
        source: "data",
      };
    }
    case "getServicePoints": {
      const category = str(args.category);
      const keyword = str(args.keyword);
      const codes = Array.isArray(args.communityCodes) ? args.communityCodes.map(str).filter(Boolean) : [];
      const landmasses = [...new Set([...namesOf(args, "landmassNames"), ...namesOf(args, "landmassName")])];
      const known = landmassSummary(world).map((l) => l.name);
      const resolved = landmasses.map((n) => (known.includes(n) ? n : known.filter((k) => k.includes(n) || n.includes(k))[0] ?? n));
      const top = typeof args.top === "number" && args.top > 0 ? Math.min(100, Math.floor(args.top)) : 30;
      const filtered = world.servicePoints
        .filter((p) => (codes.length ? codes.includes(p.communityCode) : true))
        .filter((p) => (resolved.length ? resolved.includes(p.landmassName) : true))
        .filter((p) => (category ? p.category === category : true))
        .filter((p) => (keyword ? `${p.nameTc} ${p.nameEn} ${p.addressTc} ${p.districtTc} ${p.detail}`.includes(keyword) : true));
      const counts = { elderlyCentre: 0, careHome: 0, primaryClinic: 0, specialistClinic: 0, ferryPier: 0 };
      for (const point of filtered) {
        if (point.category === "elderly-centre") counts.elderlyCentre += 1;
        if (point.category === "care-home") counts.careHome += 1;
        if (point.category === "primary-clinic") counts.primaryClinic += 1;
        if (point.category === "specialist-clinic") counts.specialistClinic += 1;
        if (point.category === "ferry-pier") counts.ferryPier += 1;
      }
      const parts = [
        counts.elderlyCentre ? `長者中心 ${counts.elderlyCentre}` : "",
        counts.careHome ? `安老院 ${counts.careHome}` : "",
        counts.primaryClinic ? `家庭醫學 ${counts.primaryClinic}` : "",
        counts.specialistClinic ? `專科門診 ${counts.specialistClinic}` : "",
        counts.ferryPier ? `渡輪碼頭 ${counts.ferryPier}` : "",
      ].filter(Boolean);
      const list = filtered.slice(0, top).map((p) => ({
        code: p.code,
        category: p.category,
        categoryTc: p.categoryTc,
        nameTc: p.nameTc,
        nameEn: p.nameEn,
        addressTc: p.addressTc,
        districtTc: p.districtTc,
        detail: p.detail,
        landmassName: p.landmassName,
        communityCode: p.communityCode,
        lng: p.lng,
        lat: p.lat,
      }));
      const scope = codes.length ? `目標社區內` : resolved.length ? resolved.join("、") : keyword ? `關鍵字 ${keyword}` : "全港";
      return {
        ok: true,
        result: list,
        title: `查看${scope}的服務點`,
        summary: `${filtered.length} 個服務點${parts.length ? `：${parts.join("、")}` : ""}${filtered.length > list.length ? `；回傳前 ${list.length} 個` : ""}`,
        source: "data",
      };
    }
    case "findDeliveryRoutes":
    case "evaluateDeliveryPlan":
    case "validateDeliveryPlan": {
      const title = name === "findDeliveryRoutes" ? "規劃航線" : name === "evaluateDeliveryPlan" ? "評估方案" : "輸出驗證";
      const parsed = planArgs(args);
      if (typeof parsed === "string") return fail(parsed, title);
      const hub = facilityByCode(world, parsed.hubCode);
      if (!hub) return fail(`hubCode ${parsed.hubCode} 不在醫管局目錄裡，請先用 getMedicalFacilities 查代碼`, title);
      const knownCode = (code: string) => !!facilityByCode(world, code) || world.communities.some((c) => c.code === code);
      const unknown = parsed.targetCodes.filter((code) => !knownCode(code));
      // 任何一個目標認不得就整個退回：不可以靜默改成子集，否則輸出驗證只驗剩下來的目標
      if (unknown.length) return fail(`targetCodes 裡有資料中找不到的代碼：${unknown.join("、")}。請先用 getPopulationDistribution 查正確的代碼`, title);
      const known = parsed.targetCodes.filter(knownCode);
      const plan = buildPlan(world, parsed.hubCode, known, router);
      const preview: RoutePreview = {
        hub: { code: hub.code, nameTc: hub.nameTc, lng: hub.lng, lat: hub.lat },
        legs: plan.legs.map((leg) => ({ target: leg.target, path: leg.path, method: leg.method, distanceKm: leg.distanceKm, droneMinutes: leg.droneMinutes, baselineMinutes: leg.baselineMinutes })),
      };
      const heading = `${title}：${hub.nameTc} → ${plan.legs.map((l) => l.target.name).join("、")}`;
      if (name === "findDeliveryRoutes") {
        const m = planMetrics(plan);
        return {
          ok: true,
          result: m,
          title: heading,
          summary: `${m.targets} 條航線，${m.maxDistanceKm === null ? "全部找不到航線" : `最長 ${m.maxDistanceKm} 公里、最久 ${m.maxDroneMinutes} 分鐘`}`,
          source: "engine",
          preview,
          metrics: m,
        };
      }
      if (name === "evaluateDeliveryPlan") {
        const m = planMetrics(plan);
        return {
          ok: true,
          result: m,
          title: heading,
          summary: `無人機加權 ${formatMin(m.weightedDroneMinutes)}，傳統方式 ${formatMin(m.weightedBaselineMinutes)}，每件省 ${formatMin(m.savedMinutes)}`,
          source: "engine",
          preview,
          metrics: m,
        };
      }
      const validation = validatePlan(world, plan, router);
      const failed = validation.checks.filter((c) => c.status === "fail");
      return {
        ok: validation.ok,
        result: validation,
        title: heading,
        summary: validation.ok ? `${validation.checks.length} 項檢查全部通過` : `${validation.checks.length} 項檢查，${failed.length} 項不通過：${failed.map((c) => c.id).join("、")}`,
        source: "engine",
        preview,
        validation,
        error: validation.ok ? undefined : `${failed.length} 項檢查不通過`,
      };
    }
    default:
      return fail(`沒有叫 ${name} 的工具`, "不認得這個工具");
  }
}
