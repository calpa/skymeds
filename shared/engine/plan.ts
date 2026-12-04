// 配送方案：選擇據點、排航線、算指標、驗證輸出。AI 只能挑代碼，所有數字都由這裡重算。
import { DRONE } from "./assumptions";
import { baselineMinutes, isAcrossWater } from "./access";
import { distanceKm } from "./geo";
import { Router, straightLineMinutes } from "./routing";
import { communityByCode, facilityByCode } from "./world";
import type { GeoWorld } from "./world";
import type { DeliveryLeg, DeliveryPlan, DeliveryTarget, FacilityPoint, ValidationCheck, ValidationReport } from "../types";

/** 代碼 → 配送目標。座標一律取自資料集，不接受外面給的座標。 */
export function targetFromCode(world: GeoWorld, code: string): DeliveryTarget | null {
  const facility = facilityByCode(world, code);
  if (facility) {
    return { code: facility.code, kind: "facility", name: facility.nameTc, landmassName: facility.landmassName, landing: [facility.lng, facility.lat], elderly: 0 };
  }
  const community = communityByCode(world, code);
  if (community) {
    return {
      code: community.code,
      kind: "community",
      name: community.displayName,
      landmassName: community.landmassName,
      landing: community.center,
      elderly: community.elderly,
    };
  }
  return null;
}

/** 目標與據點是不是同一組道路相連的陸地（同一座島，或有橋隧相連）：是就不用飛，走道路 */
function sameAccessGroup(world: GeoWorld, hub: FacilityPoint, target: DeliveryTarget): boolean {
  const landCode = (name: string) => world.land.find((l) => l.name === name)?.code ?? name;
  return world.landIndex.accessGroup(landCode(target.landmassName)) === world.landIndex.accessGroup(landCode(hub.landmassName));
}

export function buildPlan(world: GeoWorld, hubCode: string, targetCodes: string[], router: Router = new Router(world)): DeliveryPlan {
  const hub = facilityByCode(world, hubCode);
  if (!hub) throw new Error(`找不到代碼是 ${hubCode} 的配送據點`);
  const legs: DeliveryLeg[] = [];
  const seen = new Set<string>();
  for (const code of targetCodes) {
    if (seen.has(code)) continue;
    seen.add(code);
    const target = targetFromCode(world, code);
    if (!target) continue;
    const community = target.kind === "community" ? communityByCode(world, target.code) : null;
    const baseline = community ? baselineMinutes(hub, community) : { minutes: 0, note: "目的地是設施，沒有比較的基準。", verified: false };
    if (sameAccessGroup(world, hub, target)) {
      // 同一組道路相連的陸地：不需要跨海配送
      legs.push({
        target,
        path: [
          [hub.lng, hub.lat],
          target.landing,
        ],
        distanceKm: distanceKm([hub.lng, hub.lat], target.landing),
        droneMinutes: NaN,
        baselineMinutes: baseline.minutes,
        baselineNote: baseline.note,
        method: "road",
        detail: "目標與據點同一組道路相連的陸地，以道路配送，不排航線。",
        samples: 0,
        landHits: 0,
        corridorM: 0,
      });
      continue;
    }
    const route = router.plan([hub.lng, hub.lat], target.landing);
    legs.push({
      target,
      path: route.path,
      distanceKm: route.distanceKm,
      droneMinutes: route.method === "blocked" ? NaN : route.minutes,
      baselineMinutes: baseline.minutes,
      baselineNote: baseline.note,
      method: route.method,
      detail: route.detail,
      samples: route.samples,
      landHits: route.landHits,
      corridorM: route.corridorM,
    });
  }
  const sea = legs.filter((l) => l.method === "direct" || l.method === "astar");
  const seaElderly = Math.max(1, sea.reduce((s, l) => s + l.target.elderly, 0));
  const weightedDrone = sea.reduce((s, l) => s + l.droneMinutes * l.target.elderly, 0) / seaElderly;
  const weightedBaseline = sea.reduce((s, l) => s + l.baselineMinutes * l.target.elderly, 0) / seaElderly;
  return {
    hub,
    legs,
    totals: {
      targets: legs.length,
      elderly: legs.reduce((s, l) => s + l.target.elderly, 0),
      maxDistanceKm: sea.length ? Math.max(...sea.map((l) => l.distanceKm)) : 0,
      maxDroneMinutes: sea.length ? Math.max(...sea.map((l) => l.droneMinutes)) : NaN,
      weightedDroneMinutes: weightedDrone,
      weightedBaselineMinutes: weightedBaseline,
      savedMinutes: weightedBaseline - weightedDrone,
    },
  };
}

