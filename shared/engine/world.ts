// 把三份 GeoJSON 組成分析用的世界：代表點、所屬陸地、最近的醫院，以及查詢陸地用的索引。
import type { FeatureCollection, MultiPolygon, Point, Polygon, Position } from "geojson";
import type { BBox, Community, DataMeta, Facility, LngLat, Landmass, Place, ServicePoint, ServicePointCategory, ServicePointCounts, World } from "../types";
import { bboxOfGeometry, bboxIntersects, centroidOfGeometry, distanceKm, pointInBBox, pointInRing } from "./geo";

export interface LandRing {
  code: string;
  name: string;
  areaKm2: number;
  center: LngLat;
  /** 有道路（橋或隧道）與其他主要陸地相連 */
  road: boolean;
  ring: LngLat[];
  bbox: BBox;
}

/** 陸地的查詢索引：先用外框篩，再做射線法 */
export class LandIndex {
  readonly lands: LandRing[];
  /** 0.05 度一格的粗略索引，格子裡放可能相交的陸地編號 */
  private readonly grid = new Map<string, number[]>();

  constructor(lands: LandRing[]) {
    this.lands = lands;
    lands.forEach((land, i) => {
      for (let gx = Math.floor(land.bbox[0] / 0.05); gx <= Math.floor(land.bbox[2] / 0.05); gx++) {
        for (let gy = Math.floor(land.bbox[1] / 0.05); gy <= Math.floor(land.bbox[3] / 0.05); gy++) {
          const key = `${gx},${gy}`;
          this.grid.set(key, [...(this.grid.get(key) ?? []), i]);
        }
      }
    });
  }

  private candidates(pt: LngLat): number[] {
    return this.grid.get(`${Math.floor(pt[0] / 0.05)},${Math.floor(pt[1] / 0.05)}`) ?? [];
  }

  /** 點所在的陸地；在海面上回 null */
  at(pt: LngLat): LandRing | null {
    for (const i of this.candidates(pt)) {
      const land = this.lands[i];
      if (pointInBBox(pt, land.bbox) && pointInRing(pt, land.ring)) return land;
    }
    return null;
  }

  /** 點的周圍 radiusM 公尺內（量 16 個方位）都沒有陸地才回 true */
  clear(pt: LngLat, radiusM: number): boolean {
    for (let k = 0; k < 16; k++) {
      const bearing = k * 22.5;
      const dLat = (radiusM * Math.cos((bearing * Math.PI) / 180)) / 110_540;
      const dLng = (radiusM * Math.sin((bearing * Math.PI) / 180)) / (111_320 * Math.cos((pt[1] * Math.PI) / 180));
      if (this.at([pt[0] + dLng, pt[1] + dLat])) return false;
    }
    return true;
  }

  /** 與視窗相交的陸地 */
  inWindow(box: BBox): LandRing[] {
    return this.lands.filter((land) => bboxIntersects(land.bbox, box));
  }

  /** 配送上的「同一塊地」：有道路相連的主要陸地算同一組，其餘每一座島各自一組 */
  accessGroup(code: string): string {
    return this.lands.find((l) => l.code === code)?.road ? "road" : code;
  }
}

export type GeoWorld = World & {
  landIndex: LandIndex;
  /** 小合併組代碼 → 幾何（地圖與區域選取用） */
  geometries: Map<string, Polygon | MultiPolygon>;
  /** 主要地名點（OpenStreetMap 的第 0 到 1 級）：定位之後找離使用者最近的地名 */
  places: Place[];
};

type StpugProps = Partial<Community> & Record<string, unknown>;
type FacilityProps = Partial<Facility> & Record<string, unknown>;
type LandProps = Record<string, unknown>;
type ServicePointProps = Partial<ServicePoint> & Record<string, unknown>;

