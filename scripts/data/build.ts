// 資料前處理：下載官方開放資料，整理成前端與 Worker 共用的精簡 GeoJSON。
// 執行：npm run data（需要網路；原始檔快取在 .cache/，不入庫）
//
// 來源（都是公開資料，沒有任何個人資料）：
//   1. 2021 年人口普查（小規劃統計區小合併組的統計數字與界線）
//      CSDI censtatd_rcd_1635933193720_58660，政府統計處
//   2. 醫院管理局轄下醫院／機構目錄
//      CSDI fhb_rcd_1637028364270_14638
//   3. 香港陸地界線
//      OpenStreetMap 的天然海岸線（natural=coastline；© OpenStreetMap contributors，ODbL）。
//      行政界線 relation 913110 只有 1684 個節點，太粗，港灣內會差幾百公尺，所以不用它。
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { simplify } from "@turf/simplify";
import polygonClipping from "polygon-clipping";
import type { Feature, FeatureCollection, MultiLineString, MultiPolygon, Polygon, Position } from "geojson";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const CACHE = join(ROOT, ".cache");
const OUT = join(ROOT, "public", "data");
const UA = "SkyMeds-data-build/1.0 (CSDI Awards 2026 entry; contact via GitHub calpa/skymeds)";

const SOURCES = {
  stpug: "https://portal.csdi.gov.hk/csdi-webpage/file-api?dataset_id=censtatd_rcd_1635933193720_58660&format=geojson&layer_name=STPUG_21C",
  hospitals: "https://portal.csdi.gov.hk/csdi-webpage/file-api?dataset_id=fhb_rcd_1637028364270_14638&format=geojson&layer_name=HOSPITAL",
  elderlyCentres: "https://portal.csdi.gov.hk/csdi-webpage/file-api?dataset_id=swd_rcd_1629267205235_34036&format=geojson&layer_name=NEC",
  careHomes: "https://portal.csdi.gov.hk/csdi-webpage/file-api?dataset_id=swd_rcd_1633511356628_23572&format=geojson&layer_name=BIRCHE",
  primaryClinics: "https://portal.csdi.gov.hk/csdi-webpage/file-api?dataset_id=fhb_rcd_1637056228502_23233&format=geojson&layer_name=geotagging",
  specialistClinics: "https://portal.csdi.gov.hk/csdi-webpage/file-api?dataset_id=fhb_rcd_1637120936400_35338&format=geojson&layer_name=SOCLINIC",
  ferryStops: "https://portal.csdi.gov.hk/csdi-webpage/file-api?dataset_id=td_rcd_1671692797539_19916&format=geojson&layer_name=STOP_FERRY",
  // 渡輪碼頭的 CSDI 點位只有 STOP_ID；名稱與航線從運輸署 data.gov.hk 的路線費用 GeoJSON 對照
  ferryRoutes: "https://static.data.gov.hk/td/routes-fares-geojson/JSON_FERRY.json",
  // 民政事務總署的地方行政區分界（十八區）：使用者在哪一區、瀏覽器定位對到地區，都靠這一份的界線
  districts: "https://portal.csdi.gov.hk/csdi-webpage/file-api?dataset_id=had_rcd_1634523272907_75218&format=geojson&layer_name=DCD",
};
const DISTRICT_SOURCE = { id: "districts", label: "地方行政區分界（十八區）", provider: "民政事務總署（經 CSDI）", dataset: "had_rcd_1634523272907_75218" };

// Overpass 的鏡像站，依序嘗試（2026-11-30 實測：overpass-api.de 回 406、kumi 連不上，mail.ru 可用）
const OVERPASS = [
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
];
const COASTLINE_BBOX = [22.13, 113.82, 22.58, 114.45].join(",");
const OVERPASS_QUERY = `[out:json][timeout:240];way['natural'='coastline'](${COASTLINE_BBOX});out geom;`;
// 陸地多邊形最後裁切的範圍（比海岸線的查詢範圍大一點，避免切到岸邊）
const CLIP_BOX = { west: 113.8, south: 22.1, east: 114.53, north: 22.6 };

async function fetchCached(name: string, url: string, post?: string): Promise<string> {
  await mkdir(CACHE, { recursive: true });
  const file = join(CACHE, name);
  const cached = await readFile(file, "utf8").catch(() => null);
  if (cached) return cached;
  let lastError = "";
  for (const endpoint of post ? OVERPASS : [url]) {
    try {
      const res = await fetch(post ? endpoint : url, {
        method: post ? "POST" : "GET",
        headers: { "User-Agent": UA, Accept: "application/json" },
        body: post ? "data=" + encodeURIComponent(post) : undefined,
        signal: AbortSignal.timeout(300_000),
      });
      if (!res.ok) {
        lastError = `${res.status} ${res.statusText}`;
        continue;
      }
      const text = await res.text();
      JSON.parse(text);
      await writeFile(file, text);
      console.log(`  下載 ${name}：${(text.length / 1024 / 1024).toFixed(1)} MB（${post ? endpoint : "CSDI"}）`);
      return text;
    } catch (error) {
      lastError = String(error);
    }
  }
  throw new Error(`${name} 下載失敗：${lastError}`);
}

type Ring = Position[];
type Props = Record<string, unknown>;

function roundRing(ring: Ring, digits = 5): Ring {
  const p = 10 ** digits;
  const out: Ring = [];
  for (const [lng, lat] of ring) {
    const last = out[out.length - 1];
    const pt: Position = [Math.round(lng * p) / p, Math.round(lat * p) / p];
    if (!last || last[0] !== pt[0] || last[1] !== pt[1]) out.push(pt);
  }
  // GeoJSON 的環要頭尾相接（同一點）：本來就封口的保留，沒封口的補回第一點
  if (out.length > 2 && (out[0][0] !== out[out.length - 1][0] || out[0][1] !== out[out.length - 1][1])) out.push(out[0]);
  return out;
}

function roundGeometry(geometry: Polygon | MultiPolygon, digits = 5): Polygon | MultiPolygon {
  const roundPoly = (poly: Position[][]) => poly.map((ring) => roundRing(ring, digits));
  return geometry.type === "Polygon"
    ? { type: "Polygon", coordinates: roundPoly(geometry.coordinates) }
    : { type: "MultiPolygon", coordinates: geometry.coordinates.map(roundPoly) };
}

