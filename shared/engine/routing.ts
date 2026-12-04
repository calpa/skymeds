// 航線規劃：先從起降點走到最近的可飛海面（爬升走廊，這一段在陸地上空），之後全程在海面：
// 兩點之間全程可飛就直飛；會經過陸地或示意禁飛區時，用 A* 在網格上繞過去。
// 這是規劃工具的輸出，不是任何單位批准的飛行航線。
import { DRONE, HK_BOUNDS, NO_FLY_ZONES } from "./assumptions";
import { bearingDeg, bboxOfPoints, destination, distanceKm, distanceM, pathLengthKm, pointInRing, projector, roundPoint, samplePath } from "./geo";
import type { GeoWorld } from "./world";
import type { LngLat } from "../types";

export interface RouteOptions {
  clearanceM?: number;
  cellSizeM?: number;
  padRadiusM?: number;
  /** 爬升走廊的上限（公尺）：起降點到最近可飛海面的距離超過這個值，就當成這裡飛不出去 */
  climbOutMaxM?: number;
}

export interface RouteResult {
  path: LngLat[];
  distanceKm: number;
  minutes: number;
  method: "direct" | "astar" | "blocked";
  detail: string;
  expanded: number;
  samples: number;
  landHits: number;
  /** 爬升走廊的總長（公尺）：起降點到海面、海面到起降點，這兩段在陸地上空 */
  corridorM: number;
}

/** 最小堆積（A* 的開放清單） */
class Heap {
  private readonly f: number[] = [];
  private readonly v: number[] = [];

  get size() {
    return this.v.length;
  }

  push(f: number, value: number) {
    this.f.push(f);
    this.v.push(value);
    let i = this.v.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.f[parent] <= this.f[i]) break;
      [this.f[parent], this.f[i]] = [this.f[i], this.f[parent]];
      [this.v[parent], this.v[i]] = [this.v[i], this.v[parent]];
      i = parent;
    }
  }

  pop(): number {
    const top = this.v[0];
    const lastF = this.f.pop() as number;
    const lastV = this.v.pop() as number;
    if (this.v.length > 0) {
      this.f[0] = lastF;
      this.v[0] = lastV;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let smallest = i;
        if (l < this.v.length && this.f[l] < this.f[smallest]) smallest = l;
        if (r < this.v.length && this.f[r] < this.f[smallest]) smallest = r;
        if (smallest === i) break;
        [this.f[smallest], this.f[i]] = [this.f[i], this.f[smallest]];
        [this.v[smallest], this.v[i]] = [this.v[i], this.v[smallest]];
        i = smallest;
      }
    }
    return top;
  }
}

const DIRECTIONS = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, Math.SQRT2],
  [1, -1, Math.SQRT2],
  [-1, 1, Math.SQRT2],
  [-1, -1, Math.SQRT2],
] as const;

export class Router {
  constructor(private readonly world: GeoWorld) {}

  inNoFly(pt: LngLat): boolean {
    return NO_FLY_ZONES.some((zone) => pointInRing(pt, zone.ring));
  }

  /** 這個點是可飛的海面：不在陸地上、不在示意禁飛區內、周圍 clearanceM 公尺沒有陸地 */
  isFlyableWater(pt: LngLat, clearanceM: number): boolean {
    return !this.inNoFly(pt) && !this.world.landIndex.at(pt) && this.world.landIndex.clear(pt, clearanceM);
  }

  /** 一段航線是否全程是可飛的海面 */
  segmentClear(a: LngLat, b: LngLat, clearanceM: number): boolean {
    const step = Math.max(40, Math.min(clearanceM, 100));
    for (const pt of samplePath([a, b], step)) if (!this.isFlyableWater(pt, clearanceM)) return false;
    return true;
  }

  /**
   * 起降點的出海候選點：以起降點為中心找可飛的海面，而且往另一端方向 600 公尺也暢通
   * （排除被陸地圍住的避風塘）。由近到遠、方向愈接近另一端愈優先，最多回 limit 個。
   */
  exitCandidates(point: LngLat, toward: LngLat, clearanceM: number, maxM: number, limit = 4): LngLat[] {
    const direct = bearingDeg(point, toward);
    const diff = (x: number) => Math.min(Math.abs(x - direct), 360 - Math.abs(x - direct));
    const found: { p: LngLat; score: number }[] = [];
    for (let d = 200; d <= maxM; d += 100) {
      for (let b = 0; b < 360; b += 15) {
        const p = destination(point, b, d);
        if (!this.isFlyableWater(p, clearanceM)) continue;
        if (!this.segmentClear(p, destination(p, direct, 600), clearanceM)) continue;
        found.push({ p, score: d + diff(b) * 6 });
      }
    }
    found.sort((a, b) => a.score - b.score);
    const out: LngLat[] = [];
    for (const { p } of found) {
      if (out.some((q) => distanceM(q, p) < 300)) continue;
      out.push(p);
      if (out.length >= limit) break;
    }
    return out;
  }

