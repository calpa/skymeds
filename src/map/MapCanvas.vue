<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from "vue";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import "maplibre-gl/dist/maplibre-gl.css";
import { Maximize } from "lucide-vue-next";
import type { ExpressionSpecification, GeoJSONSource, Map as MMap, MapGeoJSONFeature, MapMouseEvent, Marker } from "maplibre-gl";
import type { Feature, FeatureCollection, MultiPolygon, Polygon } from "geojson";
import { HK_BOUNDS, NO_FLY_ZONES, baselineMinutes, pointAlong } from "../../shared/engine";
import type { DeliveryPlan, LngLat, RoutePreview } from "../../shared/types";
import { app } from "../stores/app";
import { pop, tween } from "../lib/anim";
import { fmtServiceCounts } from "../lib/format";
import { createDroneMarker, createHubMarker, createSelectMarker, createTargetMarker, createUserMarker } from "./markers";
import { buildStyle, ELDERLY_COLORS, fillExpression, LABEL_FONT, PALETTE, roadLayers, SHARE_COLORS } from "./style";

// MapLibre 有八百多 KB：標題、面板與數字先畫出來，它載入完再接上地圖。在這裡就開始下載，不等掛載。
const lib = import("maplibre-gl");
let maplibre: typeof import("maplibre-gl") | null = null;

const props = defineProps<{
  /** 手機上底部面板蓋住的高度（像素）；電腦版是 0 */
  inset: number;
  /** 電腦版右側有面板，地圖的可視範圍要往左讓 */
  sidePanel: boolean;
  /** 方案畫面：只留航線、據點與要跨海取藥的社區，收起服務點、醫院點與圖例（2026-12-04 站長：「載入地圖，對用戶來說真的看不懂」） */
  bare?: boolean;
  /** 不用規劃的地方（答案卡說「這裡取藥，不用過海」）：把區內的服務點與醫院畫出來、標上醫院的名字，答案卡上的幾間在地圖上看得到 */
  services?: boolean;
  /** 要凸顯的區界（使用者所在的那一區） */
  highlight?: Polygon | MultiPolygon | null;
  /** 使用者的位置（瀏覽器定位；只留在本機） */
  userAt?: LngLat | null;
}>();

type PlanLike = DeliveryPlan | RoutePreview;

const container = ref<HTMLDivElement | null>(null);
const map = shallowRef<MMap | null>(null);
const ready = ref(false);
const failed = ref("");
const tooltip = ref({ x: 0, y: 0, show: false });
const facilityHover = ref<{ name: string; cluster: string; kind: string } | null>(null);
const serviceHover = ref<{ name: string; category: string; detail: string } | null>(null);
const EMPTY: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };
/** 地圖上要畫的方案：代理跑完是正式的方案；還在跑的時候是工具已經規劃出來的航線 */
const planLike = computed<PlanLike | null>(() => app.plan ?? app.preview);
/** 虛線的幾個相位，輪流切換讓航線看起來在流動 */
const DASH_PHASES = [
  [2, 1.4],
  [1.2, 2.2],
  [0.4, 3],
  [2.6, 0.8],
];
/** 沒有滑鼠的裝置不做 hover 的提示方塊 */
const canHover = window.matchMedia("(hover: hover)").matches;

let dashTimer = 0;
/** 鏡頭飛向航線的延遲（同一輪連續來的航線只飛最後一次） */
let fitTimer = 0;
let cancelDraw: (() => void) | null = null;
let cancelFlight: (() => void) | null = null;
let markers: Marker[] = [];
let selectMarker: Marker | null = null;
let drone: Marker | null = null;
let droneHeading: HTMLElement | null = null;
let userMarker: Marker | null = null;
/** 已經畫在地圖上的航線是哪一組（據點與每一條航線的目標、方法）：同一組就不重畫、不重飛 */
let drawnKey = "";
let statesOn: string[] = [];

async function getJson<T>(name: string): Promise<T> {
  const res = await fetch(`/data/${name}`);
  if (!res.ok) throw new Error(`/data/${name} 回 ${res.status}`);
  return (await res.json()) as T;
}

/**
 * 地圖可視範圍的留白：上方閃開圖例，下方與右方閃開面板。
 * 面板全開的時候下方的留白會比畫面還高，MapLibre 算不出可視範圍、鏡頭原地不動：夾到至少留 160 像素給地圖
 */
function padding(forPlan: boolean, m?: MMap) {
  // 方案畫面的地圖有自己的框，上面有播放按鈕、右下角有版權：上下左右各留一點就好
  if (props.bare) return { top: 76, bottom: 88, left: 44, right: 44 };
  const bottom = props.sidePanel ? (forPlan ? 90 : 60) : props.inset + (forPlan ? 44 : 28);
  const height = m?.getContainer().clientHeight ?? 0;
  return {
    top: forPlan ? 96 : 76,
    bottom: height > 0 ? Math.min(bottom, Math.max(0, height - (forPlan ? 96 : 76) - 160)) : bottom,
    left: forPlan && !props.sidePanel ? 72 : 24,
    right: props.sidePanel ? 440 : forPlan ? 72 : 24,
  };
}

