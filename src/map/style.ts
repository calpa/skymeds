import type { FeatureCollection } from "geojson";
import type { ExpressionSpecification, LayerSpecification, StyleSpecification, SymbolLayerSpecification } from "maplibre-gl";

/** 製圖配色：底圖安靜、對比夠，資料圖層才突出。與介面的顏色（src/styles.css）是同一組 */
export const PALETTE = {
  water: "#c6dbe4",
  land: "#f4f2ea",
  coast: "#8aa9b4",
  /** 香港以外、只拿來辨認位置的陸地：比香港的陸地暗一點、灰一點 */
  farLand: "#e3e4dc",
  farCoast: "#aebfc5",
  grid: "#5f8390",
  roadSecondary: "#e4ddd0",
  roadPrimary: "#d4c9b5",
  roadExpress: "#bfa883",
  rail: "#9aa9aa",
  label: "#3a4c53",
  labelWater: "#4f7f90",
  teal: "#056f68",
  amber: "#9a5a12",
  coral: "#b83b37",
  ink: "#15262b",
  /** AI 代理的身分色（據點標記的光暈） */
  agent: "#6350e2",
};

/** 地圖上的文字都是中文，由裝置自己的字型畫（Map 的 localIdeographFontFamily），所以不需要字型檔 */
export const LABEL_FONT = ["Noto Sans TC"];

/** 長者比例的五級（由淺到深） */
export const SHARE_COLORS = ["#e3f1ef", "#bfe0dc", "#8fcac3", "#4faea4", "#056f68"];
export const SHARE_BREAKS = [0.15, 0.2, 0.25, 0.3];

/** 長者人數的五級（人） */
export const ELDERLY_COLORS = ["#f3f6f5", "#cfe3e0", "#8fcac3", "#3f9d93", "#075f59"];
export const ELDERLY_BREAKS = [1000, 3000, 6000, 10000];

/** 香港陸地資料的北界（scripts/data/build.ts 的 CLIP_BOX）：北邊一整條土色從這裡往上接 */
const HK_LAND_NORTH = 22.6;

export function fillExpression(metric: "share" | "elderly"): ExpressionSpecification {
  if (metric === "share") {
    return ["step", ["/", ["get", "elderly"], ["max", ["get", "tPop"], 1]], ...interleave(SHARE_BREAKS, SHARE_COLORS)] as unknown as ExpressionSpecification;
  }
  return ["step", ["get", "elderly"], ...interleave(ELDERLY_BREAKS, ELDERLY_COLORS)] as unknown as ExpressionSpecification;
}

function interleave(breaks: number[], colors: string[]): unknown[] {
  const out: unknown[] = [colors[0]];
  breaks.forEach((b, i) => out.push(b, colors[i + 1]));
  return out;
}

function rectangle(west: number, south: number, east: number, north: number): FeatureCollection {
  return {
    type: "FeatureCollection",
    features: [{ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [[[west, south], [east, south], [east, north], [west, north], [west, south]]] } }],
  };
}

/** 經緯網（每 0.05 度一條，約 5 公里）：底圖不靠外界圖磚之後，靠它保留方位感 */
function graticule(step = 0.05): FeatureCollection {
  const west = 113.2;
  const east = 115.0;
  const south = 21.6;
  const north = 23.4;
  const features: GeoJSON.Feature[] = [];
  for (let i = 0; west + i * step <= east; i++) {
    const lng = +(west + i * step).toFixed(3);
    features.push({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [[lng, south], [lng, north]] } });
  }
  for (let i = 0; south + i * step <= north; i++) {
    const lat = +(south + i * step).toFixed(3);
    features.push({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [[west, lat], [east, lat]] } });
  }
  return { type: "FeatureCollection", features };
}

const labelPaint: SymbolLayerSpecification["paint"] = {
  "text-color": ["match", ["get", "kind"], "island", PALETTE.labelWater, PALETTE.label],
  "text-halo-color": "#ffffff",
  "text-halo-width": 1.3,
  "text-halo-blur": 0.3,
};

function labelLayer(id: string, filter: ExpressionSpecification, layout: SymbolLayerSpecification["layout"], zoom: { min?: number; max?: number } = {}): SymbolLayerSpecification {
  return {
    id,
    type: "symbol",
    source: "places",
    filter,
    ...(zoom.min === undefined ? {} : { minzoom: zoom.min }),
    ...(zoom.max === undefined ? {} : { maxzoom: zoom.max }),
    layout: { "text-field": ["get", "name"], "text-font": LABEL_FONT, "symbol-sort-key": ["get", "rank"], ...layout },
    paint: labelPaint,
  };
}

/**
 * 底圖完全來自自己整理的資料（海岸線、地名；道路慢一步再加），不向任何第三方要圖磚或字型：
 * 手機在任何網路下都是秒開，也不會因為別人的圖磚服務慢或擋人而開天窗。
 *
 * 縮到看得到全港時，畫面北邊是廣東的陸地。層次由下到上：北邊一整條土色（內陸）→ 週邊陸地（粗略，已經扣掉香港境內）
 * → 香港自己的精細海岸線。兩份資料都沿著香港的邊境相接，不會疊出兩條線。
 */