  plan(origin: LngLat, dest: LngLat, options: RouteOptions = {}): RouteResult {
    const clearanceM = options.clearanceM ?? DRONE.clearanceM;
    const cellSizeM = options.cellSizeM ?? DRONE.cellSizeM;
    const padRadiusM = options.padRadiusM ?? DRONE.padRadiusM;
    const climbOutMaxM = options.climbOutMaxM ?? DRONE.climbOutMaxM;
    const blockedResult = (detail: string): RouteResult => ({
      path: [origin, dest],
      distanceKm: distanceKm(origin, dest),
      minutes: NaN,
      method: "blocked",
      detail,
      expanded: 0,
      samples: 0,
      landHits: 0,
      corridorM: 0,
    });

    const fromExits = this.exitCandidates(origin, dest, clearanceM, climbOutMaxM);
    if (fromExits.length === 0) return blockedResult(`起飛點 ${climbOutMaxM} 公尺內找不到可飛的海面（可能離海太遠、被陸地圍住，或在示意禁飛區內）。`);
    const toExits = this.exitCandidates(dest, origin, clearanceM, climbOutMaxM);
    if (toExits.length === 0) return blockedResult(`降落地點 ${climbOutMaxM} 公尺內找不到可飛的海面（可能離海太遠、被陸地圍住，或在示意禁飛區內）。`);

    // 兩端的出海點依（爬升走廊總長）由短到長配對，最多試 6 組，第一組繞得過去的就用它
    const pairs = fromExits.flatMap((a) => toExits.map((b) => ({ a, b }))).sort(
      (x, y) => distanceM(origin, x.a) + distanceM(dest, x.b) - (distanceM(origin, y.a) + distanceM(dest, y.b)),
    );
    let exitOrigin = pairs[0].a;
    let exitDest = pairs[0].b;
    let water: LngLat[] = [exitOrigin, exitDest];
    let method: RouteResult["method"] = "direct";
    let detail = "出海之後全程是可飛的海面，直飛。";
    let expanded = 0;
    let ok = false;
    // 第一輪的搜尋範圍不夠大（繞遠路繞不出去）時，把範圍放大一倍再試一輪
    for (const scale of [1, 2]) {
      for (const [i, pair] of pairs.entries()) {
        if (i >= 6) break;
        exitOrigin = pair.a;
        exitDest = pair.b;
        if (this.segmentClear(exitOrigin, exitDest, clearanceM)) {
          water = [exitOrigin, exitDest];
          method = "direct";
          detail = "出海之後全程是可飛的海面，直飛。";
          ok = true;
          break;
        }
        const found = this.astar(exitOrigin, exitDest, clearanceM, cellSizeM, padRadiusM, scale);
        expanded += found.expanded;
        if (found.path) {
          water = this.smooth(found.path, clearanceM);
          method = "astar";
          detail = `出海後的直線會經過陸地或示意禁飛區，用 A* 在 ${Math.round(found.cell)} 公尺的網格上繞行（展開 ${found.expanded} 格）。`;
          ok = true;
          break;
        }
      }
      if (ok) break;
    }
    if (!ok) return blockedResult("試了幾組出海點，都找不到全程在海面、繞得過去的航線。");
    const corridorM = distanceM(origin, exitOrigin) + distanceM(exitDest, dest);
    if (corridorM > 1) detail = `起降點到海面之間的爬升走廊 ${Math.round(corridorM)} 公尺在陸地上空，不計陸地淨空。` + detail;

    const path = [origin, ...water, dest].map((p) => roundPoint(p));
    // 成品驗證：在海面那一段每 50 公尺取樣，數有幾個點不是可飛的海面
    let samples = 0;
    let landHits = 0;
    for (const pt of samplePath(water, 50)) {
      samples++;
      if (this.world.landIndex.at(pt) || this.inNoFly(pt)) landHits++;
    }
    const km = pathLengthKm(path);
    const minutes = (km / DRONE.cruiseKmh) * 60 + DRONE.fixedMinutes;
    return {
      path,
      distanceKm: Math.round(km * 100) / 100,
      minutes: Math.round(minutes * 10) / 10,
      method,
      detail,
      expanded,
      samples,
      landHits,
      corridorM: Math.round(corridorM),
    };
  }