function communityFeatures(): GeoJSON.FeatureCollection {
  const world = app.world!;
  return {
    type: "FeatureCollection",
    features: world.communities.map((c) => ({
      type: "Feature",
      properties: { ...c } as unknown as GeoJSON.GeoJsonProperties,
      geometry: world.geometries.get(c.code)!,
    })),
  };
}

function facilityFeatures(): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features: (app.world?.facilities ?? []).map((f) => ({
      type: "Feature",
      properties: { code: f.code, nameTc: f.nameTc, kind: f.kind, clusterTc: f.clusterTc },
      geometry: { type: "Point", coordinates: [f.lng, f.lat] },
    })),
  };
}

/**
 * 點密度：每 100 位 65 歲以上的長者一點，散落在社區界線內。
 * 不是一個大圓點，而是一群人——地圖上看到的就是「人群」本身。
 * 依賴渡輪的社區用珊瑚色，其他用沉色：一眼看出誰被困在渡輪上。
 */
const DOT_ELDERLY_PER_POINT = 100;

/** 射線法：點在不在環內 */
function pointInRing(pt: LngLat, ring: LngLat[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function pointInPolygonRings(pt: LngLat, rings: LngLat[][]): boolean {
  return pointInRing(pt, rings[0]) && !rings.slice(1).some((hole) => pointInRing(pt, hole));
}

function pointInCommunity(pt: LngLat, geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon): boolean {
  const polys = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  return polys.some((poly) => pointInPolygonRings(pt, poly as LngLat[][]));
}

/** 每個社區一個固定的亂數種子：重新同步資料時點不會跳來跳去 */
function seedOf(code: string): number {
  let h = 2166136261;
  for (const ch of code) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let dotsCache: GeoJSON.FeatureCollection | null = null;
function dotDensityFeatures(): GeoJSON.FeatureCollection {
  if (dotsCache) return dotsCache;
  const world = app.world;
  if (!world) return EMPTY;
  const features: Feature[] = [];
  for (const c of world.communities) {
    const geometry = world.geometries.get(c.code);
    const count = Math.round(c.elderly / DOT_ELDERLY_PER_POINT);
    if (!geometry || count <= 0) continue;
    const coords = geometry.type === "Polygon" ? geometry.coordinates.flat(1) : geometry.coordinates.flat(2);
    const lngs = coords.map((p) => p[0]);
    const lats = coords.map((p) => p[1]);
    const box = { minLng: Math.min(...lngs), maxLng: Math.max(...lngs), minLat: Math.min(...lats), maxLat: Math.max(...lats) };
    const rand = mulberry32(seedOf(c.code));
    let placed = 0;
    let attempts = 0;
    while (placed < count && attempts < count * 60) {
      attempts++;
      const pt: LngLat = [box.minLng + rand() * (box.maxLng - box.minLng), box.minLat + rand() * (box.maxLat - box.minLat)];
      if (!pointInCommunity(pt, geometry)) continue;
      // 小合併組的界線連海面一起畫，不在陸地上的點要丟掉，否則長者會「住進海裡」
      if (world.landIndex && !world.landIndex.at(pt)) continue;
      features.push({ type: "Feature", properties: { ferry: !c.roadConnected }, geometry: { type: "Point", coordinates: pt } });
      placed++;
    }
  }
  dotsCache = { type: "FeatureCollection", features };
  return dotsCache;
}

function planFeatures(source: PlanLike | null): GeoJSON.FeatureCollection {
  if (!source) return EMPTY;
  const features: Feature[] = [
    { type: "Feature", properties: { kind: "hub", label: source.hub.nameTc, code: source.hub.code }, geometry: { type: "Point", coordinates: [source.hub.lng, source.hub.lat] } },
  ];
  source.legs.forEach((leg, i) => {
    if (leg.method === "road") return;
    features.push({ type: "Feature", properties: { kind: "route", method: leg.method, index: i }, geometry: { type: "LineString", coordinates: leg.path } });
    features.push({ type: "Feature", properties: { kind: "target", index: i }, geometry: { type: "Point", coordinates: leg.target.landing } });
  });
  return { type: "FeatureCollection", features };
}

/** 跨海取藥的來回小時數：渡輪航程加等船轉乘，回程再一倍。這就是介面上要讓人感覺到的代價 */
function roundTripHours(c: import("../../shared/types").CommunityProfile): string {
  const oneWay = baselineMinutes({ lng: c.nearestHospital.lng, lat: c.nearestHospital.lat, landmass: c.nearestHospital.landmass }, c).minutes;
  return ((oneWay * 2) / 60).toFixed(1);
}

function routeKey(source: PlanLike | null): string {
  return source ? `${source.hub.code}|${source.legs.map((l) => `${l.target.code}:${l.method}`).join(",")}` : "";
}

function bboxOf(source: PlanLike): [LngLat, LngLat] {
  const points = source.legs.flatMap((l) => l.path).concat([[source.hub.lng, source.hub.lat]]);
  const lngs = points.map((p) => p[0]);
  const lats = points.map((p) => p[1]);
  return [
    [Math.min(...lngs), Math.min(...lats)],
    [Math.max(...lngs), Math.max(...lats)],
  ];
}

function source(m: MMap, id: string): GeoJSONSource | undefined {
  return m.getSource(id) as GeoJSONSource | undefined;
}

/** 航線畫到第 p（0 到 1）的漸層：畫過的是實線，還沒畫到的部分透明。停點必須嚴格遞增 */
function gradient(p: number): ExpressionSpecification {
  const teal = PALETTE.teal;
  const clear = "rgba(7, 141, 132, 0)";
  const a = 0.0001 + p * 0.9699;
  return ["interpolate", ["linear"], ["line-progress"], 0, teal, a, teal, a + 0.03, clear] as unknown as ExpressionSpecification;
}

/** 有沒有選取的社區：有的時候其他社區退淡，選取的才跳出來 */
function fillOpacity(anySelected: boolean): ExpressionSpecification {
  return ["case", ["boolean", ["feature-state", "hover"], false], 1, ["boolean", ["feature-state", "selected"], false], 1, anySelected ? 0.45 : 0.84] as unknown as ExpressionSpecification;
}

function addOverlays(m: MMap) {
  // 資料圖層都插在地名之下（label-region 之前），地名才不會被色塊蓋住
  m.addSource("stpug", { type: "geojson", data: EMPTY, promoteId: "code" });
  m.addLayer({ id: "stpug-fill", type: "fill", source: "stpug", paint: { "fill-color": fillExpression(app.metric), "fill-opacity": fillOpacity(false) } }, "label-region");
  m.addLayer(
    {
      id: "stpug-glow",
      type: "line",
      source: "stpug",
      paint: { "line-color": PALETTE.teal, "line-width": 14, "line-blur": 9, "line-opacity": ["case", ["boolean", ["feature-state", "selected"], false], 0.8, 0] },
    },
    "label-region",
  );
  m.addLayer(
    {
      id: "stpug-line",
      type: "line",
      source: "stpug",
      paint: {
        "line-color": ["case", ["boolean", ["feature-state", "selected"], false], PALETTE.ink, ["boolean", ["feature-state", "hover"], false], PALETTE.ink, "#ffffff"],
        "line-width": [
          "interpolate",
          ["linear"],
          ["zoom"],
          10,
          ["case", ["boolean", ["feature-state", "selected"], false], 3, ["boolean", ["feature-state", "hover"], false], 2.2, 0.6],
          14,
          ["case", ["boolean", ["feature-state", "selected"], false], 3.4, ["boolean", ["feature-state", "hover"], false], 2.4, 1.2],
        ],
      },
    },
    "label-region",
  );

  m.addSource("nofly", {
    type: "geojson",
    data: {
      type: "FeatureCollection",
      features: NO_FLY_ZONES.map((z) => ({ type: "Feature", properties: { name: z.name }, geometry: { type: "Polygon", coordinates: [z.ring] } })),
    },
  });
  m.addLayer({ id: "nofly-fill", type: "fill", source: "nofly", paint: { "fill-color": PALETTE.coral, "fill-opacity": 0.12 } }, "label-region");
  m.addLayer({ id: "nofly-line", type: "line", source: "nofly", paint: { "line-color": PALETTE.coral, "line-width": 1.2, "line-dasharray": [2, 2] } }, "label-region");

  // 使用者所在的那一區（方案畫面用）：淡淡填上醫療綠，界線畫實線
  m.addSource("district", { type: "geojson", data: EMPTY });
  m.addLayer({ id: "district-fill", type: "fill", source: "district", paint: { "fill-color": PALETTE.teal, "fill-opacity": 0.1 } }, "label-region");
  m.addLayer({ id: "district-line", type: "line", source: "district", paint: { "line-color": PALETTE.teal, "line-width": 2.5, "line-opacity": 0.9 } }, "label-region");

  // 點密度圖層：一點一百位長者。珊瑚色是依賴渡輪的社區——每一次取藥都要跨海的人；暖杏色是其他每一位長者
  m.addSource("need", { type: "geojson", data: EMPTY });
  m.addLayer(
    {
      id: "need-dots",
      type: "circle",
      source: "need",
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 8.5, 1.1, 12, 2, 15, 3.2],
        "circle-color": ["case", ["boolean", ["get", "ferry"], false], PALETTE.coral, "#c08a5a"],
        "circle-opacity": ["case", ["boolean", ["get", "ferry"], false], 0.85, 0.5],
      },
    },
    "label-region",
  );

  m.addSource("facilities", { type: "geojson", data: EMPTY, promoteId: "code" });
  m.addLayer(
    {
      id: "facility-halo",
      type: "circle",
      source: "facilities",
      paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 9.5, 6, 14, 11], "circle-color": PALETTE.teal, "circle-opacity": 0.16 },
    },
    "label-region",
  );
  m.addLayer(
    {
      id: "facility",
      type: "circle",
      source: "facilities",
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 9.5, 3.2, 14, 6.5],
        "circle-color": ["match", ["get", "kind"], "hospital", PALETTE.teal, "#9aa5a8"],
        "circle-stroke-color": "#ffffff",
        "circle-stroke-width": 1.5,
      },
    },
    "label-region",
  );

  // 與配送決策相關的政府服務點：長者中心、安老院、診所與渡輪碼頭。
  // 它們是公開資料的空間脈絡；第一版用於地圖檢視，下一步才進入落點與基準時間計算。
  m.addSource("service-points", { type: "geojson", data: EMPTY });
  m.addLayer(
    {
      id: "service-point",
      type: "circle",
      source: "service-points",
      minzoom: 9.4,
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 9.4, 1.1, 14, 4.6],
        "circle-color": [
          "match",
          ["get", "category"],
          "elderly-centre", "#d97706",
          "care-home", "#c4534e",
          "primary-clinic", "#2c6faf",
          "specialist-clinic", "#6350e2",
          "ferry-pier", "#0f766e",
          "#64748b",
        ],
        "circle-opacity": 0.72,
        "circle-stroke-color": "#ffffff",
        "circle-stroke-width": 1,
      },
    },
    "facility-halo",
  );

  const routeFilter: ExpressionSpecification = ["==", ["get", "kind"], "route"];
  // line-gradient 要在來源上開 lineMetrics，MapLibre 才會算每一條線畫到哪裡
  m.addSource("plan", { type: "geojson", data: EMPTY, lineMetrics: true });
  m.addLayer(
    {
      id: "route-glow",
      type: "line",
      source: "plan",
      filter: routeFilter,
      paint: { "line-color": PALETTE.teal, "line-opacity": 0.18, "line-width": 12 },
      layout: { "line-cap": "round", "line-join": "round" },
    },
    "label-region",
  );
  // 畫航線的時候用漸層一寸一寸畫出來（line-gradient 不能跟虛線並用），畫完才換成會流動的虛線
  m.addLayer(
    {
      id: "route-draw",
      type: "line",
      source: "plan",
      filter: ["all", routeFilter, ["!=", ["get", "method"], "blocked"]],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": PALETTE.teal, "line-width": 3, "line-gradient": gradient(0) },
    },
    "label-region",
  );
  m.addLayer(
    {
      id: "route",
      type: "line",
      source: "plan",
      filter: routeFilter,
      paint: {
        "line-color": ["case", ["==", ["get", "method"], "blocked"], PALETTE.coral, PALETTE.teal],
        "line-width": 3,
        "line-dasharray": DASH_PHASES[0] as number[],
      },
      layout: { "line-cap": "round", "line-join": "round" },
    },
    "label-region",
  );
  m.addLayer(
    {
      id: "facility-label",
      type: "symbol",
      source: "facilities",
      minzoom: 11.5,
      layout: { "text-field": ["get", "nameTc"], "text-font": LABEL_FONT, "text-size": 10.5, "text-offset": [0, 1], "text-anchor": "top", "text-optional": true },
      paint: { "text-color": PALETTE.teal, "text-halo-color": "#ffffff", "text-halo-width": 1.3 },
    },
  );

  let phase = 0;
  dashTimer = window.setInterval(() => {
    phase = (phase + 1) % DASH_PHASES.length;
    m.setPaintProperty("route", "line-dasharray", DASH_PHASES[phase] as number[]);
  }, 420);
}

