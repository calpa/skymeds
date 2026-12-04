// 整個應用程式的狀態：資料載入、選取、方案、代理的對話紀錄。沒有別的狀態庫，一個 reactive 物件就夠。
import { computed, markRaw, reactive } from "vue";
import type { FeatureCollection, MultiPolygon, Polygon } from "geojson";
import { askTarget, bboxOfGeometry, locate, namesHospital, planFromIntent, promptForPlace, reviveWorld, Router, whereFromPlace as engineWhereFromPlace } from "../../shared/engine";
import type { GeoWorld } from "../../shared/engine";
import type { AgentResponse, AgentStep, CommunityProfile, DeliveryPlan, District, LngLat, RoutePreview, ValidationReport } from "../../shared/types";
import type { LandRing } from "../../shared/engine";
import { fetchWorld } from "../lib/worldLoader";
import { requestPlanStream } from "../lib/api";

/** 一打開先問你在哪裡（ask）；選好才進到方案（plan）。探索、比較、關於是次要的功能 */
export type Module = "ask" | "plan" | "discover" | "compare" | "about";
export type Metric = "share" | "elderly";

/** 使用者說自己在哪裡：地名、所在的陸地與地區。用瀏覽器定位時多帶座標：只留在本機，不會上傳、不寫進網址 */
export interface Where {
  place: string;
  /** 所在的陸地（坪洲、大嶼山）；只選了地區的時候是空字串 */
  landmass: string;
  district: string;
  point?: LngLat;
  via: "gps" | "picker";
  /** 這個地方要過海、或出入靠渡輪：進到方案畫面就開始規劃 */
  needsPlan: boolean;
}

/** 瀏覽器定位的狀態：進行中，或沒有成功的原因 */
export type Locating = "" | "pending" | "denied" | "unavailable" | "outside" | "failed";

export interface FocusRequest {
  center: LngLat;
  zoom: number;
  /** 每次要求的流水號，同一個地點連點兩次也會再飛一次 */
  nonce: number;
}

/** 代理的對話紀錄：模型說的一句話，或一次工具呼叫 */
export interface LogEntry {
  id: number;
  kind: "thought" | "tool" | "note";
  text: string;
  /** 模型為這一步想了多久 */
  ms?: number;
  step?: AgentStep;
}

export interface AppState {
  /** 目前在看的畫面。一打開先問你在哪裡 */
  module: Module;
  metric: Metric;
  world: GeoWorld | null;
  /** 民政事務總署的十八區界線：選地區、定位對到地區都靠它 */
  districts: District[] | null;
  loadError: string;
  /** 地圖已經畫出來（MapLibre 是慢一步才載入的） */
  mapReady: boolean;
  /** 「資料與限制」面板開著 */
  showInfo: boolean;
  /** 選取的小合併組代碼 */
  selected: string[];
  hovered: CommunityProfile | null;
  focus: FocusRequest | null;
  /** 要求地圖飛到某個範圍（例如使用者所在的那一區） */
  bounds: [LngLat, LngLat] | null;
  plan: DeliveryPlan | null;
  validation: ValidationReport | null;
  steps: AgentStep[];
  /** 代理邊跑邊寫下的紀錄（模型說的話與工具呼叫，依先後順序） */
  log: LogEntry[];
  rationale: string;
  model: string;
  running: boolean;
  /** 代理此刻在做什麼（執行中的狀態列顯示這一句） */
  status: string;
  /** 這一輪開始執行的時間（計時器用） */
  startedAt: number;
  finishedAt: number;
  error: string | null;
  /** 正在播放的航線（legs 的索引；-1 代表沒有） */
  activeLeg: number;
  /** 輸入框裡的需求（換畫面，或從地圖上的社區帶入時保留） */
  draftPrompt: string;
  /** 從別的地方交接過來：切到方案之後自動開跑 */
  autoRun: boolean;
  /** 地圖目前的可視範圍 [minLng, minLat, maxLng, maxLat]；探索頁的數字跟著它即時重算 */
  viewport: [number, number, number, number] | null;
  /** 代理還在跑的時候，工具已經規劃出來的航線：地圖先畫，不必等整輪結束 */
  preview: RoutePreview | null;
  /** 選取是代理查人口時自動亮的（不彈資料卡），還是使用者自己點的 */
  selectedByAgent: boolean;
  /** 規劃方式：AI 代理，或純規則 */
  planMode: "agent" | "rules";
  /** 使用者說自己在哪裡；用一句需求直接規劃時是 null */
  where: Where | null;
  locating: Locating;
  /** 網址帶著 ?place=、還在等資料載入：方案畫面先顯示載入中，不要閃一下別的內容 */
  pending: boolean;
}

