// 定位：一個座標落在哪一區、哪個社區；一個地區裡有什麼。全部是空間疊置，沒有任何估計。
import type { MultiPolygon, Polygon } from "geojson";
import { bboxOfGeometry, distanceKm, pointInBBox, pointInRing } from "./geo";
import { isAcrossWater } from "./access";
import { landmassOf, PLACE_ALIASES } from "./intent";
import type { GeoWorld } from "./world";
import type { CommunityProfile, District, FacilityPoint, LngLat, Region, ServicePointCounts } from "../types";

export const REGION_LABEL: Record<Region, string> = { HK: "香港島", KLN: "九龍", NT: "新界" };

/** 點在不在多邊形裡（外環之內、任何洞之外） */
export function insideGeometry(pt: LngLat, geometry: Polygon | MultiPolygon): boolean {
  const polys = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  return polys.some((poly) => pointInRing(pt, poly[0] as LngLat[]) && !poly.slice(1).some((hole) => pointInRing(pt, hole as LngLat[])));
}

/** 點到一條環的最近距離（公里） */
function distanceToRingKm(pt: LngLat, ring: LngLat[]): number {
  let best = Infinity;
  for (let i = 0; i < ring.length - 1; i++) {
    const [ax, ay] = ring[i];
    const [bx, by] = ring[i + 1];
    const dx = bx - ax;
    const dy = by - ay;
    const len = dx * dx + dy * dy;
    const t = len > 0 ? Math.max(0, Math.min(1, ((pt[0] - ax) * dx + (pt[1] - ay) * dy) / len)) : 0;
    best = Math.min(best, distanceKm(pt, [ax + t * dx, ay + t * dy]));
  }
  return best;
}

function distanceToDistrictKm(pt: LngLat, d: District): number {
  const polys = d.geometry.type === "Polygon" ? [d.geometry.coordinates] : d.geometry.coordinates;
  let best = Infinity;
  for (const poly of polys) for (const ring of poly) best = Math.min(best, distanceToRingKm(pt, ring as LngLat[]));
  return best;
}

/**
 * 座標落在哪一區。界線簡化之後相鄰兩區之間有一條幾十公尺的縫，落在縫裡的點算給最近的區；
 * 離任何一區都超過 1 公里，就不算在香港境內。
 */
export function districtAt(districts: District[], pt: LngLat): District | null {
  let nearest: District | null = null;
  let nearestKm = Infinity;
  for (const d of districts) {
    if (pointInBBox(pt, bboxOfGeometry(d.geometry)) && insideGeometry(pt, d.geometry)) return d;
    const km = distanceToDistrictKm(pt, d);
    if (km < nearestKm) {
      nearestKm = km;
      nearest = d;
    }
  }
  return nearest && nearestKm <= 1 ? nearest : null;
}

export function districtsOf(districts: District[], region: Region): District[] {
  return districts.filter((d) => d.region === region);
}

/** 落在一區界線裡的東西（服務點、醫院都用這一個） */
export function pointsIn<T extends { lng: number; lat: number }>(items: T[], district: District): T[] {
  const box = bboxOfGeometry(district.geometry);
  return items.filter((item) => pointInBBox([item.lng, item.lat], box) && insideGeometry([item.lng, item.lat], district.geometry));
}

export function communitiesIn(world: GeoWorld, district: District): CommunityProfile[] {
  return pointsIn(world.communities.map((c) => ({ c, lng: c.center[0], lat: c.center[1] })), district).map((x) => x.c);
}

export interface Nearest<T> {
  item: T;
  km: number;
}

/** 清單裡離某一點最近的一個 */
export function nearestTo<T>(pt: LngLat, items: T[], at: (item: T) => LngLat): Nearest<T> | null {
  let best: Nearest<T> | null = null;
  for (const item of items) {
    const km = distanceKm(pt, at(item));
    if (!best || km < best.km) best = { item, km };
  }
  return best;
}

/** 只是陸地名、不適合當地名的名稱：遇到這種就改用離那一點最近的主要地名 */
const GENERIC_NAMES = new Set(["九龍與新界大陸", "香港島", "離島", "海上"]);