/** 資料或著色方式變了，就把地圖上的來源換掉 */
function syncWorld(m: MMap) {
  // 資料可能比地圖早載入：圖層還沒加之前什麼都不做（load 之後會再同步一次）
  if (!m.getLayer("stpug-fill")) return;
  if (app.world) {
    source(m, "stpug")?.setData(communityFeatures());
    source(m, "facilities")?.setData(facilityFeatures());
    source(m, "need")?.setData(dotDensityFeatures());
  }
  m.setPaintProperty("stpug-fill", "fill-color", fillExpression(app.metric));
}

/** 選取狀態：選取的社區加外框與光暈，中心放一個會脈動的點 */
function syncSelection(m: MMap) {
  if (!m.getLayer("stpug-fill")) return;
  const selected = app.selected;
  for (const code of statesOn) if (!selected.includes(code)) m.setFeatureState({ source: "stpug", id: code }, { selected: false });
  for (const code of selected) m.setFeatureState({ source: "stpug", id: code }, { selected: true });
  statesOn = [...selected];
  const code = selected[selected.length - 1];
  const community = code ? app.world?.communities.find((c) => c.code === code) : undefined;
  if (!community) {
    selectMarker?.remove();
    selectMarker = null;
  } else {
    if (!selectMarker && maplibre) {
      // 位置要在加進地圖之前給：MapLibre 6 的標記還沒有位置就加進去會在內部出錯，而且已經掛進畫面、卻沒有被記住
      selectMarker = new maplibre.Marker({ element: createSelectMarker() }).setLngLat(community.center).addTo(m);
      pop(selectMarker.getElement());
    } else {
      selectMarker?.setLngLat(community.center);
    }
  }
  m.setPaintProperty("stpug-fill", "fill-opacity", fillOpacity(!!community));
  // 有方案的時候收起醫院的名稱：據點旁邊一整排醫院的名字會壓到據點的標籤
  m.setLayoutProperty("facility-label", "visibility", (props.bare && !props.services) || app.plan || app.preview ? "none" : "visible");
}