export const app = reactive({
  module: "ask",
  metric: "share",
  world: null,
  districts: null,
  loadError: "",
  mapReady: false,
  showInfo: false,
  selected: [],
  hovered: null,
  focus: null,
  bounds: null,
  plan: null,
  validation: null,
  steps: [],
  log: [],
  rationale: "",
  model: "",
  running: false,
  status: "",
  startedAt: 0,
  finishedAt: 0,
  error: null,
  activeLeg: -1,
  draftPrompt: "",
  autoRun: false,
  viewport: null,
  planMode: "agent",
  preview: null,
  selectedByAgent: false,
  where: null,
  locating: "",
  pending: false,
}) as AppState;

// 開發模式把狀態掛到 window：自動檢查直接讀狀態，不必從畫面反推
if (import.meta.env.DEV) (window as unknown as { __app?: AppState }).__app = app;

export const selectedCommunities = computed(() => (app.world ? app.world.communities.filter((c) => app.selected.includes(c.code)) : []));

let nonce = 0;
let logId = 0;
/** 網址帶了 ?place=、而資料還沒載入的時候，先記著地名 */
let pendingPlace = "";

/** 要求地圖飛到某個位置 */
export function focusOn(center: LngLat, zoom = 13) {
  app.focus = { center, zoom, nonce: ++nonce };
}

/** 在地圖上選起一個社區：選取狀態要很明顯（外框、光暈、脈動圓點與資料卡） */
export function selectCommunity(code: string) {
  app.selected = app.selected.includes(code) ? app.selected : [...app.selected, code];
}

type WorldMessage = { ok: true; world: Omit<GeoWorld, "landIndex"> & { landIndex: { lands: LandRing[] } } } | { ok: false; error: string };

/** 在背景執行緒整理世界資料；瀏覽器不支援或載入失敗就往外拋，由呼叫端改在主執行緒做 */
function loadWorldInWorker(): Promise<GeoWorld> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("../workers/world.worker.ts", import.meta.url), { type: "module" });
    const finish = () => window.clearTimeout(timer);
    const timer = window.setTimeout(() => {
      worker.terminate();
      reject(new Error("背景執行緒沒有回應"));
    }, 25000);
    worker.onmessage = (event: MessageEvent<WorldMessage>) => {
      finish();
      worker.terminate();
      if (!event.data.ok) reject(new Error(event.data.error));
      else resolve(reviveWorld(event.data.world));
    };
    worker.onerror = (event) => {
      finish();
      worker.terminate();
      reject(new Error(event.message || "背景執行緒載入失敗"));
    };
    worker.postMessage("load");
  });
}

export async function loadWorld() {
  app.loadError = "";
  try {
    let world: GeoWorld;
    try {
      world = await loadWorldInWorker();
    } catch {
      world = await fetchWorld();
    }
    // 世界資料有幾萬個座標點，交給 Vue 深層代理會讓引擎慢一百倍（航線規劃會卡住整頁）：用 markRaw 原樣存放
    app.world = markRaw(world);
  } catch (error) {
    app.loadError = `資料載入失敗：${String(error)}`;
  }
  startPendingPlace();
}