  /** 把多邊形用掃描線填進網格 */
  private rasterize(ring: LngLat[], value: number, blocked: Uint8Array, cols: number, rows: number, x0: number, y0: number, cell: number, proj: ReturnType<typeof projector>) {
    const pts = ring.map(proj.toXY);
    for (let r = 0; r < rows; r++) {
      const y = y0 + (r + 0.5) * cell;
      const xs: number[] = [];
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const yi = pts[i][1];
        const yj = pts[j][1];
        if (yi > y !== yj > y) {
          const xi = pts[i][0];
          const xj = pts[j][0];
          xs.push(xj + ((y - yj) * (xi - xj)) / (yi - yj));
        }
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const c0 = Math.max(0, Math.ceil((xs[k] - x0) / cell - 0.5));
        const c1 = Math.min(cols - 1, Math.floor((xs[k + 1] - x0) / cell - 0.5));
        for (let c = c0; c <= c1; c++) blocked[r * cols + c] = value;
      }
    }
  }

  private astar(start: LngLat, goal: LngLat, clearanceM: number, cellSizeM: number, padRadiusM: number, scale = 1): { path: LngLat[] | null; detail: string; expanded: number; cell: number } {
    const span = bboxOfPoints([start, goal]);
    const padX = Math.max(0.08, (span[2] - span[0]) * 0.3) * scale;
    const padY = Math.max(0.08, (span[3] - span[1]) * 0.3) * scale;
    const west = Math.max(HK_BOUNDS[0], span[0] - padX);
    const south = Math.max(HK_BOUNDS[1], span[1] - padY);
    const east = Math.min(HK_BOUNDS[2], span[2] + padX);
    const north = Math.min(HK_BOUNDS[3], span[3] + padY);
    const proj = projector((south + north) / 2);
    const [x0, y0] = proj.toXY([west, south]);
    const [x1, y1] = proj.toXY([east, north]);
    let cell = cellSizeM;
    let cols = Math.ceil((x1 - x0) / cell) + 1;
    let rows = Math.ceil((y1 - y0) / cell) + 1;
    // 視窗太大就放粗網格，避免一次配置太多記憶體
    while (cols * rows > 600_000) {
      cell *= 1.5;
      cols = Math.ceil((x1 - x0) / cell) + 1;
      rows = Math.ceil((y1 - y0) / cell) + 1;
    }
    // 1＝陸地（連同淨空），2＝示意禁飛區
    const blocked = new Uint8Array(cols * rows);
    const window: [number, number, number, number] = [west, south, east, north];
    for (const land of this.world.landIndex.inWindow(window)) this.rasterize(land.ring, 1, blocked, cols, rows, x0, y0, cell, proj);
    for (const zone of NO_FLY_ZONES) this.rasterize(zone.ring, 2, blocked, cols, rows, x0, y0, cell, proj);
    // 淨空：陸地往外長 n 格（正方形膨脹，比圓形保守）
    const n = Math.ceil(clearanceM / cell);
    for (let pass = 0; pass < n; pass++) {
      const next = blocked.slice();
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const i = r * cols + c;
          if (blocked[i] !== 0) continue;
          if ((c > 0 && blocked[i - 1] === 1) || (c < cols - 1 && blocked[i + 1] === 1) || (r > 0 && blocked[i - cols] === 1) || (r < rows - 1 && blocked[i + cols] === 1)) next[i] = 1;
        }
      }
      blocked.set(next);
    }
    // 起終點已經是可飛的海面，但它們所在的格子可能被淨空膨脹波及：半徑內的陸地標記解除（禁飛區不解除）
    const freeCell = (p: LngLat): [number, number] | null => {
      const [px, py] = proj.toXY(p);
      const cr = Math.floor((py - y0) / cell);
      const cc = Math.floor((px - x0) / cell);
      const reach = Math.ceil((padRadiusM + clearanceM + 2 * cell) / cell);
      let best: [number, number] | null = null;
      let bestD = Infinity;
      for (let r = cr - reach; r <= cr + reach; r++) {
        for (let c = cc - reach; c <= cc + reach; c++) {
          if (r < 0 || c < 0 || r >= rows || c >= cols) continue;
          const d = Math.hypot(x0 + (c + 0.5) * cell - px, y0 + (r + 0.5) * cell - py);
          if (d > padRadiusM + clearanceM + 2 * cell) continue;
          const i = r * cols + c;
          if (blocked[i] === 1) blocked[i] = 0;
          if (blocked[i] === 0 && d < bestD) {
            bestD = d;
            best = [c, r];
          }
        }
      }
      return best;
    };
    const from = freeCell(start);
    const to = freeCell(goal);
    if (!from || !to) return { path: null, detail: "出海點落在示意禁飛區內，無法規劃。", expanded: 0, cell };

    const g = new Float64Array(cols * rows).fill(Infinity);
    const came = new Int32Array(cols * rows).fill(-1);
    const closed = new Uint8Array(cols * rows);
    const startIndex = from[1] * cols + from[0];
    const goalIndex = to[1] * cols + to[0];
    const heuristic = (c: number, r: number) => {
      const dx = Math.abs(c - to[0]);
      const dy = Math.abs(r - to[1]);
      return (Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy)) * cell;
    };
    const heap = new Heap();
    g[startIndex] = 0;
    heap.push(heuristic(from[0], from[1]), startIndex);
    let expanded = 0;
    let found = false;
    while (heap.size > 0) {
      const current = heap.pop();
      if (closed[current]) continue;
      closed[current] = 1;
      expanded++;
      if (current === goalIndex) {
        found = true;
        break;
      }
      const cc = current % cols;
      const cr = (current - cc) / cols;
      for (const [dx, dy, cost] of DIRECTIONS) {
        const c = cc + dx;
        const r = cr + dy;
        if (c < 0 || r < 0 || c >= cols || r >= rows) continue;
        const i = r * cols + c;
        if (blocked[i] || closed[i]) continue;
        // 斜走不可以穿過兩個被擋住格子的夾角
        if (dx !== 0 && dy !== 0 && (blocked[cr * cols + c] || blocked[r * cols + cc])) continue;
        const tentative = g[current] + cost * cell;
        if (tentative < g[i]) {
          g[i] = tentative;
          came[i] = current;
          heap.push(tentative + heuristic(c, r), i);
        }
      }
    }
    if (!found) return { path: null, detail: "在搜尋範圍內找不到全程在海面、繞得過去的航線。", expanded, cell };
    const cells: [number, number][] = [];
    for (let i = goalIndex; i !== -1; i = came[i]) cells.push([i % cols, Math.floor(i / cols)]);
    cells.reverse();
    const path: LngLat[] = [start, ...cells.map(([c, r]) => proj.toLngLat(x0 + (c + 0.5) * cell, y0 + (r + 0.5) * cell)), goal];
    return { path, detail: "", expanded, cell };
  }

  /** 能直視就直飛：從目前的點往後找最遠的、中間全程可飛的點 */
  private smooth(path: LngLat[], clearanceM: number): LngLat[] {
    if (path.length <= 2) return path;
    const out: LngLat[] = [path[0]];
    let i = 0;
    while (i < path.length - 1) {
      let j = Math.min(path.length - 1, i + 80);
      while (j > i + 1 && !this.segmentClear(path[i], path[j], clearanceM)) j--;
      out.push(path[j]);
      i = j;
    }
    return out;
  }
}

