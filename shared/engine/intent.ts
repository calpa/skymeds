// 規則版的代理：把使用者的文字需求對應到陸地、小合併組與醫院，再走同一套工具產生方案。
// 沒有 AI 也能跑完整的一條龍；AI 版（Worker）只是把「挑目標與據點」交給模型，工具與驗證完全相同。
import { isAcrossWater } from "./access";
import { buildPlan, planMetrics, rankHubs, targetFromCode, validatePlan } from "./plan";
import { Router } from "./routing";
import { facilityByCode } from "./world";
import { runTool } from "./agent/tools";
import type { GeoWorld } from "./world";
import type { AgentStep, DeliveryPlan, DeliveryTarget, ValidationReport } from "../types";

export interface PlaceAlias {
  names: string[];
  /** 陸地名稱；"*" 代表所有隔海的社區 */
  landmass: string | "*";
}

export const PLACE_ALIASES: PlaceAlias[] = [
  { names: ["長洲"], landmass: "長洲" },
  { names: ["南丫島", "榕樹灣", "索罟灣", "模達灣"], landmass: "南丫島" },
  { names: ["坪洲"], landmass: "坪洲" },
  { names: ["大嶼山", "梅窩", "東涌", "愉景灣", "大澳", "貝澳", "長沙", "塘福"], landmass: "大嶼山" },
  { names: ["香港島", "港島", "南區", "薄扶林", "香港仔", "鴨脷洲", "西環", "堅尼地城"], landmass: "香港島" },
  { names: ["九龍", "新界", "離島除外"], landmass: "九龍與新界大陸" },
  { names: ["離島", "外島", "所有島", "各島"], landmass: "*" },
];

/** 這個地名在哪一塊陸地上；不在別名表裡的地名回 null */
export function landmassOf(place: string): string | null {
  const alias = PLACE_ALIASES.find((a) => a.landmass !== "*" && a.names.includes(place));
  return alias ? alias.landmass : null;
}

/**
 * 從地名組出一句需求，帶進規劃。坪洲指明瑪麗醫院當據點：示範與傳統方式的對照要一致（對照組是「中環搭渡輪」，醫院在港島才成立），
 * 不指明的話引擎會挑最近的長洲醫院，坪洲到長洲坐船只要十幾分鐘，對照就站不住（站長 2026-12-03 裁定）。其餘的地方讓代理自己比較據點。
 */
export function promptForPlace(place: string): string {
  return place === "坪洲" ? "以瑪麗醫院為據點，送藥到坪洲。" : `改善${place}長者的藥物配送服務，請分析適合的配送據點與配送方案。`;
}

export interface Intent {
  landmasses: string[];
  codes: string[];
  hubCode: string | null;
  matched: string[];
}

const MAX_TARGETS = 12;
/** 規則版最多試幾間候選醫院：依直線飛行時間排序，試到輸出驗證全部通過為止 */
const MAX_HUB_TRIES = 6;

function step(tool: string, args: Record<string, unknown>, summary: string, started: number, extra: Partial<AgentStep> = {}): AgentStep {
  return { tool, args, summary, ms: performance.now() - started, ...extra };
}

/** 從文字裡找出陸地、小合併組代碼與醫院名稱；一個都找不到就回 null */
export function parseIntent(text: string, world: GeoWorld): Intent | null {
  const matched: string[] = [];
  const landmasses = new Set<string>();
  const codes = new Set<string>();
  for (const alias of PLACE_ALIASES) {
    const hit = alias.names.find((name) => text.includes(name));
    if (!hit) continue;
    matched.push(hit);
    if (alias.landmass === "*") {
      for (const c of world.communities) if (isAcrossWater(c)) landmasses.add(c.landmassName);
    } else {
      landmasses.add(alias.landmass);
    }
  }
  // 「小合併組 914」「統計區 175S」這種寫法才當成代碼，避免把年份、數量誤認成代碼
  for (const m of text.matchAll(/(?:小合併組|統計區|STPUG)\s*([0-9]{3}[A-Z]?)/gi)) codes.add(m[1].toUpperCase());
  let hubCode: string | null = null;
  for (const f of world.facilities) {
    if (f.kind === "hospital" && f.nameTc && text.includes(f.nameTc)) hubCode = f.code;
  }
  if (landmasses.size === 0 && codes.size === 0) return null;
  return { landmasses: [...landmasses], codes: [...codes], hubCode, matched };
}

/** 依意圖挑出配送目標：陸地上的社區以長者人數由多到少，最多取 MAX_TARGETS 個 */
export function targetsFromIntent(world: GeoWorld, intent: Intent): DeliveryTarget[] {
  const targets: DeliveryTarget[] = [];
  for (const code of intent.codes) {
    const target = targetFromCode(world, code);
    if (target) targets.push(target);
  }
  // 指名陸地上的社區都算目標；之後與據點有道路相連的目標會標成道路配送、不排航線
  const inLand = world.communities.filter((c) => intent.landmasses.includes(c.landmassName)).sort((a, b) => b.elderly - a.elderly);
  for (const c of inLand) {
    const target = targetFromCode(world, c.code);
    if (target && !targets.some((t) => t.code === target.code)) targets.push(target);
  }
  return targets.slice(0, MAX_TARGETS);
}

