// 純幾何計算：沒有框架、沒有地圖相依，前端、Worker 與測試共用。
import type { BBox, LngLat } from "../types";
import type { MultiPolygon, Polygon, Position } from "geojson";

const EARTH_RADIUS_M = 6371008.8;
const DEG = Math.PI / 180;

/** 兩點的球面距離（公尺） */
export function distanceM(a: LngLat, b: LngLat): number {
  const lat1 = a[1] * DEG;
  const lat2 = b[1] * DEG;
  const dLat = (b[1] - a[1]) * DEG;
  const dLng = (b[0] - a[0]) * DEG;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function distanceKm(a: LngLat, b: LngLat): number {
  return distanceM(a, b) / 1000;
}

/** 折線總長（公里） */
export function pathLengthKm(path: LngLat[]): number {
  let total = 0;
  for (let i = 1; i < path.length; i++) total += distanceM(path[i - 1], path[i]);
  return total / 1000;
}

export function bearingDeg(from: LngLat, to: LngLat): number {
  const lat1 = from[1] * DEG;
  const lat2 = to[1] * DEG;
  const dLng = (to[0] - from[0]) * DEG;
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return ((Math.atan2(y, x) / DEG) + 360) % 360;
}

export function destination(from: LngLat, bearing: number, distM: number): LngLat {
  const d = distM / EARTH_RADIUS_M;
  const lat1 = from[1] * DEG;
  const lng1 = from[0] * DEG;
  const b = bearing * DEG;
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(b));
  const lng2 = lng1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat2));
  return [((lng2 / DEG) + 540) % 360 - 180, lat2 / DEG];
}

/** 以固定的間距（公尺）在折線上取樣，頭尾都包含 */
export function samplePath(path: LngLat[], stepM: number): LngLat[] {
  const out: LngLat[] = [];
  if (path.length === 0) return out;
  out.push(path[0]);
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1];
    const b = path[i];
    const length = distanceM(a, b);
    const steps = Math.max(1, Math.ceil(length / stepM));
    for (let k = 1; k <= steps; k++) {
      const t = k / steps;
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}

export function bboxOfPoints(points: LngLat[]): BBox {
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const [lng, lat] of points) {
    if (lng < west) west = lng;
    if (lat < south) south = lat;
    if (lng > east) east = lng;
    if (lat > north) north = lat;
  }
  return [west, south, east, north];
}

export function bboxIntersects(a: BBox, b: BBox): boolean {
  return a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
}

export function pointInBBox(pt: LngLat, box: BBox): boolean {
  return pt[0] >= box[0] && pt[0] <= box[2] && pt[1] >= box[1] && pt[1] <= box[3];
}

/** 射線法：點是否在環內（邊界上的點不算） */
export function pointInRing(pt: LngLat, ring: LngLat[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** 取多邊形裡面積最大的那一塊，用鞋帶公式算面心（短距離的區域分析夠用） */
export function centroidOfGeometry(geometry: Polygon | MultiPolygon): LngLat {
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  let best: LngLat = [0, 0];
  let bestArea = 0;
  for (const polygon of polygons) {
    const outer = polygon[0] as LngLat[];
    const ring = outer[0][0] === outer[outer.length - 1][0] && outer[0][1] === outer[outer.length - 1][1] ? outer : [...outer, outer[0]];
    let twice = 0;
    let cx = 0;
    let cy = 0;
    for (let i = 0; i < ring.length - 1; i++) {
      const cross = ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
      twice += cross;
      cx += (ring[i][0] + ring[i + 1][0]) * cross;
      cy += (ring[i][1] + ring[i + 1][1]) * cross;
    }
    const area = Math.abs(twice) / 2;
    if (area > bestArea && twice !== 0) {
      bestArea = area;
      best = [cx / (3 * twice), cy / (3 * twice)];
    }
  }
  if (bestArea === 0 && polygons.length > 0 && polygons[0].length > 0) {
    const first = (polygons[0][0] as Position[])[0];
    return [first[0], first[1]];
  }
  return best;
}

export function bboxOfGeometry(geometry: Polygon | MultiPolygon): BBox {
  const points: LngLat[] = [];
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  for (const polygon of polygons) for (const ring of polygon) for (const p of ring) points.push([p[0], p[1]]);
  return bboxOfPoints(points);
}

/**
 * 局部等距投影（公尺）。香港緯度跨度不到半度，這個近似的誤差在千分之一以內，
 * 只用於航線搜尋的網格與面積估算，顯示時一律用經緯度。
 */
export function projector(latRef: number) {
  const kx = 111_320 * Math.cos(latRef * DEG);
  const ky = 110_540;
  return {
    toXY: (p: LngLat): [number, number] => [p[0] * kx, p[1] * ky],
    toLngLat: (x: number, y: number): LngLat => [x / kx, y / ky],
  };
}

export function roundPoint(p: LngLat, digits = 5): LngLat {
  const k = 10 ** digits;
  return [Math.round(p[0] * k) / k, Math.round(p[1] * k) / k];
}