/** 十八區的界線（約 40 KB）：一打開就載入，選地區的清單才不必等整份世界資料 */
export async function loadDistricts() {
  try {
    const res = await fetch("/data/districts.geojson");
    if (!res.ok) throw new Error(`回 ${res.status}`);
    const data = (await res.json()) as FeatureCollection<Polygon | MultiPolygon, Omit<District, "geometry">>;
    app.districts = markRaw(data.features.map((f) => ({ ...f.properties, geometry: f.geometry })));
  } catch (error) {
    app.loadError = `地區資料載入失敗：${String(error)}`;
  }
  startPendingPlace();
}

export function pushLog(entry: Omit<LogEntry, "id">): LogEntry {
  const full = { ...entry, id: ++logId };
  app.log = [...app.log, full];
  return full;
}

export function applyResult(result: Pick<AgentResponse, "plan" | "validation" | "steps" | "rationale" | "model" | "error">) {
  app.plan = result.plan ?? null;
  app.validation = result.validation ?? null;
  app.steps = result.steps;
  // 不是邊跑邊收的結果（規則版、串流失效時的一次呼叫）要把工具呼叫補進紀錄，畫面才看得到代理做了什麼
  const seen = new Set(app.log.flatMap((e) => (e.step ? [`${e.step.tool}:${e.step.summary}`] : [])));
  const missing = result.steps.filter((step) => !seen.has(`${step.tool}:${step.summary}`));
  if (missing.length) {
    if (result.model === "rules" && app.log.length) pushLog({ kind: "note", text: "AI 代理沒有完成，以下改用規則版的結果。" });
    for (const step of missing) pushLog({ kind: "tool", text: step.summary, step });
  }
  app.rationale = result.rationale ?? "";
  app.model = result.model;
  app.error = result.error ?? null;
  app.activeLeg = -1;
  app.preview = null;
  if (!app.running) app.finishedAt = Date.now();
  // 代理查人口時亮起來的社區，方案產生之後就讓位給航線與據點
  if (app.selectedByAgent) {
    app.selected = [];
    app.selectedByAgent = false;
  }
}

/** 不靠模型的一條龍：在瀏覽器直接跑，AI 不可用時的後盾 */
export function runRules(prompt: string): boolean {
  if (!app.world) return false;
  const result = planFromIntent(app.world, prompt, new Router(app.world));
  if (!result) {
    app.error = "這段文字裡認不出需要跨海配送的目標（已經有道路與醫院相連的社區不需要無人機）。可以寫地名（例如坪洲、南丫島、長洲、離島）、小合併組代碼（例如「小合併組 914」）或醫院名稱。";
    return false;
  }
  applyResult({ plan: result.plan, validation: result.validation, steps: result.steps, rationale: result.interpretation, model: "rules", error: result.validation.ok ? undefined : "輸出驗證沒有全部通過。" });
  return true;
}

/** 目前這一輪的流水號與中止器：新的問題會打斷還在跑的上一輪，上一輪晚到的結果一律丟掉 */
let runToken = 0;
let runAbort: AbortController | null = null;

/** 把方案與紀錄清掉，並打斷還在跑的代理（要開始新的一輪，或換到一個不需要規劃的地方） */
function clearPlan() {
  runAbort?.abort();
  runToken++;
  runAbort = null;
  app.running = false;
  app.plan = null;
  app.validation = null;
  app.steps = [];
  app.log = [];
  app.rationale = "";
  app.model = "";
  app.preview = null;
  app.error = null;
  app.activeLeg = -1;
}

/** 查人口分布的時候，把查到的社區在地圖上選起來：看得到代理正在看哪裡 */
function highlightPopulation(step: { tool: string; args: Record<string, unknown>; codes?: string[] }) {
  if (step.tool !== "getPopulationDistribution" || !app.world) return;
  // 工具直接給了查到的小合併組代碼就用它；沒有才回頭對地名
  const raw = [step.args.landmassName, ...(Array.isArray(step.args.landmassNames) ? step.args.landmassNames : [])].filter((v): v is string => typeof v === "string");
  const codes = step.codes?.length ? step.codes : app.world.communities.filter((c) => raw.includes(c.landmassName)).map((c) => c.code);
  if (codes.length) {
    app.selectedByAgent = true;
    app.selected = codes.slice(0, 6);
  }
}