/** 給人看的地名：社區本來就有地名（堅尼地城、坪洲）就用它；只有陸地名的，用離這一點 5 公里內最近的主要地名，再沒有才用區名 */
export function placeNameOf(world: GeoWorld, community: CommunityProfile, pt: LngLat, fallback: string): string {
  if (community.displayName && !GENERIC_NAMES.has(community.displayName)) return community.displayName;
  const near = nearestTo(pt, world.places, (p) => [p.lng, p.lat]);
  return near && near.km <= 5 ? near.item.name : fallback;
}

/**
 * 一句話裡只提到一個地方（我在坪洲、我在南丫島、我在大埔、我在九龍）：回那個地方，畫面就能像選了地區一樣給答案。
 * 提到好幾個地方、或什麼都沒提到，回 null：整句交給代理。
 */
export function singlePlaceIn(text: string, districts: District[]): { place: string; landmass: string } | null {
  // 區名：認全名，也認去掉「區」字的簡稱（大埔、元朗）。南區、東區、北區去掉只剩一個字，容易誤中（「東涌」有「東」），只認全名；
  // 「離島」泛指所有的島，寫「離島的長者」是要代理看全部，不算選了離島區
  const district = districts.find((d) => {
    const short = d.name.replace(/區$/, "");
    return text.includes(d.name) || (short.length >= 2 && short !== "離島" && text.includes(short));
  });
  // 「長沙」是大嶼山的海灘，但「長沙灣」在深水埗：不拿它認地方
  const aliases = PLACE_ALIASES.filter((a) => a.landmass !== "*" && a.names.some((name) => name !== "長沙" && text.includes(name)));
  const landmasses = new Set(aliases.map((a) => a.landmass));
  if (landmasses.size > 1) return null;
  if (landmasses.size === 1) {
    const landmass = [...landmasses][0];
    const name = aliases.find((a) => a.landmass === landmass)!.names.filter((n) => n !== "長沙" && text.includes(n)).sort((a, b) => b.length - a.length)[0];
    // 九龍、新界、香港島是整片有道路的陸地：寫到就當作一個地方，有區名就用區名
    if (landmass === "九龍與新界大陸" || landmass === "香港島") return { place: district?.name ?? name, landmass: "" };
    return { place: name, landmass };
  }
  return district ? { place: district.name, landmass: "" } : null;
}

/** 整片的區域名，與只有行政意義的地名：出現在句子裡不代表使用者選了那個地方（「香港的長者」是要代理看全港） */
const REGION_NAMES = new Set(["香港", "九龍", "新九龍", "香港島", "港島", "新界", "離島", "大嶼山"]);

/**
 * 一句話裡提到的主要地名（中環、北角、將軍澳）：回它所在的地方。給選區與別名表都認不出來的市區地名用，
 * 這些地方有道路連到醫院，答案會是「這裡取藥，不用過海」加上區內的服務。第 0 級的「香港」與整片的區域名不算，認不到回 null
 */
export function majorPlaceIn(text: string, world: GeoWorld, districts: District[]): Omit<Located, "community"> | null {
  const hit = world.places
    .filter((p) => p.tier > 0 && !REGION_NAMES.has(p.name) && text.includes(p.name))
    .sort((a, b) => b.name.length - a.name.length || a.tier - b.tier || a.rank - b.rank)[0];
  if (!hit) return null;
  const found = locate(world, districts, [hit.lng, hit.lat]);
  return found ? { district: found.district, place: hit.name, landmass: found.landmass } : null;
}

/** 句子裡有沒有指明醫院（「以長洲醫院為據點」）：有就照使用者寫的規劃，不套示範句 */
export function namesHospital(text: string, world: GeoWorld): boolean {
  return world.facilities.some((f) => f.kind === "hospital" && f.nameTc.length >= 3 && text.includes(f.nameTc));
}

/** 把句子裡的醫院名遮掉（長洲醫院裡有「長洲」）：認地名的時候才不會把醫院當成一個多出來的地方 */
export function maskHospitals(text: string, world: GeoWorld): string {
  let out = text;
  for (const f of world.facilities) if (f.kind === "hospital" && f.nameTc.length >= 3) out = out.replaceAll(f.nameTc, "＿".repeat(f.nameTc.length));
  return out;
}