/** 以直線距離估計的無人機飛行時間（分鐘）；用來快速比較候選據點 */
export function straightLineMinutes(a: LngLat, b: LngLat): number {
  return (distanceKm(a, b) / DRONE.cruiseKmh) * 60 + DRONE.fixedMinutes;
}

/** 以方位描述兩點的相對位置（給文字報告用） */
export function describeBearing(a: LngLat, b: LngLat): string {
  const names = ["北", "東北", "東", "東南", "南", "西南", "西", "西北"];
  return names[Math.round(bearingDeg(a, b) / 45) % 8];
}

/** 沿著路線走一段比例之後的位置（動畫用） */
export function pointAlong(path: LngLat[], fraction: number): LngLat {
  const total = pathLengthKm(path);
  if (path.length === 0 || total === 0) return path[0] ?? [0, 0];
  let target = Math.max(0, Math.min(1, fraction)) * total;
  for (let i = 1; i < path.length; i++) {
    const km = distanceKm(path[i - 1], path[i]);
    if (target <= km || i === path.length - 1) {
      const t = km > 0 ? Math.min(1, target / km) : 0;
      return [path[i - 1][0] + (path[i][0] - path[i - 1][0]) * t, path[i - 1][1] + (path[i][1] - path[i - 1][1]) * t];
    }
    target -= km;
  }
  return path[path.length - 1];
}

export { destination };