/** 航線：新的一組才畫。代理還在跑的時候，工具一規劃出航線就畫到地圖上，畫面跟著飛過去 */
function syncRoutes(m: MMap) {
  if (!m.getLayer("route")) return;
  const current = planLike.value;
  const key = routeKey(current);
  if (key === drawnKey) return;
  const hadKey = drawnKey;
  drawnKey = key;
  for (const marker of markers) marker.remove();
  markers = [];
  if (!current || !maplibre) {
    source(m, "plan")?.setData(EMPTY);
    cancelDraw?.();
    cancelFlight?.();
    if (drone) drone.getElement().style.display = "none";
    m.setLayoutProperty("route-draw", "visibility", "visible");
    m.setLayoutProperty("route", "visibility", "none");
    return;
  }
  source(m, "plan")?.setData(planFeatures(current));
  markers.push(new maplibre.Marker({ element: createHubMarker(current.hub.nameTc) }).setLngLat([current.hub.lng, current.hub.lat]).addTo(m));
  for (const leg of current.legs) {
    if (leg.method === "road") continue;
    markers.push(new maplibre.Marker({ element: createTargetMarker(leg.target.name) }).setLngLat(leg.target.landing).addTo(m));
  }
  pop(markers.map((marker) => marker.getElement()));
  // 鏡頭等一下再飛：同一輪可能連續規劃兩間據點，只飛最後一次
  window.clearTimeout(fitTimer);
  fitTimer = window.setTimeout(() => {
    if (map.value !== m) return;
    m.stop();
    m.fitBounds(bboxOf(current), { padding: padding(true, m), maxZoom: 12.5, duration: hadKey ? 900 : 1100 });
  }, 80);
  const flyable = current.legs.some((l) => l.method === "direct" || l.method === "astar");
  cancelDraw?.();
  if (!flyable) {
    m.setLayoutProperty("route-draw", "visibility", "none");
    m.setLayoutProperty("route", "visibility", "visible");
    return;
  }
  m.setLayoutProperty("route", "visibility", "none");
  m.setLayoutProperty("route-draw", "visibility", "visible");
  m.setPaintProperty("route-draw", "line-gradient", gradient(0));
  cancelDraw = tween(1100, "inOutQuad", (t) => m.setPaintProperty("route-draw", "line-gradient", gradient(t)), () => {
    m.setLayoutProperty("route-draw", "visibility", "none");
    m.setLayoutProperty("route", "visibility", "visible");
  });
}