export function simplifyFeature(feature: Feature<Polygon | MultiPolygon, Props>, tolerance: number) {
  return simplify(feature as Feature<Polygon | MultiPolygon>, { tolerance, highQuality: true, mutate: false }) as Feature<
    Polygon | MultiPolygon,
    Props
  >;
}

/** 2021 年人口普查：小規劃統計區小合併組（STPUG）的界線與年齡結構 */
async function buildStpug() {
  const raw = JSON.parse(await fetchCached("stpug.geojson", SOURCES.stpug)) as FeatureCollection<Polygon | MultiPolygon, Props>;
  const features: Feature<Polygon | MultiPolygon, Props>[] = [];
  let total = 0;
  let elderly = 0;
  for (const f of raw.features) {
    const p = f.properties ?? {};
    const props: Props = {
      code: String(p.stpug),
      name: p.stpug_chi ?? p.stpug_eng ?? String(p.stpug),
      tPop: Number(p.t_pop) || 0,
      elderly: Number(p.age_5) || 0,
      age15: Number(p.age_1) || 0,
      age1524: Number(p.age_2) || 0,
      age2544: Number(p.age_3) || 0,
      age4564: Number(p.age_4) || 0,
      medianAge: Number(p.t_ma) || 0,
    };
    total += props.tPop as number;
    elderly += props.elderly as number;
    const geometry = roundGeometry(simplifyFeature({ ...f, properties: {} }, 0.00035).geometry);
    features.push({ type: "Feature", id: props.code, properties: props, geometry });
  }
  const fc: FeatureCollection = { type: "FeatureCollection", features };
  await writeFile(join(OUT, "stpug.geojson"), JSON.stringify(fc));
  console.log(`  stpug：${features.length} 個小合併組｜人口 ${total}｜65 歲及以上 ${elderly}（${((elderly / total) * 100).toFixed(1)}%）`);
  return { count: features.length, total, elderly };
}

/** 醫院管理局轄下醫院與機構（點） */
async function buildHospitals() {
  const raw = JSON.parse(await fetchCached("hospitals.geojson", SOURCES.hospitals)) as FeatureCollection<
    { type: "Point"; coordinates: Position },
    Props
  >;
  const features = raw.features.map((f, i) => {
    const p = f.properties ?? {};
    const nameTc = String(p.NameTC ?? "");
    const code = `H${String(p.OBJECTID ?? i + 1).padStart(2, "0")}`;
    return {
      type: "Feature" as const,
      id: code,
      properties: {
        code,
        nameTc,
        nameEn: String(p.NameEN ?? ""),
        addressTc: String(p.AddressTC ?? ""),
        clusterTc: String(p.ClusterTC ?? ""),
        clusterEn: String(p.ClusterEN ?? ""),
        // 名稱含「醫院」的算醫院，其餘是診所、健康中心等機構
        kind: /醫院|Hospital/.test(`${nameTc} ${p.NameEN ?? ""}`) ? "hospital" : "institution",
        updated: String(p.LastUpdate ?? ""),
        // 適合當配送據點的醫院：急性或綜合醫院；兒童、精神科、復康、護養、寧養、眼科等專科醫院不算（依名稱判斷）
        hubEligible: !/兒童|復康|護養|寧養|眼科|輸血|牙科|中醫|療養|青山醫院|葵涌醫院|小欖醫院|黃竹坑醫院|大埔醫院|沙田醫院|靈實醫院|馮堯敬/.test(nameTc),
      },
      geometry: {
        type: "Point" as const,
        coordinates: [Number(p.Longitude) || f.geometry.coordinates[0], Number(p.Latitude) || f.geometry.coordinates[1]],
      },
    };
  });
  await writeFile(join(OUT, "hospitals.geojson"), JSON.stringify({ type: "FeatureCollection", features }));
  const hospitals = features.filter((f) => f.properties.kind === "hospital").length;
  console.log(`  醫管局機構：${features.length} 間（醫院 ${hospitals}、其他機構 ${features.length - hospitals}）`);
  return features.length;
}
/** 民政事務總署的地方行政區分界（十八區）：使用者在哪一區、瀏覽器定位對到地區，都靠這一份的界線 */
async function buildDistricts() {
  const raw = JSON.parse(await fetchCached("districts.geojson", SOURCES.districts)) as FeatureCollection<Polygon | MultiPolygon, Props>;
  // 依 AREA_ID（A 到 T）排：這是政府的慣用順序（中西區、灣仔區、東區、南區、油尖旺區……）
  const features = raw.features
    .map((f) => {
      const p = f.properties ?? {};
      const props: Props = { code: String(p.AREA_CODE ?? ""), name: String(p.NAME_TC ?? ""), en: String(p.NAME_EN ?? ""), region: String(p.REGION ?? "") };
      const geometry = roundGeometry(simplifyFeature({ ...f, properties: {} }, 0.0004).geometry);
      return { order: String(p.AREA_ID ?? ""), feature: { type: "Feature" as const, id: props.code as string, properties: props, geometry } };
    })
    .sort((a, b) => a.order.localeCompare(b.order))
    .map((x) => x.feature);
  if (features.length !== 18) throw new Error(`地方行政區分界應該有 18 區，下載到 ${features.length} 區`);
  await writeFile(join(OUT, "districts.geojson"), JSON.stringify({ type: "FeatureCollection", features }));
  // 只重建這一份的時候，meta.json 既有的來源清單也要補上它
  const metaFile = join(OUT, "meta.json");
  const meta = JSON.parse(await readFile(metaFile, "utf8")) as { sources?: { id?: string }[]; counts?: Record<string, number> };
  meta.sources = [...(meta.sources ?? []).filter((s) => s.id !== "districts"), DISTRICT_SOURCE];
  meta.counts = { ...(meta.counts ?? {}), districts: features.length };
  await writeFile(metaFile, JSON.stringify(meta, null, 1));
  const points = features.reduce((n, f) => n + (f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates).reduce((m, poly) => m + poly.reduce((k, ring) => k + ring.length, 0), 0), 0);
  console.log(`  地方行政區分界：${features.length} 區、${points} 個節點`);
  return features.length;
}


/**
 * 與配送決策直接相關的五類政府服務點，整理成同一份 GeoJSON：
 * 長者鄰舍中心、安老院、家庭醫學／普通科門診、專科門診、渡輪碼頭。
 * 第一版先用於地圖與資料透明度；之後可以把長者中心與安老院進一步變成配送落點候選。
 */