function asNumber(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function outerRings(geometry: Polygon | MultiPolygon): LngLat[][] {
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  return (polygons as Position[][][]).map((poly) => poly[0] as LngLat[]);
}

function insideGeometry(pt: LngLat, rings: LngLat[][]): boolean {
  return rings.some((ring) => pointInRing(pt, ring));
}

/** 點到折線最短距離的平方（經緯度平面，只用來比較遠近） */
function distToSegment2(p: LngLat, a: LngLat, b: LngLat): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = dx * dx + dy * dy;
  const t = len > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len)) : 0;
  const ex = a[0] + t * dx - p[0];
  const ey = a[1] + t * dy - p[1];
  return ex * ex + ey * ey;
}

/** 點到閉合折線的最短距離（平方） */
function distToRing2(p: LngLat, ring: LngLat[]): number {
  let nearest = Infinity;
  for (let i = 1; i < ring.length; i++) nearest = Math.min(nearest, distToSegment2(p, ring[i - 1], ring[i]));
  return nearest;
}

/**
 * 社區的代表點（當作配送目標的降落地點）。
 * 小合併組的界線常常連海面和附近的島一起畫進來（例如南丫島跟蒲台同一組），面心會掉到海上或小島上，
 * 所以：面心在陸地上就用它；不然在多邊形裡找一個落在陸地上、離海岸最遠的網格點（最大的那塊陸地的內陸）。
 */
function representativePoint(geometry: Polygon | MultiPolygon, landIndex: LandIndex): LngLat {
  const centroid = centroidOfGeometry(geometry);
  if (landIndex.at(centroid)) return centroid;
  const rings = outerRings(geometry);
  const [west, south, east, north] = bboxOfGeometry(geometry);
  const nx = Math.max(4, Math.min(80, Math.ceil(((east - west) * 102_000) / 150)));
  const ny = Math.max(4, Math.min(80, Math.ceil(((north - south) * 110_540) / 150)));
  let best: LngLat | null = null;
  let bestScore = -1;
  for (let i = 0; i <= nx; i++) {
    for (let j = 0; j <= ny; j++) {
      const pt: LngLat = [west + ((east - west) * i) / nx, south + ((north - south) * j) / ny];
      const land = landIndex.at(pt);
      if (!land || !insideGeometry(pt, rings)) continue;
      const score = distToRing2(pt, land.ring);
      if (score > bestScore) {
        bestScore = score;
        best = pt;
      }
    }
  }
  return best ?? centroid;
}