export interface PlaceWhere {
  place: string;
  landmass: string;
  district: string;
}

/** 從地名找出它在哪裡：認得十八區的區名、坪洲與東涌這種地方（引擎的別名表）、中環這種主要地名，以及社區自己的地名（沙田中）。認不到回 null */
export function whereFromPlace(place: string, world: GeoWorld, districts: District[]): PlaceWhere | null {
  if (districts.some((d) => d.name === place)) return { place, landmass: "", district: place };
  const land = world.land.find((l) => l.name === landmassOf(place));
  if (land) return { place, landmass: land.name, district: locate(world, districts, land.center)?.district.name ?? "" };
  const home = world.communities.find((c) => c.displayName === place);
  const found = majorPlaceIn(place, world, districts) ?? (home ? locate(world, districts, home.center) : null);
  return found ? { place, landmass: found.landmass, district: found.district.name } : null;
}

export type AskTarget = ({ kind: "place" } & PlaceWhere) | { kind: "prompt" };

/**
 * 第一屏送出的一句話該怎麼走：只提到一個地方（我在坪洲、我在大埔、我在中環）就當作選了那個地方，答案卡才講得出「你在哪裡」；
 * 提到好幾個地方、或講的是整體的需求（香港的長者、離島的長者），整句交給代理。
 */
export function askTarget(text: string, world: GeoWorld, districts: District[]): AskTarget {
  // 醫院的名字裡有地名（長洲醫院）：先遮掉再認地方
  const masked = maskHospitals(text, world);
  const single = singlePlaceIn(masked, districts);
  if (single) {
    const where = whereFromPlace(single.place, world, districts);
    if (where) return { kind: "place", ...where };
  }
  // singlePlaceIn 回 null 而句子裡有島：一定是提到好幾座島，交給代理
  const islands = PLACE_ALIASES.filter((a) => !NOT_AN_ISLAND.has(a.landmass) && a.names.some((n) => n !== "長沙" && masked.includes(n))).length;
  if (islands) return { kind: "prompt" };
  // 主要地名提到兩個以上就交給代理；一個地名是另一個的一部分時（中環與中環碼頭）只算一個
  const majors = world.places.filter((p) => p.tier > 0 && !REGION_NAMES.has(p.name) && masked.includes(p.name)).sort((a, b) => b.name.length - a.name.length);
  const distinct = majors.filter((p, i) => !majors.slice(0, i).some((q) => q.name.includes(p.name)));
  if (distinct.length !== 1) return { kind: "prompt" };
  const found = majorPlaceIn(masked, world, districts);
  return found ? { kind: "place", place: found.place, landmass: found.landmass, district: found.district.name } : { kind: "prompt" };
}

export interface Located {
  district: District;
  community: CommunityProfile;
  /** 給人看的地名（坪洲、北角） */
  place: string;
  landmass: string;
}

/** 一個座標落在哪一區、哪個社區、該叫什麼地名；不在香港境內回 null */
export function locate(world: GeoWorld, districts: District[], pt: LngLat): Located | null {
  const district = districtAt(districts, pt);
  if (!district) return null;
  const community =
    world.communities.find((c) => {
      const geometry = world.geometries.get(c.code);
      return geometry ? insideGeometry(pt, geometry) : false;
    }) ?? nearestTo(pt, world.communities, (c) => c.center)?.item;
  if (!community) return null;
  return { district, community, place: placeNameOf(world, community, pt, district.name), landmass: community.landmassName };
}

/** 一區裡叫得出名字的一塊陸地（坪洲、長洲、南丫島，或大嶼山的東涌、梅窩、大澳） */
export interface IslandPlace {
  landmass: string;
  /** 這塊陸地認得的地名 */
  names: string[];
  roadConnected: boolean;
  /** 這塊陸地上取藥一定要過海的社區數 */
  acrossWater: number;
  elderly: number;
}

const NOT_AN_ISLAND = new Set(["*", "九龍與新界大陸", "香港島"]);