/** 答案卡數過的服務點與醫院的顏色（跟 service-point、facility 兩個圖層同一組），地圖左下角的小圖例用 */
const SERVICE_LEGEND = [
  { label: "長者鄰舍中心", color: "#d97706" },
  { label: "普通科門診", color: "#2c6faf" },
  { label: "專科門診診所", color: "#6350e2" },
  { label: "醫院", color: PALETTE.teal },
];

/**
 * 方案畫面的圖層（bare）：要規劃的地方收起服務點與醫院點，只留要跨海取藥的社區的點；
 * 不用規劃的地方（services）留下答案卡數過的那三種服務點與醫院（2026-12-04：只畫一個區界，看不出「這裡取藥不用過海」在哪裡取）。
 * 畫出使用者所在的那一區與使用者的位置。
 */
function syncFocusLayers(m: MMap) {
  if (!m.getLayer("district-line")) return;
  const bare = !!props.bare;
  const services = !!props.services;
  for (const layer of ["service-point", "facility", "facility-halo"]) m.setLayoutProperty(layer, "visibility", bare && !services ? "none" : "visible");
  m.setFilter("service-point", bare && services ? ["in", ["get", "category"], ["literal", ["elderly-centre", "primary-clinic", "specialist-clinic"]]] : null);
  m.setFilter("need-dots", bare ? ["==", ["get", "ferry"], true] : null);
  m.setLayoutProperty("facility-label", "visibility", (bare && !services) || app.plan || app.preview ? "none" : "visible");
  const highlight: Feature | GeoJSON.FeatureCollection = props.highlight ? { type: "Feature", properties: {}, geometry: props.highlight } : EMPTY;
  source(m, "district")?.setData(highlight);
  if (props.userAt && maplibre) {
    // 位置要在加進地圖之前給（MapLibre 6 的 Marker 還沒有位置就加進去會在內部出錯）
    if (!userMarker) userMarker = new maplibre.Marker({ element: createUserMarker() }).setLngLat(props.userAt).addTo(m);
    else userMarker.setLngLat(props.userAt);
  } else if (userMarker) {
    userMarker.remove();
    userMarker = null;
  }
}