async function buildServicePoints() {
  type PointGeometry = { type: "Point"; coordinates: Position };
  type RawPoint = FeatureCollection<PointGeometry, Props>;
  const features: Feature<PointGeometry, Props>[] = [];
  const add = (raw: RawPoint, category: string, categoryTc: string, mapProps: (p: Props) => Props) => {
    for (const f of raw.features) {
      const p = f.properties ?? {};
      const mapped = mapProps(p);
      const nameTc = String(mapped.nameTc ?? "");
      if (!nameTc) continue;
      features.push({
        type: "Feature",
        id: `${category}-${String(p.OBJECTID ?? features.length + 1)}`,
        properties: { category, categoryTc, ...mapped },
        geometry: f.geometry,
      });
    }
  };

  const nec = JSON.parse(await fetchCached("elderly-centres.geojson", SOURCES.elderlyCentres)) as RawPoint;
  add(nec, "elderly-centre", "長者鄰舍中心", (p) => ({
    nameTc: String(p.NameTC ?? ""), nameEn: String(p.NameEN ?? ""), addressTc: String(p.AddressTC ?? ""), districtTc: String(p.DistrictTC ?? ""),
    detail: String(p.NameofOrganisationTC ?? ""), updated: String(p.LastUpdate ?? ""),
  }));

  const rche = JSON.parse(await fetchCached("care-homes.geojson", SOURCES.careHomes)) as RawPoint;
  add(rche, "care-home", "安老院", (p) => ({
    nameTc: String(p.NameTC ?? ""), nameEn: String(p.NameEN ?? ""), addressTc: String(p.AddressTC ?? ""), districtTc: String(p.DistrictTC ?? ""),
    detail: `牌照 ${String(p.LORCHEnumTC ?? "")}`, updated: String(p.LastUpdate ?? ""),
  }));

  const primary = JSON.parse(await fetchCached("primary-clinics.geojson", SOURCES.primaryClinics)) as RawPoint;
  add(primary, "primary-clinic", "家庭醫學／普通科門診", (p) => ({
    nameTc: String(p.facility_tc ?? ""), nameEn: String(p.facility_en ?? ""), addressTc: "", districtTc: "",
    detail: `基層醫療服務點（${String(p.fin_yr ?? "")}）`, updated: String(p.fin_yr ?? ""),
  }));

  const specialist = JSON.parse(await fetchCached("specialist-clinics.geojson", SOURCES.specialistClinics)) as RawPoint;
  add(specialist, "specialist-clinic", "專科門診診所", (p) => ({
    nameTc: String(p.NameTC ?? ""), nameEn: String(p.NameEN ?? ""), addressTc: String(p.AddressTC ?? ""), districtTc: String(p.ClusterTC ?? ""),
    detail: String(p.ClusterTC ?? ""), updated: String(p.LastUpdate ?? ""),
  }));

  const stops = JSON.parse(await fetchCached("ferry-stops.geojson", SOURCES.ferryStops)) as RawPoint;
  const routes = JSON.parse(await fetchCached("ferry-routes.json", SOURCES.ferryRoutes)) as RawPoint;
  const ferryNames = new Map<number, { nameTc: string; nameEn: string; routes: Set<string> }>();
  for (const f of routes.features) {
    const p = f.properties ?? {};
    const id = Number(p.stopId);
    if (!Number.isFinite(id)) continue;
    const item = ferryNames.get(id) ?? { nameTc: String(p.stopNameC ?? ""), nameEn: String(p.stopNameE ?? ""), routes: new Set<string>() };
    if (p.routeNameC) item.routes.add(String(p.routeNameC));
    ferryNames.set(id, item);
  }
  for (const f of stops.features) {
    const p = f.properties ?? {};
    const id = Number(p.STOP_ID);
    const named = ferryNames.get(id);
    if (!Number.isFinite(id)) continue;
    // 官方點位全部保留：少数 STOP_ID 對照不到現行航線（可能停用或路線資料缺漏），名稱退回編號並在 detail 標明
    features.push({
      type: "Feature",
      id: `ferry-pier-${id}`,
      properties: {
        category: "ferry-pier",
        categoryTc: "渡輪碼頭",
        nameTc: named?.nameTc ?? `渡輪碼頭 ${id}`,
        nameEn: named?.nameEn ?? `Ferry pier ${id}`,
        addressTc: "",
        districtTc: "",
        detail: named ? [...named.routes].slice(0, 3).join("、") : "未對照到現行航線",
        updated: String(p.LAST_UPDATE_DATE ?? ""),
      },
      geometry: f.geometry,
    });
  }

  await writeFile(join(OUT, "service-points.geojson"), JSON.stringify({ type: "FeatureCollection", features }));
  const count = (category: string) => features.filter((f) => f.properties?.category === category).length;
  const counts = {
    elderlyCentres: count("elderly-centre"),
    careHomes: count("care-home"),
    primaryClinics: count("primary-clinic"),
    specialistClinics: count("specialist-clinic"),
    ferryPiers: count("ferry-pier"),
    servicePoints: features.length,
  };
  console.log(`  服務點：${features.length} 個（長者中心 ${counts.elderlyCentres}、安老院 ${counts.careHomes}、家庭醫學 ${counts.primaryClinics}、專科 ${counts.specialistClinics}、渡輪碼頭 ${counts.ferryPiers}）`);
  return counts;
}

/**
 * 把海岸線的各段組成閉合的環。
 * 每一條 way 是一段座標；用端點相接把它們串起來，頭尾接上就是一個環（一座島，或接到範圍外而直接封口的大陸）。
 */
