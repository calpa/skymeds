// 需求與可達性分析：哪裡的長者多、取藥要跨海、無人機可以省下多少時間。
import { DRONE, FERRY_BASELINE, FERRY_DEFAULT, ORDERS_PER_1000_ELDERLY_PER_DAY, ROAD } from "./assumptions";
import { distanceKm } from "./geo";
import { straightLineMinutes } from "./routing";
import type { GeoWorld } from "./world";
import type { CommunityProfile, LngLat } from "../types";

export interface Baseline {
  minutes: number;
  note: string;
  verified: boolean;
}

/** 傳統配送方式的估計時間：同一塊陸地走道路，隔海搭渡輪再加轉乘 */
export function baselineMinutes(from: { lng: number; lat: number; landmass: string }, to: CommunityProfile): Baseline {
  if (from.landmass && from.landmass === to.landmass) {
    const straight = distanceKm([from.lng, from.lat], to.center);
    return {
      minutes: Math.round(((straight * ROAD.detourFactor) / ROAD.speedKmh) * 60),
      note: `道路：直線 ${straight.toFixed(1)} 公里 × 繞路係數 ${ROAD.detourFactor} ÷ ${ROAD.speedKmh} 公里／小時`,
      verified: false,
    };
  }
  const ferry = FERRY_BASELINE[to.landmassName] ?? FERRY_DEFAULT;
  return {
    minutes: ferry.sailingMinutes + ferry.transferMinutes,
    note: `傳統水路：${ferry.from}至${ferry.to}，航程約 ${ferry.sailingMinutes} 分鐘，加等船與兩端接駁約 ${ferry.transferMinutes} 分鐘`,
    verified: ferry.verified,
  };
}

/** 無人機比傳統方式省下的分鐘數（以直線估計；負值代表傳統方式本來就更快） */
export function accessGapMinutes(community: CommunityProfile): number {
  const hospital = community.nearestHospital;
  return baselineMinutes(hospital, community).minutes - straightLineMinutes([hospital.lng, hospital.lat], community.center);
}

/** 隔海社區：最近的醫院在另一塊陸地上，取藥一定要過海 */
export function isAcrossWater(community: CommunityProfile): boolean {
  return !community.nearestHospital.sameLandmass;
}

/**
 * 依賴渡輪的社區：所在陸地沒有橋隧與主要陸地相連。
 * 就算島上有小型社區醫院（例如長洲醫院），專科診症與藥房配藥仍在大醫院，
 * 島上沒有的服務都要跨海——這才是配送需求真正的來源。
 */
export function isFerryDependent(community: CommunityProfile): boolean {
  return !community.roadConnected;
}

/** 優先處理的社區：長者人數 × 省下的分鐘（人分鐘）由高到低 */
export function rankCommunities(world: GeoWorld, options: { limit?: number; minElderly?: number; acrossWaterOnly?: boolean } = {}) {
  const { limit = 10, minElderly = 300, acrossWaterOnly = false } = options;
  return world.communities
    .filter((c) => c.elderly >= minElderly && (!acrossWaterOnly || isAcrossWater(c)))
    .map((c) => ({ community: c, gapMinutes: Math.max(0, accessGapMinutes(c)) }))
    .filter((r) => r.gapMinutes > 0)
    .map((r) => ({ ...r, priority: r.community.elderly * r.gapMinutes }))
    .sort((a, b) => b.priority - a.priority)
    .slice(0, limit);
}

/** 某個時間內（無人機直飛）涵蓋到的社區與長者人數 */
export function coverageOf(world: GeoWorld, hub: { lng: number; lat: number }, maxMinutes: number) {
  let communities = 0;
  let elderly = 0;
  for (const c of world.communities) {
    if (straightLineMinutes([hub.lng, hub.lat], c.center) <= maxMinutes) {
      communities++;
      elderly += c.elderly;
    }
  }
  return { communities, elderly };
}

/** 每天大約要送幾件（依長者人數推估的假設） */
export function ordersPerDay(elderly: number): number {
  return Math.round((elderly / 1000) * ORDERS_PER_1000_ELDERLY_PER_DAY * 10) / 10;
}

export interface RegionSummary {
  communities: number;
  tPop: number;
  elderly: number;
  elderlyShare: number;
  acrossWaterCommunities: number;
  acrossWaterElderly: number;
  ferryDependentCommunities: number;
  ferryDependentElderly: number;
}

export function summarize(world: GeoWorld, codes?: Iterable<string>): RegionSummary {
  const set = codes ? new Set(codes) : null;
  const list = world.communities.filter((c) => !set || set.has(c.code));
  const tPop = list.reduce((s, c) => s + c.tPop, 0);
  const elderly = list.reduce((s, c) => s + c.elderly, 0);
  const across = list.filter(isAcrossWater);
  const ferry = list.filter(isFerryDependent);
  return {
    communities: list.length,
    tPop,
    elderly,
    elderlyShare: tPop > 0 ? elderly / tPop : 0,
    acrossWaterCommunities: across.length,
    acrossWaterElderly: across.reduce((s, c) => s + c.elderly, 0),
    ferryDependentCommunities: ferry.length,
    ferryDependentElderly: ferry.reduce((s, c) => s + c.elderly, 0),
  };
}

/** 每一塊有居民的陸地的長者合計（依長者人數由高到低） */
export function landmassSummary(world: GeoWorld) {
  const map = new Map<string, { name: string; communities: number; elderly: number; tPop: number; hasHospital: boolean; roadConnected: boolean; center: LngLat }>();
  for (const c of world.communities) {
    const entry = map.get(c.landmassName) ?? { name: c.landmassName, communities: 0, elderly: 0, tPop: 0, hasHospital: false, roadConnected: world.land.find((l) => l.name === c.landmassName)?.roadConnected ?? false, center: c.center };
    entry.communities++;
    entry.elderly += c.elderly;
    entry.tPop += c.tPop;
    map.set(c.landmassName, entry);
  }
  for (const f of world.facilities) {
    if (f.kind !== "hospital") continue;
    const entry = map.get(f.landmassName);
    if (entry) entry.hasHospital = true;
  }
  return [...map.values()].sort((a, b) => b.elderly - a.elderly);
}

/** 長者比例的分級（地圖著色用）：5 級 */
export const ELDERLY_SHARE_BREAKS = [0.15, 0.2, 0.25, 0.3];

export function shareClass(share: number): number {
  let i = 0;
  while (i < ELDERLY_SHARE_BREAKS.length && share >= ELDERLY_SHARE_BREAKS[i]) i++;
  return i;
}

export const DRONE_MINUTES_NOTE = `無人機時間 = 航線距離 ÷ ${DRONE.cruiseKmh} 公里／小時 + 起降 ${DRONE.fixedMinutes} 分鐘`;