function fitAll(duration = 900) {
  map.value?.fitBounds(
    [
      [HK_BOUNDS[0], HK_BOUNDS[1]],
      [HK_BOUNDS[2], HK_BOUNDS[3]],
    ],
    { padding: padding(false, map.value), maxZoom: 12, duration },
  );
}

function clearHover(m: MMap) {
  if (app.hovered) m.setFeatureState({ source: "stpug", id: app.hovered.code }, { hover: false });
  app.hovered = null;
  tooltip.value.show = false;
}

type MoveEvent = MapMouseEvent & { features?: MapGeoJSONFeature[] };

function onCommunityMove(e: MoveEvent) {
  const m = map.value;
  const f = e.features?.[0];
  if (!m || !f) return;
  const code = String(f.properties?.code);
  const c = app.world?.communities.find((x) => x.code === code);
  if (!c) return;
  if (app.hovered?.code !== code) clearHover(m);
  facilityHover.value = null;
  serviceHover.value = null;
  m.setFeatureState({ source: "stpug", id: code }, { hover: true });
  app.hovered = c;
  tooltip.value = { x: e.point.x + 14, y: e.point.y + 14, show: true };
}

function onFacilityMove(e: MoveEvent) {
  const f = e.features?.[0];
  if (!f) return;
  serviceHover.value = null;
  facilityHover.value = { name: String(f.properties?.nameTc), cluster: String(f.properties?.clusterTc), kind: String(f.properties?.kind) };
  tooltip.value = { x: e.point.x + 14, y: e.point.y + 14, show: true };
}

function onServiceMove(e: MoveEvent) {
  const f = e.features?.[0];
  if (!f) return;
  facilityHover.value = null;
  serviceHover.value = {
    name: String(f.properties?.nameTc ?? ""),
    category: String(f.properties?.categoryTc ?? ""),
    detail: String(f.properties?.detail ?? f.properties?.addressTc ?? ""),
  };
  tooltip.value = { x: e.point.x + 14, y: e.point.y + 14, show: true };
}

/** 點空白處取消選取；點社區就選起來（手機沒有 hover，點一下是唯一的方式） */
function onMapClick(e: MoveEvent) {
  const m = map.value;
  if (!m) return;
  const hit = m.queryRenderedFeatures(e.point, { layers: ["stpug-fill"] })[0];
  const code = hit ? String(hit.properties?.code) : "";
  const wasManuallySelected = !app.selectedByAgent && app.selected.includes(code);
  app.selectedByAgent = false;
  app.selected = code && !wasManuallySelected ? [code] : [];
}

/** 沿著某一條航線飛無人機（時間與該航線的飛行分鐘成正比，設上下限） */
function animateDrone(legIndex: number) {
  cancelFlight?.();
  cancelFlight = null;
  const m = map.value;
  const leg = app.plan?.legs[legIndex];
  if (!m || !leg || (leg.method !== "direct" && leg.method !== "astar")) {
    if (drone) drone.getElement().style.display = "none";
    return;
  }
  if (!drone && maplibre) {
    const made = createDroneMarker();
    drone = new maplibre.Marker({ element: made.el }).setLngLat(leg.path[0]).addTo(m);
    droneHeading = made.heading;
  }
  if (!drone) return;
  drone.getElement().style.display = "";
  const duration = Math.min(12000, Math.max(3500, leg.droneMinutes * 450));
  let last = pointAlong(leg.path, 0);
  const marker = drone;
  // Lucide 的飛機原本朝右上（45 度），所以再補 45 度
  cancelFlight = tween(
    duration,
    "inOutSine",
    (t) => {
      const p = pointAlong(leg.path, t);
      const dx = p[0] - last[0];
      const dy = p[1] - last[1];
      if (Math.abs(dx) + Math.abs(dy) > 1e-9 && droneHeading) droneHeading.style.transform = `rotate(${(Math.atan2(-dy, dx) * 180) / Math.PI + 45}deg)`;
      last = p;
      marker.setLngLat(p);
    },
    () => {
      if (app.activeLeg === legIndex) app.activeLeg = -1;
    },
  );
}