export function assembleRings(ways: Ring[]): Ring[] {
  const chains: Ring[] = ways.map((w) => w.slice());
  const rings: Ring[] = [];
  const key = (pt: Position) => `${pt[0].toFixed(7)},${pt[1].toFixed(7)}`;
  const ends = new Map<string, number[]>();
  const addTo = (k: string, i: number) => ends.set(k, [...(ends.get(k) ?? []), i]);
  const dead = new Set<number>();
  const forget = (i: number) => {
    const c = chains[i];
    for (const k of [key(c[0]), key(c[c.length - 1])]) ends.set(k, (ends.get(k) ?? []).filter((x) => x !== i));
  };
  chains.forEach((c, i) => {
    addTo(key(c[0]), i);
    addTo(key(c[c.length - 1]), i);
  });
  for (let pass = 0; pass < 500_000; pass++) {
    const i = chains.findIndex((c, idx) => !dead.has(idx) && key(c[0]) !== key(c[c.length - 1]));
    if (i < 0) break;
    const isOpen = (idx: number) => !dead.has(idx) && key(chains[idx][0]) !== key(chains[idx][chains[idx].length - 1]);
    // 先看鏈的尾端能不能接，不能就反過來從頭接；兩端都接不了就直接封口
    const tailCandidates = () => (ends.get(key(chains[i][chains[i].length - 1])) ?? []).filter((x) => x !== i && !dead.has(x));
    const headCandidates = () => (ends.get(key(chains[i][0])) ?? []).filter((x) => x !== i && !dead.has(x));
    let candidates = tailCandidates();
    if (candidates.length === 0 && headCandidates().length > 0) {
      forget(i);
      chains[i] = chains[i].slice().reverse();
      addTo(key(chains[i][0]), i);
      addTo(key(chains[i][chains[i].length - 1]), i);
      candidates = tailCandidates();
    }
    // 優先接「接起來會變成開放鏈」的，不然就挑第一個
    const j = candidates.find((x) => isOpen(x)) ?? candidates[0];
    if (j === undefined) {
      chains[i].push(chains[i][0]);
      rings.push(chains[i]);
      forget(i);
      dead.add(i);
      continue;
    }
    const other = chains[j];
    const tailKey = key(chains[i][chains[i].length - 1]);
    const reversed = key(other[other.length - 1]) === tailKey;
    const merged = chains[i].concat(reversed ? other.slice().reverse() : other, []);
    forget(j);
    dead.add(j);
    forget(i);
    chains[i] = merged;
    addTo(key(merged[0]), i);
    addTo(key(merged[merged.length - 1]), i);
    if (key(merged[0]) === key(merged[merged.length - 1])) {
      rings.push(merged);
      forget(i);
      dead.add(i);
    }
  }
  // 本來就首尾相接的 way（多數的小島）沒有經過上面的合併，在這裡一併回傳
  for (let i = 0; i < chains.length; i++) if (!dead.has(i)) rings.push(chains[i]);
  return rings;
}

/** Sutherland–Hodgman：把多邊形裁到矩形範圍內 */
export function clipRing(ring: Ring, box: typeof CLIP_BOX): Ring | null {
  const edges: { axis: 0 | 1; value: number; keep: (v: number) => boolean }[] = [
    { axis: 0, value: box.west, keep: (v) => v >= box.west },
    { axis: 0, value: box.east, keep: (v) => v <= box.east },
    { axis: 1, value: box.south, keep: (v) => v >= box.south },
    { axis: 1, value: box.north, keep: (v) => v <= box.north },
  ];
  let poly: Ring = ring.slice();
  if (poly[0][0] !== poly[poly.length - 1][0] || poly[0][1] !== poly[poly.length - 1][1]) poly.push(poly[0]);
  for (const edge of edges) {
    const out: Ring = [];
    for (let i = 0; i < poly.length - 1; i++) {
      const cur = poly[i];
      const nxt = poly[i + 1];
      const curIn = edge.keep(cur[edge.axis]);
      const nxtIn = edge.keep(nxt[edge.axis]);
      if (curIn) out.push(cur);
      if (curIn !== nxtIn) {
        const t = (edge.value - cur[edge.axis]) / (nxt[edge.axis] - cur[edge.axis]);
        out.push(edge.axis === 0 ? [edge.value, cur[1] + t * (nxt[1] - cur[1])] : [cur[0] + t * (nxt[0] - cur[0]), edge.value]);
      }
    }
    if (out.length > 0) out.push(out[0]);
    poly = out;
    if (poly.length < 4) return null;
  }
  return poly.length >= 4 ? poly : null;
}

function ringAreaM2(ring: Ring): number {
  // 在緯度 22.35 度附近的等距投影（公尺）上算鞋帶面積
  let area = 0;
  for (let i = 0; i < ring.length - 1; i++) area += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  return Math.abs((area / 2) * (111_320 * 110_540) * Math.cos((22.35 * Math.PI) / 180));
}

