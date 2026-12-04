// 前端與 Worker 共用的資料形狀。座標一律 [經度, 緯度]（WGS84）。
import type { MultiPolygon, Polygon } from "geojson";

export type LngLat = [number, number];
/** [西, 南, 東, 北] */
export type BBox = [number, number, number, number];

/** 醫院管理局轄下醫院／機構（CSDI 的醫管局目錄） */
export interface Facility {
  code: string;
  nameTc: string;
  nameEn: string;
  addressTc: string;
  clusterTc: string;
  clusterEn: string;
  kind: "hospital" | "institution";
  updated: string;
  /** 適合當配送據點的醫院（急性或綜合醫院；兒童、精神、復康、護養等醫院不算） */
  hubEligible: boolean;
}

export type ServicePointCategory = "elderly-centre" | "care-home" | "primary-clinic" | "specialist-clinic" | "ferry-pier";

/** 政府服務點：長者服務、診所與渡輪碼頭 */
export interface ServicePoint {
  code: string;
  category: ServicePointCategory;
  categoryTc: string;
  nameTc: string;
  nameEn: string;
  addressTc: string;
  districtTc: string;
  detail: string;
  updated: string;
  lng: number;
  lat: number;
  landmass: string;
  landmassName: string;
  /** 所在的小合併組代碼；落在統計區界線外（例如海面或簡化誤差）時為空 */
  communityCode: string;
}

export interface ServicePointCounts {
  elderlyCentres: number;
  careHomes: number;
  primaryClinics: number;
  specialistClinics: number;
  ferryPiers: number;
  total: number;
}

/** 2021 年人口普查的小規劃統計區小合併組 */
export interface Community {
  code: string;
  name: string;
  tPop: number;
  elderly: number;
  age15: number;
  age1524: number;
  age2544: number;
  age4564: number;
  medianAge: number;
}

export type Region = "HK" | "KLN" | "NT";

/** 民政事務總署的地方行政區分界（十八區） */
export interface District {
  code: string;
  name: string;
  en: string;
  region: Region;
  geometry: Polygon | MultiPolygon;
}

/** OpenStreetMap 的主要地名點：定位之後告訴使用者「你在哪裡附近」 */
export interface Place {
  name: string;
  tier: number;
  rank: number;
  lng: number;
  lat: number;
}

export interface SourceInfo {
  id: string;
  label: string;
  provider: string;
  dataset?: string;
}

export interface DataMeta {
  builtAt: string;
  sources: SourceInfo[];
  counts: {
    stpug: number;
    hospitals: number;
    land: number;
    roads: number;
    places: number;
    landFar: number;
    elderlyCentres?: number;
    careHomes?: number;
    primaryClinics?: number;
    specialistClinics?: number;
    ferryPiers?: number;
    servicePoints?: number;
    districts?: number;
  };
}

/** 一個小合併組加上分析時算出來的資料 */
export interface CommunityProfile extends Community {
  /** 給使用者看的地名（由 OpenStreetMap 地名點推斷；官方普查資料本身只有統計分區編號） */
  displayName: string;
  /** 所在陸地有沒有橋隧與主要陸地相連：沒有的話，島上沒有的服務（例如專科藥房）都要跨海 */
  roadConnected: boolean;
  elderlyShare: number;
  center: LngLat;
  landmass: string;
  landmassName: string;
  /** 直線距離最近的醫院（藥物配送的起點候選）。sameLandmass：同一座島，或同屬有道路相連的主要陸地 */
  nearestHospital: { code: string; nameTc: string; distanceKm: number; sameLandmass: boolean; lng: number; lat: number; landmass: string };
  /** 空間疊置算出的服務點數：服務點落在這個小合併組界線內才計入 */
  servicePoints: ServicePointCounts;
}

export interface FacilityPoint extends Facility {
  lng: number;
  lat: number;
  landmass: string;
  landmassName: string;
}

export interface Landmass {
  code: string;
  name: string;
  areaKm2: number;
  center: LngLat;
  /** 有道路（橋或隧道）與其他主要陸地相連 */
  roadConnected: boolean;
}