onMounted(async () => {
  if (!container.value) return;
  try {
    const [maplibregl, land, places, far] = await Promise.all([
      lib,
      getJson<FeatureCollection>("land.geojson"),
      getJson<FeatureCollection>("places.geojson"),
      getJson<FeatureCollection>("land-far.geojson"),
    ]);
    maplibre = maplibregl;
    // Vite 把 worker 當成獨立的資產檔；不指定網址的話開發伺服器會去最佳化依賴裡找，找不到就整張地圖空白
    maplibregl.setWorkerUrl(workerUrl);
    const m = new maplibregl.Map({
      container: container.value,
      style: buildStyle(land, places, far),
      // 先給一個大概的中心，等面板量好高度、地圖載入之後再 fitAll() 把全港放進可視範圍（建構時的面板高度還不是最終值）
      center: [114.17, 22.34],
      zoom: 10.2,
      // 能捲到的範圍：北到廣東內陸、南到外海；西東兩側收到週邊陸地資料的裁切邊緣之內（界線外面沒有海岸線資料）
      maxBounds: [
        [113.3, 20.8],
        [115.0, 23.4],
      ],
      // 把全港塞進手機的可視範圍要縮到 8.5 左右；最遠到 8.3，再遠就會看到週邊陸地資料左右兩側的裁切邊
      minZoom: 8.3,
      maxZoom: 15.5,
      attributionControl: false,
      fadeDuration: 120,
      // 中文字用裝置自己的字型畫（iOS 與 macOS 的 PingFang、Windows 的微軟正黑體）：不必下載字型檔，也不會有缺字
      localIdeographFontFamily: '"PingFang TC", "PingFang HK", "Heiti TC", "Microsoft JhengHei", "Noto Sans CJK TC", sans-serif',
      // iPhone 螢幕是 3 倍像素：地圖按 2 倍畫就夠清楚，省下的運算讓拖曳跟手
      pixelRatio: Math.min(2, window.devicePixelRatio || 1),
    });
    map.value = m;
    // 把地圖掛到 window：自動檢查才能問它現在的縮放與範圍
    (window as unknown as { __map?: MMap }).__map = m;
    m.addControl(new maplibregl.ScaleControl({ unit: "metric", maxWidth: 72 }), "top-left");
    if (props.sidePanel) m.addControl(new maplibregl.NavigationControl({ visualizePitch: false, showCompass: false }), "bottom-left");
    function updateViewport() {
    const b = m.getBounds();
    app.viewport = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
  }
  m.on("moveend", updateViewport);
  m.on("load", () => {
      addOverlays(m);
      syncWorld(m);
      syncSelection(m);
      fitAll(0);
      syncFocusLayers(m);
      // 進到畫面之前就已經決定好的範圍（使用者所在的那一區）：地圖一畫好就飛過去
      if (app.bounds) m.fitBounds(app.bounds, { padding: padding(false, m), maxZoom: 12, duration: 0 });
      // 地圖載入完成前就已經有的航線（代理跑得比地圖快）也要畫出來
      syncRoutes(m);
      m.on("click", onMapClick);
      if (canHover) {
        m.on("mousemove", "stpug-fill", onCommunityMove);
        m.on("mouseleave", "stpug-fill", () => clearHover(m));
        m.on("mouseenter", "stpug-fill", () => (m.getCanvas().style.cursor = "pointer"));
        m.on("mouseleave", "stpug-fill", () => (m.getCanvas().style.cursor = ""));
        m.on("mousemove", "facility", onFacilityMove);
        m.on("mouseleave", "facility", () => {
          facilityHover.value = null;
          tooltip.value.show = false;
        });
        m.on("mouseenter", "facility", () => (m.getCanvas().style.cursor = "pointer"));
        m.on("mouseleave", "facility", () => (m.getCanvas().style.cursor = ""));
        m.on("mousemove", "service-point", onServiceMove);
        m.on("mouseleave", "service-point", () => {
          serviceHover.value = null;
          tooltip.value.show = false;
        });
        m.on("mouseenter", "service-point", () => (m.getCanvas().style.cursor = "pointer"));
        m.on("mouseleave", "service-point", () => (m.getCanvas().style.cursor = ""));
      }
      ready.value = true;
      app.mapReady = true;
      // 服務點也是第二順位：資料量小，但不影響第一屏；失敗時主功能仍然完整
      getJson<FeatureCollection>("service-points.geojson")
        .then((points) => {
          if (map.value !== m) return;
          source(m, "service-points")?.setData(points);
        })
        .catch(() => {});
      // 道路是第二順位：地圖畫出來之後才下載（約 300 KB，gzip 之後）。它只是參考，失敗也不影響任何功能。
      getJson<FeatureCollection>("roads.geojson")
        .then((roads) => {
          if (map.value !== m || m.getLayer("road-express")) return;
          m.addSource("roads", { type: "geojson", data: roads });
          for (const layer of roadLayers()) m.addLayer(layer, "label-region");
        })
        .catch(() => {});
    });
  } catch (error) {
    failed.value = `地圖載入失敗：${String(error)}`;
  }
});

watch(
  () => [app.world, app.metric],
  () => map.value && syncWorld(map.value),
);
watch(
  () => app.selected,
  () => map.value && syncSelection(map.value),
);
watch(planLike, () => map.value && syncRoutes(map.value));
watch(
  () => app.activeLeg,
  (i) => animateDrone(i),
);
watch(
  () => app.focus,
  (f) => f && map.value?.flyTo({ center: f.center, zoom: f.zoom, padding: { bottom: Math.min(props.inset, Math.max(0, map.value.getContainer().clientHeight - 200)), top: 40 }, duration: 1200, essential: true }),
);
watch(
  () => [props.bare, props.services, props.highlight, props.userAt] as const,
  () => map.value && syncFocusLayers(map.value),
);
watch(
  () => app.bounds,
  (b) => b && map.value?.fitBounds(b, { padding: padding(false, map.value), maxZoom: 12, duration: 900 }),
);