function pointInRing(pt: Position, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** 香港境內的範圍：人口普查小合併組的聯集（涵蓋全香港的陸地與海域）。陸地資料都用它裁切，深圳的岸才不會混進來。 */
let coverCache: Position[][][] | null = null;

async function territoryCover(): Promise<Position[][][]> {
  if (coverCache) return coverCache;
  const territory = JSON.parse(await readFile(join(OUT, "stpug.geojson"), "utf8")) as FeatureCollection<Polygon | MultiPolygon, Props>;
  const [first, ...rest] = territory.features.map((f) => f.geometry.coordinates);
  coverCache = polygonClipping.union(first, ...rest);
  return coverCache;
}

/** 用幾個已知地點替每塊陸地命名（大的排前面，一塊陸地取第一個命中的名稱） */
/** 有道路（橋或隧道）與其他主要陸地相連的陸地：這些陸地之間的配送不需要過海 */
const ROAD_CONNECTED = new Set(["九龍與新界大陸", "香港島", "大嶼山", "青衣", "赤鱲角", "鴨脷洲", "馬灣"]);
const LANDMARKS: [string, number, number][] = [
  ["九龍與新界大陸", 114.1722, 22.3193],
  ["香港島", 114.191, 22.2535],
  ["大嶼山", 113.9441, 22.2714],
  ["長洲", 114.0296, 22.2096],
  ["鴨脷洲", 114.1545, 22.2399],
  ["馬灣", 114.0596, 22.3521],
  ["南丫島", 114.12, 22.23],
  ["坪洲", 114.0443, 22.2859],
  ["赤鱲角", 113.9184, 22.3125],
  ["青衣", 114.0972, 22.3485],
  ["昂船洲", 114.1383, 22.3219],
  ["喜靈洲", 114.041, 22.2499],
  ["東龍洲", 114.2895, 22.2483],
  ["蒲台島", 114.2578, 22.1569],
  ["交椅洲", 113.93, 22.286],
  ["索罟群島", 113.9132, 22.1722],
  ["果洲群島", 114.3503, 22.2568],
  ["糧船灣", 114.3545, 22.3588],
  ["橋咀洲", 114.2944, 22.3643],
  ["滘西洲", 114.3126, 22.3615],
];

async function buildLand() {
  const raw = JSON.parse(await fetchCached("hk-coastline.json", "", OVERPASS_QUERY)) as {
    elements: { type: string; id: number; geometry?: unknown[] }[];
  };
  const ways = raw.elements.filter((e) => e.type === "way" && Array.isArray(e.geometry));
  if (ways.length < 100) throw new Error(`海岸線資料不完整：只有 ${ways.length} 段`);
  // out geom 的節點是 { lat, lon } 物件，範圍外的節點沒有座標：在斷點處把 way 切成一段一段
  const toPosition = (pt: unknown): Position | null => {
    const lat = Array.isArray(pt) ? pt[1] : (pt as { lat?: unknown } | null)?.lat;
    const lon = Array.isArray(pt) ? pt[0] : (pt as { lon?: unknown } | null)?.lon;
    return typeof lat === "number" && typeof lon === "number" ? [lon, lat] : null;
  };
  const segments: Ring[] = [];
  for (const w of ways) {
    let current: Ring = [];
    for (const raw of w.geometry as unknown[]) {
      const pt = toPosition(raw);
      if (!pt) {
        if (current.length >= 2) segments.push(current);
        current = [];
        continue;
      }
      current.push(pt);
    }
    if (current.length >= 2) segments.push(current);
  }
  if (segments.length === 0) throw new Error("海岸線資料裡沒有可用的座標（格式可能變了）");
  console.log(`  OSM 海岸線：${ways.length} 段（切開後 ${segments.length} 段），${segments.reduce((n, s) => n + s.length, 0)} 個節點`);
  const rings = assembleRings(segments);
  // 小於 1.5 公頃的礁石不保留（航道分析用不到，還會拖慢運算）
  const polygons: Feature<Polygon, Props>[] = [];
  for (const ring of rings) {
    if (ring.length < 4) continue;
    const clipped = clipRing(ring, CLIP_BOX);
    if (!clipped) continue;
    const simplified = simplifyFeature({ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [clipped] } }, 0.00025);
    const r = roundRing(simplified.geometry.coordinates[0]);
    if (r.length < 4) continue;
    const m2 = ringAreaM2([...r, r[0]]);
    if (m2 < 15_000) continue;
    // 面心的候選：取多邊形頂點的平均（細長的島也夠用）；命中地點名稱才用來命名
    const center: Position = [r.reduce((s, p) => s + p[0], 0) / r.length, r.reduce((s, p) => s + p[1], 0) / r.length];
    const hit = LANDMARKS.find(([, lng, lat]) => pointInRing([lng, lat], r));
    polygons.push({
      type: "Feature",
      properties: { name: hit ? hit[0] : "離島", road: ROAD_CONNECTED.has(hit?.[0] ?? ""), areaKm2: Math.round(m2 / 10_000) / 100, center },
      geometry: { type: "Polygon", coordinates: [r] },
    });
  }
  // 只留香港境內的陸地。海岸線的查詢範圍把深圳的岸也包進來，裁切邊緣是一條直線，看起來像假海岸；
  // 用人口普查小合併組的範圍（涵蓋全香港的陸地與海域）裁掉範圍外的部分，界線就是真正的邊境與海岸線。
  // 一塊陸地若被裁成幾個多邊形，各自成為一個 Feature（引擎與地圖都只讀單環的 Polygon），面積寫總和。
  const cover = await territoryCover();
  const land: Feature<Polygon, Props>[] = [];
  for (const p of polygons) {
    const parts = polygonClipping.intersection(p.geometry.coordinates, cover);
    if (parts.length === 0) continue;
    for (const coordinates of parts) {
      // 裁切出來的頂點又多又長（小數點十幾位）：再簡化一次、降到 5 位小數，檔案才不會暴增；面積各自算
      const simplified = simplifyFeature({ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates } }, 0.0003) as Feature<Polygon>;
      const ring = roundRing(simplified.geometry.coordinates[0]);
      if (ring.length < 4) continue;
      const m2 = ringAreaM2([...ring, ring[0]]);
      if (m2 < 15_000) continue;
      land.push({ type: "Feature", properties: { ...(p.properties as Props), areaKm2: Math.round(m2 / 10_000) / 100 }, geometry: { type: "Polygon", coordinates: [ring] } });
    }
  }
  console.log(`  陸地裁到香港境內：${polygons.length} 塊 → ${land.length} 個多邊形`);
  land.sort((a, b) => (b.properties.areaKm2 as number) - (a.properties.areaKm2 as number));
  land.forEach((p, i) => {
    p.id = `L${String(i + 1).padStart(2, "0")}`;
    p.properties.code = p.id;
  });
  await writeFile(join(OUT, "land.geojson"), JSON.stringify({ type: "FeatureCollection", features: land }));
  console.log(`  陸地：${rings.length} 個環 → 保留 ${land.length} 個多邊形｜前五大：${land.slice(0, 5).map((p) => `${p.properties.name} ${p.properties.areaKm2}km²`).join("、")}`);
  return land.length;
}

/**
 * 底圖用的週邊陸地（深圳、東莞、珠海、澳門一帶，粗略即可，不參與任何計算）：
 * 手機縮到看得到全港時，畫面北邊是廣東的陸地；只有香港的海岸線的話，裁切邊緣會看起來像一條直直的假海岸。
 */
const FAR_BOX = { west: 113.35, south: 21.98, east: 114.95, north: 22.98 };
const FAR_QUERY = `[out:json][timeout:300];way['natural'='coastline'](${[FAR_BOX.south, FAR_BOX.west, FAR_BOX.north, FAR_BOX.east].join(",")});out geom;`;

type Box = typeof FAR_BOX;

/** 沿著方形邊界逆時針走的位置：下邊 0 到 1、右邊 1 到 2、上邊 2 到 3、左邊 3 到 4。逆時針走的時候內側一直在左手邊。 */
function perimeterT(p: Position, box: Box): number {
  const d = [Math.abs(p[1] - box.south), Math.abs(p[0] - box.east), Math.abs(p[1] - box.north), Math.abs(p[0] - box.west)];
  const edge = d.indexOf(Math.min(...d));
  const u = [(p[0] - box.west) / (box.east - box.west), (p[1] - box.south) / (box.north - box.south), (box.east - p[0]) / (box.east - box.west), (box.north - p[1]) / (box.north - box.south)][edge];
  return edge + Math.min(1, Math.max(0, u));
}