/** 一區裡有名字的陸地：陸地的代表點落在這一區才算。離島區會得到坪洲、長洲、南丫島與大嶼山，市區一個都沒有 */
export function placesOfDistrict(world: GeoWorld, district: District): IslandPlace[] {
  const out: IslandPlace[] = [];
  for (const alias of PLACE_ALIASES) {
    if (NOT_AN_ISLAND.has(alias.landmass)) continue;
    const land = world.land.find((l) => l.name === alias.landmass);
    if (!land || !insideGeometry(land.center, district.geometry)) continue;
    const group = world.communities.filter((c) => c.landmassName === land.name);
    out.push({
      landmass: land.name,
      names: alias.names,
      roadConnected: land.roadConnected,
      acrossWater: group.filter((c) => isAcrossWater(c)).length,
      elderly: group.reduce((sum, c) => sum + c.elderly, 0),
    });
  }
  return out.sort((a, b) => b.elderly - a.elderly);
}

export interface DistrictSummary {
  district: District;
  /** 代表點落在這一區的社區。小合併組的界線跟區界不完全一樣（有的橫跨兩區），所以不拿它合計各區的人口 */
  communities: CommunityProfile[];
  servicePoints: ServicePointCounts;
  hospitals: FacilityPoint[];
  /** 這一區裡取藥一定要過海的社區 */
  acrossWater: CommunityProfile[];
  /** 這一區裡叫得出名字的陸地 */
  islands: IslandPlace[];
}

const EMPTY_COUNTS = (): ServicePointCounts => ({ elderlyCentres: 0, careHomes: 0, primaryClinics: 0, specialistClinics: 0, ferryPiers: 0, total: 0 });

/** 一區的空間疊置摘要：服務點、醫院，以及這一區裡需要跨海取藥的社區 */
export function describeDistrict(world: GeoWorld, district: District): DistrictSummary {
  const communities = communitiesIn(world, district);
  const points = pointsIn(world.servicePoints, district);
  const servicePoints = EMPTY_COUNTS();
  for (const p of points) {
    servicePoints.total += 1;
    if (p.category === "elderly-centre") servicePoints.elderlyCentres += 1;
    if (p.category === "care-home") servicePoints.careHomes += 1;
    if (p.category === "primary-clinic") servicePoints.primaryClinics += 1;
    if (p.category === "specialist-clinic") servicePoints.specialistClinics += 1;
    if (p.category === "ferry-pier") servicePoints.ferryPiers += 1;
  }
  return {
    district,
    communities,
    servicePoints,
    hospitals: pointsIn(world.facilities, district).filter((f) => f.kind === "hospital"),
    acrossWater: communities.filter((c) => isAcrossWater(c)),
    islands: placesOfDistrict(world, district),
  };
}

/** 全港取藥一定要過海、或出入要靠渡輪的社區所在陸地，依長者人數由多到少：給「也可以看看這些地方」的清單 */
export function islandPlaces(world: GeoWorld): IslandPlace[] {
  const names = new Set(PLACE_ALIASES.filter((a) => !NOT_AN_ISLAND.has(a.landmass)).map((a) => a.landmass));
  const out: IslandPlace[] = [];
  for (const name of names) {
    const land = world.land.find((l) => l.name === name);
    if (!land || land.roadConnected) continue;
    const group = world.communities.filter((c) => c.landmassName === name);
    const elderly = group.reduce((sum, c) => sum + c.elderly, 0);
    if (elderly === 0) continue;
    out.push({ landmass: name, names: PLACE_ALIASES.find((a) => a.landmass === name)!.names, roadConnected: false, acrossWater: group.filter((c) => isAcrossWater(c)).length, elderly });
  }
  return out.sort((a, b) => b.elderly - a.elderly);
}

/** 給人看的標籤：島就用島名；大的陸地（大嶼山）在後面列出最多三個地名：大嶼山（梅窩・東涌・愉景灣等） */
export function placeLabel(place: IslandPlace): string {
  const others = place.names.filter((name) => name !== place.landmass);
  return others.length <= 3 ? place.landmass : `${place.landmass}（${others.slice(0, 3).join("・")}等）`;
}