/** 請代理規劃輸入框裡的需求（或用規則版）：邊跑邊把模型說的話與每一次工具呼叫寫進紀錄，工具一規劃出航線，地圖就先畫 */
export async function runPlan(): Promise<void> {
  if (!app.draftPrompt.trim()) return;
  clearPlan();
  const token = runToken;
  const abort = new AbortController();
  runAbort = abort;
  app.running = true;
  app.startedAt = Date.now();
  app.finishedAt = 0;
  app.selected = [];
  try {
    if (app.planMode === "rules") {
      app.status = "規則版：辨識需求、人口、設施、航線、評估、驗證";
      await new Promise((r) => setTimeout(r, 400));
      if (token !== runToken) return;
      runRules(app.draftPrompt);
    } else {
      app.status = "連線中";
      const result = await requestPlanStream(
        app.draftPrompt,
        (event) => {
          if (token !== runToken) return;
          if (event.type === "status") app.status = event.text;
          else if (event.type === "model") app.model = event.model;
          else if (event.type === "thought") pushLog({ kind: "thought", text: event.text, ms: event.ms });
          else if (event.type === "step") {
            app.steps = [...app.steps, event.step];
            pushLog({ kind: "tool", text: event.step.summary, step: event.step });
            highlightPopulation(event.step);
            if (event.step.preview) app.preview = event.step.preview;
            app.status = "思考下一步";
          }
        },
        abort.signal,
      );
      if (token !== runToken) return;
      applyResult(result);
    }
  } catch (error) {
    if (token !== runToken) return;
    app.error = `AI 代理沒有回應：${String(error)}。可以改用「規則版」再試一次。`;
    app.model = "agent";
  } finally {
    if (token === runToken) {
      app.running = false;
      app.finishedAt = Date.now();
      app.status = "";
    }
  }
}

export function clearSelection() {
  app.selected = [];
}

/** 網址記著現在在看什麼（?place=坪洲、?q=一句需求、?view=探索）：重新整理、分享連結、影片擷取都靠它。座標不寫進網址 */
function syncUrl(): void {
  const params = new URLSearchParams();
  if (app.module === "plan") {
    if (app.where) params.set("place", app.where.place);
    else if (app.draftPrompt.trim()) params.set("q", app.draftPrompt.trim());
  } else if (app.module !== "ask") params.set("view", app.module);
  const query = params.toString();
  history.replaceState(null, "", `${location.pathname}${query ? `?${query}` : ""}${location.hash}`);
}

/** 回到第一屏：換一個地方 */
export function goHome(): void {
  app.module = "ask";
  app.locating = "";
  syncUrl();
}

export function openModule(id: Module): void {
  app.module = id;
  app.locating = "";
  // 探索的地圖從全港開始看，不要停在上一個地方的那一區
  app.bounds = null;
  syncUrl();
}

/** 從地名組出「你在哪裡」（引擎的 whereFromPlace）：認得十八區的區名、坪洲與東涌這種地方、中環這種主要地名。資料還沒載入，或認不得地名，回 null */
export function whereFromPlace(place: string): Omit<Where, "needsPlan"> | null {
  if (!app.world || !app.districts) return null;
  const found = engineWhereFromPlace(place, app.world, app.districts);
  return found ? { ...found, via: "picker" } : null;
}

/** 網址帶著 ?place= 的時候，等世界資料與地區界線都到了才開始 */
function startPendingPlace(): void {
  if (!pendingPlace || !app.world || !app.districts) return;
  const place = pendingPlace;
  pendingPlace = "";
  app.pending = false;
  const where = whereFromPlace(place);
  if (where) goWhere(where);
  else app.loadError = `認不到地名「${place}」。`;
}