/** 把開放的鏈裁進方形範圍：進出邊界時補上交點，所以每一段的頭尾都落在邊界上 */
function clipRuns(line: Ring, box: Box): Ring[] {
  const inside = (p: Position) => p[0] >= box.west && p[0] <= box.east && p[1] >= box.south && p[1] <= box.north;
  // Liang–Barsky：a 在內、b 在外取離開的交點；a 在外、b 在內取進入的交點
  const crossing = (a: Position, b: Position, entering: boolean): Position => {
    let t0 = 0;
    let t1 = 1;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const clip = (p: number, q: number) => {
      if (p === 0) return;
      const r = q / p;
      if (p < 0) t0 = Math.max(t0, r);
      else t1 = Math.min(t1, r);
    };
    clip(-dx, a[0] - box.west);
    clip(dx, box.east - a[0]);
    clip(-dy, a[1] - box.south);
    clip(dy, box.north - a[1]);
    const t = entering ? t0 : t1;
    return [a[0] + t * dx, a[1] + t * dy];
  };
  const runs: Ring[] = [];
  let run: Ring = [];
  let prev: Position | null = null;
  for (const p of line) {
    if (prev) {
      const prevIn = inside(prev);
      const pIn = inside(p);
      if (prevIn && pIn) run.push(p);
      else if (prevIn && !pIn) {
        run.push(crossing(prev, p, false));
        runs.push(run);
        run = [];
      } else if (!prevIn && pIn) run = [crossing(prev, p, true), p];
    } else if (inside(p)) run.push(p);
    prev = p;
  }
  if (run.length >= 2) runs.push(run);
  return runs.filter((r) => r.length >= 2);
}

/**
 * 把一段有方向的海岸線（陸地在左手邊）沿著方形邊界逆時針繞回起點，圍出陸地。
 * 大陸的海岸線在範圍裡圍不成環（兩端伸出範圍外），這樣接起來，深圳灣、大鵬灣這些海灣會自然留下來。
 */
function closeAlongBoundary(run: Ring, box: Box): Ring {
  const start = run[0];
  const tStart = perimeterT(start, box);
  const tEnd = perimeterT(run[run.length - 1], box);
  const corners: Position[] = [
    [box.east, box.south],
    [box.east, box.north],
    [box.west, box.north],
    [box.west, box.south],
  ];
  const path: Position[] = [];
  const stop = tEnd < tStart ? tStart : tStart + 4;
  for (let k = Math.ceil(tEnd + 1e-9); k < stop - 1e-9; k++) path.push(corners[(k - 1) % 4]);
  return [...run, ...path, start];
}

/** 照 OpenStreetMap 的方向把海岸線接成鏈（接的時候只反轉別人、不反轉自己，陸地才會一直在左手邊） */
function directedChains(segments: Ring[]): Ring[] {
  const key = (p: Position) => `${p[0]},${p[1]}`;
  const rest = segments.filter((s) => s.length >= 2);
  const chains: Ring[] = [];
  while (rest.length > 0) {
    let chain = rest.pop() as Ring;
    for (let grew = true; grew; ) {
      grew = false;
      const head = key(chain[0]);
      const tail = key(chain[chain.length - 1]);
      let i = rest.findIndex((s) => key(s[0]) === tail);
      if (i < 0) i = rest.findIndex((s) => key(s[s.length - 1]) === tail);
      if (i >= 0) {
        const s = rest.splice(i, 1)[0];
        chain = chain.concat(key(s[0]) === tail ? s : s.slice().reverse());
        grew = true;
        continue;
      }
      i = rest.findIndex((s) => key(s[s.length - 1]) === head);
      if (i < 0) i = rest.findIndex((s) => key(s[0]) === head);
      if (i >= 0) {
        const s = rest.splice(i, 1)[0];
        chain = (key(s[s.length - 1]) === head ? s : s.slice().reverse()).concat(chain);
        grew = true;
      }
    }
    chains.push(chain);
  }
  return chains;
}

async function buildLandFar() {
  const raw = JSON.parse(await fetchCached("hk-coastline-far.json", "", FAR_QUERY)) as {
    elements: { type: string; geometry?: unknown[] }[];
  };
  const segments: Ring[] = [];
  for (const w of raw.elements) {
    if (w.type !== "way" || !Array.isArray(w.geometry)) continue;
    const line: Ring = [];
    for (const g of w.geometry as { lat?: unknown; lon?: unknown }[]) {
      if (typeof g?.lat === "number" && typeof g?.lon === "number") line.push([g.lon, g.lat]);
    }
    if (line.length >= 2) segments.push(line);
  }
  // 驗收用的粗略地點（座標只求落在明顯的陸地或海面中央，這裡只是拿來核對方向有沒有接反）
  const LAND: Position[] = [
    [114.06, 22.56], // 深圳福田
    [113.8, 22.85], // 東莞
    [113.56, 22.24], // 珠海
    [114.47, 22.6], // 大鵬半島
  ];
  const SEA: Position[] = [
    [114.08, 22.28], // 大嶼山與香港島之間
    [114.15, 22.15], // 香港島以南
    [114.42, 22.4], // 大鵬灣
    [113.96, 22.5], // 深圳灣
    [113.75, 22.4], // 珠江口
  ];
  const polygons: Position[][][] = [];
  let openChains = 0;
  for (const chain of directedChains(segments)) {
    const first = chain[0];
    const last = chain[chain.length - 1];
    if (first[0] === last[0] && first[1] === last[1]) {
      // 頭尾相接的是島：陸地就在環裡面
      const clipped = clipRing(chain, FAR_BOX);
      if (clipped && clipped.length >= 4) polygons.push([clipped[0][0] === clipped[clipped.length - 1][0] && clipped[0][1] === clipped[clipped.length - 1][1] ? clipped : [...clipped, clipped[0]]]);
      continue;
    }
    for (const run of clipRuns(chain, FAR_BOX)) {
      openChains++;
      const ring = closeAlongBoundary(run, FAR_BOX);
      const ok = (r: Ring) => LAND.some((p) => pointInRing(p, r)) && !SEA.some((p) => pointInRing(p, r));
      if (ok(ring)) polygons.push([ring]);
      else {
        const reversed = closeAlongBoundary(run.slice().reverse(), FAR_BOX);
        if (ok(reversed)) polygons.push([reversed]);
        else console.log(`  週邊陸地：有一段 ${run.length} 點的海岸線接起來既不像陸地也不像海，略過`);
      }
    }
  }
  if (openChains === 0) throw new Error("週邊陸地：找不到伸出範圍外的大陸海岸線，資料的形狀可能變了");
  const cover = await territoryCover();
  const features: Feature<Polygon, Props>[] = [];
  for (const poly of polygons) {
    const simplified = simplifyFeature({ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: poly } }, 0.0012) as Feature<Polygon>;
    const rounded = simplified.geometry.coordinates.map((ring) => roundRing(ring, 4)).filter((ring) => ring.length >= 4);
    if (rounded.length === 0 || rounded[0].length < 4) continue;
    // 香港境內交給精細的那一份：粗略的海岸線只留範圍外的部分，兩份才不會疊出兩條海岸線
    for (const part of polygonClipping.difference(rounded, cover)) {
      const out = part.map((ring) => roundRing(ring, 4));
      const area = ringAreaM2([...out[0], out[0][0]]) - out.slice(1).reduce((s, hole) => s + ringAreaM2([...hole, hole[0]]), 0);
      // 扣掉香港之後，沿岸會留下一堆細細的碎片（粗略與精細兩份海岸線差了一百公尺左右）：小於 60 公頃的不畫
      if (out[0].length < 4 || area < 600_000) continue;
      features.push({ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: out } });
    }
  }
  const checks = [...LAND.map((p) => ({ p, land: true })), ...SEA.map((p) => ({ p, land: false }))].map(({ p, land }) => {
    const inside = features.some((f) => pointInRing(p, f.geometry.coordinates[0]) && !f.geometry.coordinates.slice(1).some((h) => pointInRing(p, h)));
    return inside === land;
  });
  if (checks.includes(false)) throw new Error("週邊陸地：驗收的地點有對不上的（陸地變海或海變陸），海岸線的方向可能接反了");
  if (features.length < 5) throw new Error(`週邊陸地資料不完整：只有 ${features.length} 塊`);
  await writeFile(join(OUT, "land-far.geojson"), JSON.stringify({ type: "FeatureCollection", features }));
  console.log(`  週邊陸地：${segments.length} 段海岸線 → ${openChains} 段大陸岸 → ${features.length} 塊、${features.reduce((n, f) => n + f.geometry.coordinates.reduce((m, r) => m + r.length, 0), 0)} 個節點`);
  return features.length;
}