export function buildWorld(
  stpug: FeatureCollection<Polygon | MultiPolygon, StpugProps>,
  hospitals: FeatureCollection<{ type: "Point"; coordinates: [number, number] }, FacilityProps>,
  land: FeatureCollection<Polygon, LandProps>,
  meta: DataMeta,
  places?: FeatureCollection<Point, { name?: unknown; tier?: unknown; rank?: unknown }>,
  servicePointCollection?: FeatureCollection<Point, ServicePointProps>,
): GeoWorld {
  const rings: LandRing[] = land.features.map((f, i) => {
    const ring = f.geometry.coordinates[0] as LngLat[];
    const props = f.properties ?? {};
    return {
      code: String(props.code ?? `L${i + 1}`),
      name: String(props.name ?? "離島"),
      areaKm2: asNumber(props.areaKm2),
      center: (props.center as LngLat) ?? [0, 0],
      road: props.road === true,
      ring,
      bbox: bboxOfGeometry(f.geometry),
    };
  });
  const landIndex = new LandIndex(rings);

  const facilities = hospitals.features.map((f) => {
    const p = f.properties ?? {};
    const lng = (f.geometry?.coordinates as [number, number])?.[0] ?? asNumber(p.Longitude);
    const lat = (f.geometry?.coordinates as [number, number])?.[1] ?? asNumber(p.Latitude);
    const landmass = landIndex.at([lng, lat]);
    return {
      code: String(p.code ?? ""),
      nameTc: String(p.nameTc ?? p.NameTC ?? ""),
      nameEn: String(p.nameEn ?? p.NameEN ?? ""),
      addressTc: String(p.addressTc ?? p.AddressTC ?? ""),
      clusterTc: String(p.clusterTc ?? p.ClusterTC ?? ""),
      clusterEn: String(p.clusterEn ?? p.ClusterEN ?? ""),
      kind: p.kind === "institution" || p.kind === "hospital" ? p.kind : "hospital",
      updated: String(p.updated ?? p.LastUpdate ?? ""),
      hubEligible: p.hubEligible !== false,
      lng,
      lat,
      landmass: landmass?.code ?? "",
      landmassName: landmass?.name ?? "海上",
    };
  });
  const hospitalsOnly = facilities.filter((f) => f.kind === "hospital");

  const emptyServicePointCounts = (): ServicePointCounts => ({ elderlyCentres: 0, careHomes: 0, primaryClinics: 0, specialistClinics: 0, ferryPiers: 0, total: 0 });
  const geometries = new Map<string, Polygon | MultiPolygon>();
  const communityShapes: { code: string; bbox: BBox; rings: LngLat[][] }[] = [];
  const communities = stpug.features.map((f) => {
    const p = f.properties ?? {};
    const code = String(p.code ?? p.stpug ?? "");
    const geometry = f.geometry;
    geometries.set(code, geometry);
    const center = representativePoint(geometry, landIndex);
    const landmass = landIndex.at(center);
    const rawName = String(p.name ?? p.stpug_chi ?? code);
    // 普查資料的 name 多半只是統計分區編號或編號範圍（920、911 - 913），不是地名。
    // 介面需要人看得懂的名字：優先用落在這個分區裡、層級最高的 OSM 地名；找不到才退回所在陸地。
    const bbox = bboxOfGeometry(geometry);
    communityShapes.push({ code, bbox, rings: outerRings(geometry) });
    const placeCandidates = (places?.features ?? [])
      .filter((place) => {
        const lng = place.geometry.coordinates[0];
        const lat = place.geometry.coordinates[1];
        return pointInBBox([lng, lat], bbox) && insideGeometry([lng, lat], outerRings(geometry));
      })
      .map((place) => {
        const lng = place.geometry.coordinates[0];
        const lat = place.geometry.coordinates[1];
        const tier = asNumber(place.properties?.tier) || 9;
        const rank = asNumber(place.properties?.rank) || 9;
        return { name: String(place.properties?.name ?? ""), score: tier * 100 + rank * 10 + distanceKm(center, [lng, lat]) };
      })
      .filter((place) => place.name)
      .sort((a, b) => a.score - b.score);
    const codedName = /^[0-9,\-\s及A-Za-z]+$/.test(rawName);
    // 「東涌市」「大埔市」是舊稱的市集地區：拿掉結尾的「市」才是現在的地名
    const placeName = (placeCandidates[0]?.name ?? "").replace(/市(中心)?$/, "");
    const displayName = placeName || (codedName ? landmass?.name ?? rawName : rawName);
    const tPop = asNumber(p.tPop ?? p.t_pop);
    const elderly = asNumber(p.elderly ?? p.age_5);
    // 最近的醫院：先找同一組道路相連的陸地上的（取藥不用過海），這一組沒有醫院才找最近的
    const group = landIndex.accessGroup(landmass?.code ?? "");
    let pool = hospitalsOnly.filter((h) => landIndex.accessGroup(h.landmass) === group);
    const sameGroup = pool.length > 0;
    if (!sameGroup) pool = hospitalsOnly;
    let nearest = pool[0];
    let nearestKm = Infinity;
    for (const h of pool) {
      const km = distanceKm(center, [h.lng, h.lat]);
      if (km < nearestKm) {
        nearestKm = km;
        nearest = h;
      }
    }
    return {
      code,
      name: rawName,
      displayName,
      roadConnected: landmass?.road === true,
      tPop,
      elderly,
      age15: asNumber(p.age15),
      age1524: asNumber(p.age1524),
      age2544: asNumber(p.age2544),
      age4564: asNumber(p.age4564),
      medianAge: asNumber(p.medianAge),
      elderlyShare: tPop > 0 ? elderly / tPop : 0,
      center,
      landmass: landmass?.code ?? "",
      landmassName: landmass?.name ?? "海上",
      nearestHospital: {
        code: nearest.code,
        nameTc: nearest.nameTc,
        distanceKm: nearestKm,
        sameLandmass: sameGroup,
        lng: nearest.lng,
        lat: nearest.lat,
        landmass: nearest.landmass,
      },
      servicePoints: emptyServicePointCounts(),
    };
  });

  // 服務點 × 小合併組的空間疊置：點落在界線內才計入該社區。
  // 這一步在引擎做，AI 與畫面拿到的都是同一個可以驗算的結果。
  const servicePoints: ServicePoint[] = (servicePointCollection?.features ?? []).map((f, index) => {
    const p = f.properties ?? {};
    const lng = asNumber(f.geometry?.coordinates?.[0]);
    const lat = asNumber(f.geometry?.coordinates?.[1]);
    const landmass = landIndex.at([lng, lat]);
    const shape = communityShapes.find((candidate) => pointInBBox([lng, lat], candidate.bbox) && insideGeometry([lng, lat], candidate.rings));
    return {
      code: String((f as { id?: unknown }).id ?? p.code ?? `service-point-${index + 1}`),
      category: (p.category ?? "elderly-centre") as ServicePointCategory,
      categoryTc: String(p.categoryTc ?? ""),
      nameTc: String(p.nameTc ?? ""),
      nameEn: String(p.nameEn ?? ""),
      addressTc: String(p.addressTc ?? ""),
      districtTc: String(p.districtTc ?? ""),
      detail: String(p.detail ?? ""),
      updated: String(p.updated ?? ""),
      lng,
      lat,
      landmass: landmass?.code ?? "",
      landmassName: landmass?.name ?? "海上",
      communityCode: shape?.code ?? "",
    };
  });
  const communitiesByCode = new Map(communities.map((c) => [c.code, c]));
  for (const point of servicePoints) {
    const community = communitiesByCode.get(point.communityCode);
    if (!community) continue;
    community.servicePoints.total += 1;
    if (point.category === "elderly-centre") community.servicePoints.elderlyCentres += 1;
    if (point.category === "care-home") community.servicePoints.careHomes += 1;
    if (point.category === "primary-clinic") community.servicePoints.primaryClinics += 1;
    if (point.category === "specialist-clinic") community.servicePoints.specialistClinics += 1;
    if (point.category === "ferry-pier") community.servicePoints.ferryPiers += 1;
  }

  const landmasses: Landmass[] = rings.map((r) => ({ code: r.code, name: r.name, areaKm2: r.areaKm2, center: r.center, roadConnected: r.road }));
  const placePoints: Place[] = (places?.features ?? [])
    .map((f) => ({
      name: String(f.properties?.name ?? ""),
      tier: asNumber(f.properties?.tier) || 9,
      rank: asNumber(f.properties?.rank) || 9,
      lng: f.geometry.coordinates[0],
      lat: f.geometry.coordinates[1],
    }))
    .filter((p) => p.name && p.tier <= 1);
  return {
    facilities,
    communities,
    servicePoints,
    land: landmasses,
    meta,
    landIndex,
    geometries,
    places: placePoints,
  };
}

/** 從背景執行緒收到的世界資料：結構化複製會拿掉 LandIndex 的方法，在這裡把原型接回來 */
export function reviveWorld(data: Omit<GeoWorld, "landIndex"> & { landIndex: { lands: LandRing[] } }): GeoWorld {
  return { ...data, landIndex: new LandIndex(data.landIndex.lands) };
}

export function facilityByCode(world: GeoWorld, code: string) {
  return world.facilities.find((f) => f.code === code) ?? null;
}

export function communityByCode(world: GeoWorld, code: string) {
  return world.communities.find((c) => c.code === code) ?? null;
}