export interface RuleBasedResult {
  intent: Intent;
  plan: DeliveryPlan;
  validation: ValidationReport;
  steps: AgentStep[];
  interpretation: string;
}

/** 規則版的一條龍：辨識 → 人口 → 設施（選據點） → 航線 → 評估 → 驗證 */
export function planFromIntent(world: GeoWorld, text: string, router: Router = new Router(world)): RuleBasedResult | null {
  const intent = parseIntent(text, world);
  if (!intent) return null;
  const steps: AgentStep[] = [];
  let t = performance.now();
  const what = intent.codes.length ? `小合併組 ${intent.codes.join("、")}` : intent.matched.join("、");
  steps.push(step("parseIntent", { landmasses: intent.landmasses, codes: intent.codes }, `辨識到：${what}`, t));

  t = performance.now();
  const targets = targetsFromIntent(world, intent);
  const elderly = targets.reduce((s, x) => s + x.elderly, 0);
  steps.push(step("getPopulationDistribution", { landmasses: intent.landmasses.slice(0, 6), top: targets.length }, `${targets.length} 個目標社區，65 歲及以上合計 ${elderly.toLocaleString("en-US")} 人`, t));
  if (targets.length === 0) return null;

  t = performance.now();
  const targetCodes = targets.map((x) => x.code);
  const serviceContext = runTool(world, router, "getServicePoints", { communityCodes: targetCodes, top: 30 });
  steps.push(step("getServicePoints", { communityCodes: targetCodes, top: 30 }, serviceContext.summary, t, { title: serviceContext.title, source: serviceContext.source }));
  // 指名的據點照用。沒指名就依直線飛行時間排候選，依序試到輸出驗證全部通過為止：
  // 最近的醫院可能被示意禁飛區或陸地擋住，航線根本飛不過去，不能只看直線距離。
  const named = intent.hubCode && facilityByCode(world, intent.hubCode) ? intent.hubCode : "";
  const candidates = named ? [facilityByCode(world, named)!] : rankHubs(world, targets, { excludeTargetLandmass: true }).slice(0, MAX_HUB_TRIES).map((h) => h.facility);
  const minutes = (n: number | null) => (n !== null && Number.isFinite(n) ? `${n.toFixed(1)} 分鐘` : "—");
  steps.push(
    step(
      "getMedicalFacilities",
      { kind: "hospital" },
      named ? `依指示以 ${candidates[0].nameTc} 為據點` : `候選醫院中直線飛行時間最短的 ${candidates.length} 間：${candidates.map((f) => f.nameTc).join("、")}`,
      t,
    ),
  );

  let plan!: DeliveryPlan;
  let validation!: ValidationReport;
  let tried = 0;
  for (const facility of candidates) {
    tried++;
    t = performance.now();
    plan = buildPlan(world, facility.code, targetCodes, router);
    const metrics = planMetrics(plan);
    steps.push(
      step(
        "findDeliveryRoutes",
        { hubCode: facility.code, targetCodes },
        `${plan.legs.length} 條航線：最長 ${plan.totals.maxDistanceKm.toFixed(1)} 公里、最久 ${minutes(plan.totals.maxDroneMinutes)}；繞行 ${plan.legs.filter((l) => l.method === "astar").length} 條、找不到航線 ${plan.legs.filter((l) => l.method === "blocked").length} 條`,
        t,
        { metrics },
      ),
    );
    steps.push(
      step(
        "evaluateDeliveryPlan",
        { hubCode: facility.code, targetCodes },
        `無人機加權 ${minutes(metrics.weightedDroneMinutes)}，傳統方式 ${minutes(metrics.weightedBaselineMinutes)}，每件省 ${minutes(metrics.savedMinutes)}`,
        t,
        { metrics },
      ),
    );
    validation = validatePlan(world, plan, router);
    steps.push(
      step(
        "validateDeliveryPlan",
        { hubCode: facility.code, targetCodes },
        `${validation.checks.length} 項檢查，${validation.checks.filter((c) => c.status === "fail").length} 項不通過`,
        t,
        { validation },
      ),
    );
    if (validation.ok || named) break;
  }

  return {
    intent,
    plan,
    validation,
    steps,
    interpretation: named
      ? `以 ${what}為目標，依指示以 ${plan.hub.nameTc} 為據點。`
      : validation.ok
        ? `以 ${what}為目標，${plan.hub.nameTc} 是第一個輸出驗證全部通過的據點（候選醫院依直線飛行時間排序，試了 ${tried} 間）。`
        : `以 ${what}為目標，試了 ${tried} 間醫院都沒有通過輸出驗證，以下是最接近的一個（${plan.hub.nameTc}）。`,
  };
}