type LineString = { type: "LineString"; coordinates: Position[] };

function roundLine(line: Position[], digits = 5): Position[] {
  const p = 10 ** digits;
  const out: Position[] = [];
  for (const [lng, lat] of line) {
    const pt: Position = [Math.round(lng * p) / p, Math.round(lat * p) / p];
    const last = out[out.length - 1];
    if (!last || last[0] !== pt[0] || last[1] !== pt[1]) out.push(pt);
  }
  return out;
}

/** 底圖用的主要道路與鐵路：只取幹道，簡化後當地圖的參考，不參與任何計算 */
const ROAD_KINDS: Record<string, string> = { motorway: "motorway", trunk: "trunk", primary: "primary", secondary: "secondary" };
const ROADS_QUERY = `[out:json][timeout:240];(way['highway'~'^(motorway|trunk|primary|secondary)$'](${COASTLINE_BBOX});way['railway'='rail'](${COASTLINE_BBOX}););out geom;`;

async function buildRoads() {
  const raw = JSON.parse(await fetchCached("hk-roads.json", "", ROADS_QUERY)) as {
    elements: { type: string; tags?: Record<string, string>; geometry?: { lat?: unknown; lon?: unknown }[] }[];
  };
  // 同一種道路合併成一個 MultiLineString：兩萬多段各包一層 Feature 的話，中繼資料比座標還多
  const lines: Record<string, Position[][]> = {};
  const ways: Record<string, number> = {};
  let points = 0;
  for (const e of raw.elements) {
    if (e.type !== "way" || !Array.isArray(e.geometry)) continue;
    const kind = e.tags?.highway ? ROAD_KINDS[e.tags.highway] : e.tags?.railway === "rail" ? "rail" : undefined;
    if (!kind) continue;
    const line: Position[] = [];
    for (const g of e.geometry) {
      if (typeof g?.lat === "number" && typeof g?.lon === "number") line.push([g.lon, g.lat]);
    }
    if (line.length < 2) continue;
    const simplified = simplify({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: line } }, { tolerance: 0.00008, highQuality: true, mutate: false }) as Feature<LineString>;
    const coordinates = roundLine(simplified.geometry.coordinates);
    if (coordinates.length < 2) continue;
    (lines[kind] ??= []).push(coordinates);
    ways[kind] = (ways[kind] ?? 0) + 1;
    points += coordinates.length;
  }
  const features: Feature<MultiLineString, Props>[] = Object.entries(lines).map(([kind, coordinates]) => ({ type: "Feature", properties: { kind }, geometry: { type: "MultiLineString", coordinates } }));
  const segments = Object.values(ways).reduce((s, n) => s + n, 0);
  if (segments < 100) throw new Error(`道路資料不完整：只有 ${segments} 段`);
  await writeFile(join(OUT, "roads.geojson"), JSON.stringify({ type: "FeatureCollection", features }));
  console.log(`  道路與鐵路：${segments} 段合成 ${features.length} 類、${points} 個節點（${Object.entries(ways).map(([k, n]) => `${k} ${n}`).join("、")}）`);
  return segments;
}

/** 只收中文地名：地圖上的中文字用裝置自己的字型畫，不必向任何人下載字型檔 */
const CJK_ONLY = /^[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef\u00b7]+$/u;

function cjkName(tags?: Record<string, string>): string {
  // 香港的 name 常常是「中環 Central」中英並列，所以先取 name:zh
  const name = tags?.["name:zh"] ?? tags?.["name:zh-Hant"] ?? tags?.name ?? "";
  return CJK_ONLY.test(name) ? name : "";
}

/** 地名分級（數字越小越重要）：0 一定顯示，1 第 10 級起，2 第 12.5 級起；不在表上的不收 */
const PLACE_TIER: Record<string, number> = { city: 0, town: 1, island: 1, district: 1, borough: 1, suburb: 1, quarter: 2, neighbourhood: 2, village: 2, hamlet: 2 };
/** 同一級裡誰先保留（數字越小越優先）：市鎮優先於島，島優先於社區 */
const PLACE_RANK: Record<string, number> = { town: 0, district: 1, borough: 1, island: 2, suburb: 3 };
const PLACES_QUERY = `[out:json][timeout:120];node['place']['name'](${COASTLINE_BBOX});out body;`;