/** prompt：句子裡自己指明了據點的時候，照使用者寫的規劃；沒給就套這個地方的示範句 */
export function goWhere(input: Omit<Where, "needsPlan">, prompt?: string): void {
  const land = app.world?.land.find((l) => l.name === input.landmass);
  const where: Where = { ...input, needsPlan: !!land && !land.roadConnected };
  app.where = where;
  app.locating = "";
  app.module = "plan";
  app.selected = [];
  if (where.needsPlan) {
    app.planMode = "agent";
    app.draftPrompt = prompt ?? promptForPlace(where.landmass);
    app.bounds = null;
    void runPlan();
  } else {
    clearPlan();
    app.bounds = null;
    const district = app.districts?.find((d) => d.name === where.district);
    if (district) {
      const box = bboxOfGeometry(district.geometry);
      app.bounds = [
        [box[0], box[1]],
        [box[2], box[3]],
      ];
      // 全港要過海取藥的社區選起來：縮小地圖就看得到它們在哪
      app.selectedByAgent = true;
      app.selected = (app.world?.communities ?? []).filter((c) => !c.nearestHospital.sameLandmass).map((c) => c.code);
    }
  }
  syncUrl();
}

/** 用一句需求直接規劃（不經過「你在哪裡」） */
export function askWithText(): void {
  app.where = null;
  app.module = "plan";
  app.selected = [];
  app.planMode = "agent";
  syncUrl();
  void runPlan();
}

/**
 * 第一屏送出的一句話（怎麼走由引擎的 askTarget 決定）。只提到一個地方就當作選了那個地方，答案卡才講得出「你在哪裡」；
 * 句子裡指明了醫院（以長洲醫院為據點）就照使用者寫的規劃，不套示範句。
 */
export function ask(text: string): void {
  const prompt = text.trim();
  if (!prompt || !app.world || !app.districts) return;
  const target = askTarget(prompt, app.world, app.districts);
  if (target.kind === "prompt") {
    app.draftPrompt = prompt;
    askWithText();
    return;
  }
  goWhere({ place: target.place, landmass: target.landmass, district: target.district, via: "picker" }, namesHospital(prompt, app.world) ? prompt : undefined);
}

export function cancelLocating(): void {
  app.locating = "";
}

/** 用瀏覽器定位找出你在哪裡。座標只在本機換成地名與地區，之後送給代理的只有地名 */
export function useMyLocation(): void {
  if (!navigator.geolocation) {
    app.locating = "unavailable";
    return;
  }
  app.locating = "pending";
  navigator.geolocation.getCurrentPosition(
    (position) => {
      const found = app.world && app.districts ? locate(app.world, app.districts, [position.coords.longitude, position.coords.latitude]) : null;
      if (!found) {
        app.locating = app.world && app.districts ? "outside" : "failed";
        return;
      }
      const district = found.district;
      goWhere({ place: found.place, landmass: found.landmass, district: district.name, point: [position.coords.longitude, position.coords.latitude], via: "gps" });
    },
    (error) => {
      // 1 是「使用者不允許」。不從錯誤物件讀常數：常數掛在原型上，自己做的錯誤物件沒有
      app.locating = error.code === 1 ? "denied" : "failed";
    },
    { enableHighAccuracy: true, timeout: 12_000, maximumAge: 60_000 },
  );
}

/** 一打開先看網址：帶了地方、需求或畫面，就從那裡開始 */
export function restoreFromUrl(): void {
  const params = new URLSearchParams(location.search);
  const view = params.get("view");
  if (view === "discover" || view === "compare" || view === "about") {
    app.module = view;
    return;
  }
  const q = params.get("q");
  if (q?.trim()) {
    app.draftPrompt = q.trim();
    app.autoRun = true;
    app.module = "plan";
    return;
  }
  const place = params.get("place");
  if (place?.trim()) {
    pendingPlace = place.trim();
    app.pending = true;
    app.module = "plan";
  }
}