onBeforeUnmount(() => {
  window.clearInterval(dashTimer);
  window.clearTimeout(fitTimer);
  cancelDraw?.();
  cancelFlight?.();
  map.value?.remove();
});
</script>

<template>
  <div class="relative h-full w-full overflow-hidden bg-water">
    <!-- MapLibre 會把容器的 position 改成 relative，inset-0 就撐不開高度；所以外層負責大小，內層給它 -->
    <div class="h-full w-full">
      <div ref="container" class="h-full w-full"></div>
    </div>

    <div v-if="!ready && !failed" class="pointer-events-none absolute inset-0 grid place-items-center">
      <span class="flex items-center gap-2 rounded-full bg-card/95 px-4 py-2 text-sm text-muted shadow-card ring-1 ring-line">地圖載入中<span class="typing"><i></i><i></i><i></i></span></span>
    </div>
    <div v-else-if="failed" class="absolute inset-0 grid place-items-center p-8 text-center text-sm text-coral">{{ failed }}</div>

    <template v-if="ready">
      <!-- 圖例：色階與意思 -->
      <div v-if="!bare" class="map-legend pointer-events-none" :class="sidePanel ? 'bottom-3 left-14' : 'left-3 top-11'">
        <div class="flex items-center justify-between gap-3 text-xs text-muted">
          <span class="font-semibold text-ink">{{ app.metric === "share" ? "65 歲以上比例" : "65 歲以上人數" }}</span>
          <span class="flex shrink-0 items-center gap-1.5">
            <span>低</span>
            <span class="legend-bar" :style="{ background: `linear-gradient(90deg, ${(app.metric === 'share' ? SHARE_COLORS : ELDERLY_COLORS).join(', ')})` }"></span>
            <span>高</span>
          </span>
        </div>
        <div class="mt-2 flex items-start gap-2 border-t border-line pt-2 text-[11px] leading-4 text-muted">
          <span class="need-dot mt-0.5 shrink-0"></span>
          <span>1 點 = 100 位長者；紅色代表要跨海取藥</span>
        </div>
      </div>

      <!-- 不用規劃的地方：答案卡數過的那幾種服務點，在地圖上是哪幾個顏色 -->
      <div v-if="services" class="map-services pointer-events-none" data-testid="services-legend">
        <span v-for="item in SERVICE_LEGEND" :key="item.label"><i :style="{ background: item.color }"></i>{{ item.label }}</span>
      </div>

      <!-- 回到全港 -->
      <button
        type="button"
        class="map-button"
        :class="sidePanel ? 'bottom-3 right-[412px]' : bare ? 'right-3 top-3' : 'right-3 top-11'"
        aria-label="回到全港"
        title="回到全港"
        @click="fitAll()"
      >
        <Maximize :size="18" />
      </button>

      <a
        class="map-credit"
        :class="sidePanel ? 'bottom-[84px] left-3' : bare ? 'bottom-2 right-2' : 'right-2 top-2'"
        href="https://www.openstreetmap.org/copyright"
        target="_blank"
        rel="noopener"
      >
        © OpenStreetMap 貢獻者
      </a>
    </template>

    <div v-if="tooltip.show" class="map-tooltip" :style="{ left: `${tooltip.x}px`, top: `${tooltip.y}px` }">
      <template v-if="app.hovered">
        <div class="font-semibold">{{ app.hovered.displayName }}</div>
        <div class="num">65 歲及以上 {{ app.hovered.elderly.toLocaleString("en-US") }} 人（{{ (app.hovered.elderlyShare * 100).toFixed(1) }}%），區內共 {{ app.hovered.tPop.toLocaleString("en-US") }} 人</div>
        <div class="text-muted">
          最近的醫院：{{ app.hovered.nearestHospital.nameTc }}（{{ app.hovered.nearestHospital.distanceKm.toFixed(1) }} km{{ app.hovered.nearestHospital.sameLandmass ? "" : "，要過海" }}）
        </div>
        <div v-if="fmtServiceCounts(app.hovered.servicePoints)" class="text-teal">社區內服務點 {{ app.hovered.servicePoints.total }}：{{ fmtServiceCounts(app.hovered.servicePoints) }}</div>
        <div v-if="!app.hovered.roadConnected" class="mt-0.5 font-semibold text-coral">出入要搭船，取一次藥，來回約 {{ roundTripHours(app.hovered) }} 小時</div>
      </template>
      <template v-else-if="facilityHover">
        <div class="font-semibold">{{ facilityHover.name }}</div>
        <div class="text-muted">{{ facilityHover.cluster }} · {{ facilityHover.kind === "hospital" ? "醫院" : "機構" }}</div>
      </template>
      <template v-else-if="serviceHover">
        <div class="font-semibold">{{ serviceHover.name }}</div>
        <div class="text-muted">{{ serviceHover.category }}<span v-if="serviceHover.detail"> · {{ serviceHover.detail }}</span></div>
      </template>
    </div>
  </div>
</template>