async function buildPlaces() {
  const raw = JSON.parse(await fetchCached("hk-places.json", "", PLACES_QUERY)) as {
    elements: { type: string; lat?: unknown; lon?: unknown; tags?: Record<string, string> }[];
  };
  const seen = new Map<string, Feature<{ type: "Point"; coordinates: Position }, Props>>();
  const add = (name: string, tier: number, kind: string, lng: number, lat: number) => {
    const old = seen.get(name);
    if (old && (old.properties.tier as number) <= tier) return;
    seen.set(name, { type: "Feature", properties: { name, tier, kind, rank: PLACE_RANK[kind] ?? 9 }, geometry: { type: "Point", coordinates: [lng, lat] } });
  };

  // 只留落在香港境內的地名：以人口普查小合併組的範圍判斷（含海域），查詢範圍北邊的深圳就不會混進來
  const territory = (JSON.parse(await readFile(join(OUT, "stpug.geojson"), "utf8")) as FeatureCollection<Polygon | MultiPolygon, Props>).features;
  const inPolygon = (pt: Position, rings: Position[][]): boolean => pointInRing(pt, rings[0]) && !rings.slice(1).some((hole) => pointInRing(pt, hole));
  const inHk = (pt: Position) =>
    territory.some((f) => (f.geometry.type === "Polygon" ? inPolygon(pt, f.geometry.coordinates) : f.geometry.coordinates.some((poly) => inPolygon(pt, poly))));
  let nodes = 0;
  for (const e of raw.elements) {
    const tier = PLACE_TIER[e.tags?.place ?? ""];
    const name = cjkName(e.tags);
    const kind = e.tags?.place ?? "";
    if (e.type !== "node" || typeof e.lat !== "number" || typeof e.lon !== "number" || tier === undefined || !name) continue;
    // 「大埔市」「元朗市」「馬鞍山市中心」是舊稱的市集地區，畫在圖上很突兀：近距離才顯示的那一級不收
    if (tier === 2 && /市(中心)?$/.test(name)) continue;
    if (kind === "city" && name !== "香港") continue;
    if (!inHk([e.lon, e.lat])) continue;
    add(name, tier, kind, e.lon, e.lat);
    nodes++;
  }
  // OSM 沒有地名節點的島，用陸地多邊形的名稱與中心補上（大陸與已有節點的不重複）
  const land = JSON.parse(await readFile(join(OUT, "land.geojson"), "utf8")) as FeatureCollection<Polygon, Props>;
  for (const l of land.features) {
    const name = String(l.properties.name ?? "");
    if (name === "離島" || name === "九龍與新界大陸" || seen.has(name)) continue;
    add(name, 1, "island", l.properties.center[0], l.properties.center[1]);
  }
  const features = [...seen.values()].sort((a, b) => (a.properties.tier as number) - (b.properties.tier as number));
  if (features.length < 100) throw new Error(`地名資料不完整：只有 ${features.length} 個`);
  await writeFile(join(OUT, "places.geojson"), JSON.stringify({ type: "FeatureCollection", features }));
  const byTier = [0, 1, 2].map((t) => `第 ${t} 級 ${features.filter((f) => f.properties.tier === t).length}`).join("、");
  console.log(`  地名：OSM 節點 ${nodes} 個 → ${features.length} 個不重複的中文名（${byTier}）`);
  return features.length;
}

async function main() {
  await mkdir(OUT, { recursive: true });
  console.log("資料前處理開始");
  const districts = await buildDistricts();
  const stpug = await buildStpug();
  const hospitals = await buildHospitals();
  const servicePoints = await buildServicePoints();
  const land = await buildLand();
  const roads = await buildRoads();
  const places = await buildPlaces();
  const landFar = await buildLandFar();
  await writeFile(
    join(OUT, "meta.json"),
    JSON.stringify(
      {
        builtAt: new Date().toISOString(),
        sources: [
          { id: "stpug", label: "2021 年人口普查（小規劃統計區小合併組）", provider: "政府統計處（經 CSDI）", dataset: "censtatd_rcd_1635933193720_58660" },
          { id: "hospitals", label: "醫院管理局轄下醫院／機構目錄", provider: "醫院管理局（經 CSDI）", dataset: "fhb_rcd_1637028364270_14638" },
          { id: "elderlyCentres", label: "長者鄰舍中心", provider: "社會福利署（經 CSDI）", dataset: "swd_rcd_1629267205235_34036" },
          { id: "careHomes", label: "香港安老院位置", provider: "社會福利署（經 CSDI）", dataset: "swd_rcd_1633511356628_23572" },
          { id: "primaryClinics", label: "基層醫療服務點與就診人次", provider: "醫院管理局（經 CSDI）", dataset: "fhb_rcd_1637056228502_23233" },
          { id: "specialistClinics", label: "醫院管理局轄下專科門診診所目錄", provider: "醫院管理局（經 CSDI）", dataset: "fhb_rcd_1637120936400_35338" },
          { id: "ferryPiers", label: "渡輪碼頭位置", provider: "運輸署（經 CSDI；名稱與航線對照 data.gov.hk）", dataset: "td_rcd_1671692797539_19916" },
          DISTRICT_SOURCE,
          { id: "land", label: "香港海岸線", provider: "OpenStreetMap（natural=coastline，ODbL）" },
          { id: "roads", label: "主要道路與鐵路（底圖參考，不參與計算）", provider: "OpenStreetMap（highway、railway，ODbL）" },
          { id: "places", label: "地名（底圖參考）", provider: "OpenStreetMap（place，ODbL）" },
        ],
        counts: { stpug: stpug.count, hospitals, land, roads, places, landFar, ...servicePoints, districts },
      },
      null,
      1,
    ),
  );
  console.log("資料前處理完成");
}

// 直接執行這支腳本才會跑；被別的腳本 import 時只借用上面的函式
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const only = (process.argv.find((arg) => arg.startsWith("--only="))?.slice(7) ?? "").split(",").filter(Boolean);
  // --only=districts：只重建地方行政區分界（其餘資料不必重新下載，下載一次要好幾分鐘）
  const run = only.length
    ? (async () => {
        await mkdir(OUT, { recursive: true });
        if (only.includes("districts")) await buildDistricts();
      })()
    : main();
  run.catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