export function buildStyle(land: FeatureCollection, places: FeatureCollection, far: FeatureCollection): StyleSpecification {
  return {
    version: 8,
    sources: {
      "far-strip": { type: "geojson", data: rectangle(112.5, HK_LAND_NORTH, 116.5, 24.4) },
      "land-far": { type: "geojson", data: far },
      land: { type: "geojson", data: land },
      grid: { type: "geojson", data: graticule() },
      places: { type: "geojson", data: places },
    },
    layers: [
      { id: "background", type: "background", paint: { "background-color": PALETTE.water } },
      // 經緯網壓在所有陸地之下：只在海面上看得到
      { id: "grid", type: "line", source: "grid", paint: { "line-color": PALETTE.grid, "line-opacity": 0.22, "line-width": 1, "line-dasharray": [1, 4] }, layout: { "line-cap": "round" } },
      { id: "far-strip", type: "fill", source: "far-strip", paint: { "fill-color": PALETTE.farLand } },
      { id: "far-land", type: "fill", source: "land-far", paint: { "fill-color": PALETTE.farLand } },
      { id: "far-coast", type: "line", source: "land-far", paint: { "line-color": PALETTE.farCoast, "line-width": 0.7 } },
      { id: "land", type: "fill", source: "land", paint: { "fill-color": PALETTE.land } },
      { id: "coast", type: "line", source: "land", paint: { "line-color": PALETTE.coast, "line-width": ["interpolate", ["linear"], ["zoom"], 9, 0.8, 14, 1.6] } },
      // 道路與鐵路（roadLayers）等資料下載完再插在 label-region 之前
      // 「香港」兩個字只在看得到全港時出現
      labelLayer("label-region", ["==", ["get", "tier"], 0], { "text-size": 13, "text-letter-spacing": 0.4, "text-padding": 8 }, { max: 9.8 }),
      // 島名從最遠就顯示（離島是這個原型的主角）；市鎮與社區到第 10 級才出現，縮到全港時不會滿都是字
      labelLayer("label-islands", ["all", ["==", ["get", "tier"], 1], ["==", ["get", "kind"], "island"]], { "text-size": 11, "text-letter-spacing": 0.15, "text-padding": 4 }),
      labelLayer(
        "label-places",
        ["all", ["==", ["get", "tier"], 1], ["!=", ["get", "kind"], "island"]],
        {
          "text-size": ["interpolate", ["linear"], ["zoom"], 10, 10.5, 14, 12.5],
          "text-padding": 5,
        },
        { min: 10 },
      ),
      labelLayer("label-local", ["==", ["get", "tier"], 2], { "text-size": 10.5, "text-padding": 3 }, { min: 12.3 }),
    ],
  };
}

/** 主要道路與鐵路：只拿來辨認位置，畫得比資料圖層淡 */
export function roadLayers(): LayerSpecification[] {
  const round = { "line-cap": "round" as const, "line-join": "round" as const };
  return [
    {
      id: "road-secondary",
      type: "line",
      source: "roads",
      filter: ["==", ["get", "kind"], "secondary"],
      minzoom: 10.6,
      layout: round,
      paint: { "line-color": PALETTE.roadSecondary, "line-width": ["interpolate", ["linear"], ["zoom"], 10.6, 0.3, 13, 1.2, 16, 3] },
    },
    {
      id: "road-primary",
      type: "line",
      source: "roads",
      filter: ["==", ["get", "kind"], "primary"],
      minzoom: 9.6,
      layout: round,
      paint: { "line-color": PALETTE.roadPrimary, "line-width": ["interpolate", ["linear"], ["zoom"], 9.6, 0.4, 13, 1.9, 16, 4.5] },
    },
    {
      id: "rail",
      type: "line",
      source: "roads",
      filter: ["==", ["get", "kind"], "rail"],
      minzoom: 10.2,
      paint: {
        "line-color": PALETTE.rail,
        "line-width": ["interpolate", ["linear"], ["zoom"], 10.2, 0.6, 13, 1.4, 16, 2.2],
        "line-dasharray": [3, 2],
      },
    },
    {
      id: "road-express-casing",
      type: "line",
      source: "roads",
      filter: ["in", ["get", "kind"], ["literal", ["motorway", "trunk"]]],
      minzoom: 11.5,
      layout: round,
      paint: { "line-color": "#ffffff", "line-width": ["interpolate", ["linear"], ["zoom"], 11.5, 2.4, 13, 4.4, 16, 9.5] },
    },
    {
      id: "road-express",
      type: "line",
      source: "roads",
      filter: ["in", ["get", "kind"], ["literal", ["motorway", "trunk"]]],
      minzoom: 9,
      layout: round,
      paint: { "line-color": PALETTE.roadExpress, "line-width": ["interpolate", ["linear"], ["zoom"], 9, 0.8, 13, 2.6, 16, 7] },
    },
  ];
}