export interface HubScore {
  facility: FacilityPoint;
  /** 依長者人數加權的平均飛行時間（分鐘，直線估計） */
  weightedMinutes: number;
  maxKm: number;
  unreachable: number;
}

/** 候選據點排行：醫院依「長者人數加權的直線飛行時間」由快到慢；超出航程的目標愈少愈前面 */
export function rankHubs(world: GeoWorld, targets: DeliveryTarget[], options: { excludeTargetLandmass?: boolean } = {}): HubScore[] {
  const targetLand = new Set(targets.map((t) => t.landmassName));
  const elderlyTotal = Math.max(1, targets.reduce((s, t) => s + t.elderly, 0));
  return world.facilities
    .filter((f) => f.kind === "hospital" && f.hubEligible)
    .filter((f) => !(options.excludeTargetLandmass ?? false) || !targetLand.has(f.landmassName))
    .map((facility) => {
      let weighted = 0;
      let maxKm = 0;
      let unreachable = 0;
      for (const t of targets) {
        const km = distanceKm([facility.lng, facility.lat], t.landing);
        maxKm = Math.max(maxKm, km);
        if (km > DRONE.rangeKm) unreachable++;
        weighted += straightLineMinutes([facility.lng, facility.lat], t.landing) * (t.elderly / elderlyTotal);
      }
      return { facility, weightedMinutes: weighted, maxKm, unreachable };
    })
    .sort((a, b) => a.unreachable - b.unreachable || a.weightedMinutes - b.weightedMinutes);
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** 輸出驗證：結構、座標來源、航線不經陸地、航程、時間與人口數字都重算一次 */
export function validatePlan(world: GeoWorld, plan: DeliveryPlan, router: Router = new Router(world)): ValidationReport {
  const checks: ValidationCheck[] = [];
  const add = (id: string, label: string, ok: boolean | null, detail: string) =>
    checks.push({ id, label, status: ok === null ? "warn" : ok ? "pass" : "fail", detail });

  const hub = facilityByCode(world, plan.hub.code);
  add("hub.known", "配送據點是資料集裡的醫管局機構", hub !== null, hub ? `${hub.nameTc}（${hub.clusterTc}）` : `代碼 ${plan.hub.code} 不在醫管局目錄裡`);
  add("hub.hospital", "配送據點是醫院", plan.hub.kind === "hospital", `類型：${plan.hub.kind}`);
  const hubDrift = hub ? distanceKm([hub.lng, hub.lat], [plan.hub.lng, plan.hub.lat]) : Infinity;
  add("hub.coords", "據點座標與資料集一致", Number.isFinite(hubDrift) && hubDrift < 0.05, `偏差 ${Number.isFinite(hubDrift) ? Math.round(hubDrift * 1000) : "—"} 公尺`);

  add("plan.targets", "至少有一個配送目標", plan.legs.length > 0, `${plan.legs.length} 個目標`);
  const unknownTargets = plan.legs.filter((l) => !targetFromCode(world, l.target.code));
  add("targets.known", "每個目標都是資料集裡的小合併組或設施", unknownTargets.length === 0, unknownTargets.length ? `不認得：${unknownTargets.map((l) => l.target.code).join("、")}` : "全部對得上");

  let demandOk = true;
  let demandDetail = "";
  for (const leg of plan.legs) {
    if (leg.target.kind !== "community") continue;
    const community = communityByCode(world, leg.target.code);
    const ok = community !== null && community.elderly === leg.target.elderly && distanceKm(community.center, leg.target.landing) < 0.05;
    if (!ok) {
      demandOk = false;
      demandDetail += `${leg.target.code} `;
    }
  }
  add("demand.consistent", "目標的長者人數與座標取自 2021 年人口普查", demandOk, demandDetail ? `不一致：${demandDetail.trim()}` : "人口數字與面心都是資料集的值");

  const sea = plan.legs.filter((l) => l.method !== "road");
  for (const leg of plan.legs) {
    const id = leg.target.code;
    if (leg.method === "road") {
      const community = leg.target.kind === "community" ? communityByCode(world, leg.target.code) : null;
      const reallySame = community ? !isAcrossWater(community) || sameAccessGroup(world, plan.hub, leg.target) : true;
      add(`route.road.${id}`, `${id}：標成道路配送的目標，確實與據點同一組道路相連的陸地`, reallySame, leg.detail);
      continue;
    }
    const feasible = leg.method !== "blocked";
    add(`route.feasible.${id}`, `${id}：找得到全程在海面的航線`, feasible, leg.detail);
    add(`route.land.${id}`, `${id}：航線（出海之後）沒有經過陸地或示意禁飛區`, feasible && leg.landHits === 0, `取樣 ${leg.samples} 點，落在陸地或示意禁飛區 ${leg.landHits} 點${leg.corridorM ? `；爬升走廊 ${leg.corridorM} 公尺在陸地上空，不計` : ""}`);
    add(`route.range.${id}`, `${id}：航程在 ${DRONE.rangeKm} 公里以內`, feasible && leg.distanceKm <= DRONE.rangeKm, `${leg.distanceKm.toFixed(1)} 公里`);
    if (feasible) {
      const recomputed = router.plan([plan.hub.lng, plan.hub.lat], leg.target.landing);
      const consistent = Math.abs(recomputed.distanceKm - leg.distanceKm) < 0.05 && Math.abs(recomputed.minutes - leg.droneMinutes) < 0.05;
      add(
        `route.time.${id}`,
        `${id}：距離與時間由航線重算一致`,
        consistent,
        `重算 ${recomputed.distanceKm.toFixed(1)} 公里、${round1(recomputed.minutes)} 分鐘；方案寫 ${leg.distanceKm.toFixed(1)} 公里、${round1(leg.droneMinutes)} 分鐘`,
      );
    }
  }
  const hubOnTargetLand = sea.some((l) => l.target.landmassName === plan.hub.landmassName);
  add("hub.choice", "據點與跨海目標不同島", sea.length === 0 ? null : !hubOnTargetLand, sea.length === 0 ? "沒有跨海的目標" : hubOnTargetLand ? "據點與部分目標在同一座島上" : "每個跨海目標的據點都在對岸");

  const ok = checks.every((c) => c.status !== "fail");
  return { ok, checks };
}

/** 給 AI 用的精簡指標（工具回傳值） */
export function planMetrics(plan: DeliveryPlan) {
  return {
    hub: { code: plan.hub.code, nameTc: plan.hub.nameTc, landmassName: plan.hub.landmassName },
    targets: plan.legs.length,
    elderly: plan.totals.elderly,
    maxDistanceKm: plan.totals.maxDistanceKm > 0 ? plan.totals.maxDistanceKm : null,
    maxDroneMinutes: Number.isFinite(plan.totals.maxDroneMinutes) ? round1(plan.totals.maxDroneMinutes) : null,
    weightedDroneMinutes: Number.isFinite(plan.totals.weightedDroneMinutes) ? round1(plan.totals.weightedDroneMinutes) : null,
    weightedBaselineMinutes: Number.isFinite(plan.totals.weightedBaselineMinutes) ? round1(plan.totals.weightedBaselineMinutes) : null,
    savedMinutes: Number.isFinite(plan.totals.savedMinutes) ? round1(plan.totals.savedMinutes) : null,
    legs: plan.legs.map((l) => ({
      code: l.target.code,
      name: l.target.name,
      elderly: l.target.elderly,
      distanceKm: l.distanceKm,
      droneMinutes: l.method === "direct" || l.method === "astar" ? round1(l.droneMinutes) : null,
      baselineMinutes: l.baselineMinutes,
      method: l.method,
    })),
  };
}