export interface World {
  facilities: FacilityPoint[];
  communities: CommunityProfile[];
  servicePoints: ServicePoint[];
  land: Landmass[];
  meta: DataMeta;
}

export interface NoFlyZone {
  id: string;
  name: string;
  ring: LngLat[];
  note: string;
}

export interface DeliveryTarget {
  /** 小合併組代碼或設施代碼 */
  code: string;
  kind: "community" | "facility";
  name: string;
  landmassName: string;
  landing: LngLat;
  /** 這個目標的 65 歲及以上人口（設施當目的地時為 0） */
  elderly: number;
}

export interface DeliveryLeg {
  target: DeliveryTarget;
  path: LngLat[];
  distanceKm: number;
  /** 無人機的飛行時間（分鐘） */
  droneMinutes: number;
  /** 傳統方式的估計時間（分鐘）：同一塊陸地用道路估計，隔海用渡輪加轉乘 */
  baselineMinutes: number;
  baselineNote: string;
  method: "direct" | "astar" | "blocked" | "road";
  detail: string;
  /** 驗證時在路線上取樣的點數，與落在陸地上的點數（起降區除外） */
  samples: number;
  landHits: number;
  /** 爬升走廊的總長（公尺）：起降點到海面、海面到起降點，這兩段在陸地上空 */
  corridorM: number;
}

export interface DeliveryPlan {
  hub: FacilityPoint;
  legs: DeliveryLeg[];
  totals: {
    targets: number;
    elderly: number;
    maxDistanceKm: number;
    maxDroneMinutes: number;
    weightedDroneMinutes: number;
    weightedBaselineMinutes: number;
    savedMinutes: number;
  };
}

export interface ValidationCheck {
  id: string;
  label: string;
  status: "pass" | "fail" | "warn";
  detail: string;
}

export interface ValidationReport {
  ok: boolean;
  checks: ValidationCheck[];
}

/** 工具回傳給畫面的航線預覽：代理還在跑的時候，地圖就先把這幾條航線畫出來 */
export interface RoutePreview {
  hub: { code: string; nameTc: string; lng: number; lat: number };
  legs: { target: DeliveryTarget; path: LngLat[]; method: DeliveryLeg["method"]; distanceKm: number; droneMinutes: number; baselineMinutes: number }[];
}

export interface PlanMetrics {
  hub: { code: string; nameTc: string; landmassName: string };
  targets: number;
  elderly: number;
  maxDistanceKm: number | null;
  maxDroneMinutes: number | null;
  weightedDroneMinutes: number | null;
  weightedBaselineMinutes: number | null;
  savedMinutes: number | null;
  legs: {
    code: string;
    name: string;
    elderly: number;
    distanceKm: number;
    droneMinutes: number | null;
    baselineMinutes: number;
    method: DeliveryLeg["method"];
  }[];
}

export interface AgentStep {
  tool: string;
  args: Record<string, unknown>;
  summary: string;
  ms: number;
  error?: string;
  /** 給人看的標題（例如「規劃航線：瑪麗醫院出發」）。規則版的步驟沒有帶，畫面依工具名稱自己對照 */
  title?: string;
  /** 這一步的依據：空間數據（人口普查、醫管局目錄）或引擎的計算 */
  source?: "data" | "engine";
  preview?: RoutePreview;
  metrics?: PlanMetrics;
  validation?: ValidationReport;
  /** 查人口分布時查到的小合併組代碼：畫面直接把這些社區選起來 */
  codes?: string[];
}

export interface AgentResponse {
  ok: boolean;
  model: string;
  steps: AgentStep[];
  plan?: DeliveryPlan;
  validation?: ValidationReport;
  rationale?: string;
  error?: string;
}

/** 代理邊跑邊送出的進度：換了模型、一句狀態、模型這一輪說的一句話（與思考了多久）、一次工具呼叫 */
export type AgentEvent =
  | { type: "model"; model: string }
  | { type: "status"; text: string }
  | { type: "thought"; text: string; ms: number }
  | { type: "step"; step: AgentStep };
