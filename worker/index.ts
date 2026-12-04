// Worker：靜態資產由平台直接回；/api/* 進到這裡。
// /api/agent/stream：AI 代理（Workers AI 的工具呼叫），邊跑邊送出每一次工具呼叫，畫面上看得到進度。
// /api/agent：同一個代理，一次拿回完整結果。/api/rules：不靠模型、純規則的一條龍，AI 不可用時的後盾。
import { Hono } from "hono";
import { buildWorld, planFromIntent, Router } from "../shared/engine";
import type { GeoWorld } from "../shared/engine";
import type { FeatureCollection, MultiPolygon, Point, Polygon } from "geojson";
import type { AgentResponse, Community, DataMeta, Facility } from "../shared/types";
import { runAgent } from "./agent";
import type { AiBinding } from "./agent";
import stpugJson from "../public/data/stpug.geojson?raw";
import hospitalsJson from "../public/data/hospitals.geojson?raw";
import landJson from "../public/data/land.geojson?raw";
import metaJson from "../public/data/meta.json";
import placesJson from "../public/data/places.geojson?raw";
import servicePointsJson from "../public/data/service-points.geojson?raw";

export type Env = {
  AI: AiBinding;
  AGENT_RATE_LIMIT?: RateLimit;
};

// 資料直接包進 Worker（合計約 1.2 MB）：不用在執行時去抓靜態資產，本機開發與正式環境的行為也一樣
let cached: GeoWorld | null = null;

function world(): GeoWorld {
  if (!cached) {
    cached = buildWorld(
      JSON.parse(stpugJson) as FeatureCollection<Polygon | MultiPolygon, Partial<Community>>,
      JSON.parse(hospitalsJson) as FeatureCollection<{ type: "Point"; coordinates: [number, number] }, Partial<Facility>>,
      JSON.parse(landJson) as FeatureCollection<Polygon, Record<string, unknown>>,
      metaJson as DataMeta,
      JSON.parse(placesJson) as FeatureCollection<Point, { name?: unknown; tier?: unknown; rank?: unknown }>,
      JSON.parse(servicePointsJson) as FeatureCollection<Point, Record<string, unknown>>,
    );
  }
  return cached;
}

const app = new Hono<{ Bindings: Env }>();

app.get("/api/health", (c) => c.json({ ok: true, name: "skymeds-hk", time: new Date().toISOString(), communities: world().communities.length }));

const NO_TARGET =
  "這段文字裡認不出需要跨海配送的目標（已經有道路與醫院相連的社區不需要無人機）。可以寫地名（例如坪洲、南丫島、長洲、離島）、小合併組代碼（例如「小合併組 914」）或醫院名稱。";
const NO_AI = "這個環境沒有 AI 綁定，以下改用規則版的結果。";
const MAX_BODY_BYTES = 8 * 1024;
const MAX_PROMPT_CHARS = 800;
const RATE_LIMIT_PER_MINUTE = 4;

function errorBody(error: string, model = "none"): AgentResponse {
  return { ok: false, model, steps: [], error };
}

async function readJsonBody(request: Request): Promise<{ body: unknown } | { error: string; status: 400 | 413 }> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return { error: "請求內容太大，請縮短配送需求再試。", status: 413 };
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) return { error: "請求內容太大，請縮短配送需求再試。", status: 413 };
  if (!text.trim()) return { body: null };
  try {
    return { body: JSON.parse(text) };
  } catch {
    return { error: "請求必須是 JSON。", status: 400 };
  }
}

function promptOf(body: unknown): string {
  return typeof (body as { prompt?: unknown } | null)?.prompt === "string" ? (body as { prompt: string }).prompt : "";
}

function promptError(prompt: string): string {
  if (!prompt.trim()) return "請輸入配送需求。";
  if ([...prompt].length > MAX_PROMPT_CHARS) return `配送需求請控制在 ${MAX_PROMPT_CHARS} 字以內。`;
  return "";
}

async function clientKey(request: Request): Promise<string> {
  const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`skymeds-hk:${ip}`));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 40);
}

async function rateLimited(request: Request, env: Env): Promise<boolean> {
  if (!env.AGENT_RATE_LIMIT) return false;
  try {
    const outcome = await env.AGENT_RATE_LIMIT.limit({ key: await clientKey(request) });
    return !outcome.success;
  } catch {
    return false;
  }
}

app.post("/api/rules", async (c) => {
  const parsed = await readJsonBody(c.req.raw);
  if ("error" in parsed) return c.json(errorBody(parsed.error, "rules"), parsed.status);
  const prompt = promptOf(parsed.body);
  const invalid = promptError(prompt);
  if (invalid) return c.json(errorBody(invalid, "rules"), 400);
  const result = planFromIntent(world(), prompt, new Router(world()));
  if (!result) return c.json({ ok: false, model: "rules", steps: [], error: NO_TARGET } satisfies AgentResponse, 422);
  return c.json({ ok: result.validation.ok, model: "rules", steps: result.steps, plan: result.plan, validation: result.validation, rationale: result.interpretation } satisfies AgentResponse);
});

/** 代理端點共同的前置作業：讀需求、備好世界資料，以及 AI 失敗時要退回的規則版結果 */
function prepare(prompt: string) {
  const geo = world();
  const router = new Router(geo);
  const rule = prompt.trim() ? planFromIntent(geo, prompt, router) : null;
  const fallback: AgentResponse | undefined = rule
    ? { ok: rule.validation.ok, model: "rules", steps: rule.steps, plan: rule.plan, validation: rule.validation, rationale: rule.interpretation }
    : undefined;
  return { prompt, geo, router, fallback };
}

const RATE_LIMITED: AgentResponse = { ok: false, model: "none", steps: [], error: `請稍候再試：每分鐘最多 ${RATE_LIMIT_PER_MINUTE} 次規劃，讓其他使用者也能使用。` };

app.post("/api/agent", async (c) => {
  const parsed = await readJsonBody(c.req.raw);
  if ("error" in parsed) return c.json(errorBody(parsed.error), parsed.status);
  const invalid = promptError(promptOf(parsed.body));
  if (invalid) return c.json(errorBody(invalid), 400);
  if (await rateLimited(c.req.raw, c.env)) return c.json(RATE_LIMITED, 429, { "Retry-After": "60" });
  const { prompt, geo, router, fallback } = prepare(promptOf(parsed.body));
  if (!c.env.AI) return c.json(fallback ? { ...fallback, error: NO_AI } : { ok: false, model: "none", steps: [], error: NO_TARGET } satisfies AgentResponse);
  try {
    return c.json(await runAgent({ ai: c.env.AI, world: geo, router, prompt, fallback }));
  } catch (error) {
    return c.json(
      fallback
        ? { ...fallback, error: `AI 代理沒有完成（${String(error)}），以下改用規則版的結果。` }
        : { ok: false, model: "none", steps: [], error: `AI 代理沒有完成：${String(error)}` } satisfies AgentResponse,
    );
  }
});

// 串流版：每一行一個 JSON 物件（NDJSON）。事件是 { type: "model" | "status" | "step", … }，最後一行 { type: "done", response }。
app.post("/api/agent/stream", async (c) => {
  const parsed = await readJsonBody(c.req.raw);
  if ("error" in parsed) return c.json(errorBody(parsed.error), parsed.status);
  const invalid = promptError(promptOf(parsed.body));
  if (invalid) return c.json(errorBody(invalid), 400);
  if (await rateLimited(c.req.raw, c.env)) return c.json(RATE_LIMITED, 429, { "Retry-After": "60" });
  const { prompt, geo, router, fallback } = prepare(promptOf(parsed.body));
  if (!c.env.AI) return c.json(fallback ? { ...fallback, error: NO_AI } : { ok: false, model: "none", steps: [], error: NO_TARGET } satisfies AgentResponse);

  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const writer = writable.getWriter();
  const encoder = new TextEncoder();
  // 使用者中途關掉頁面時寫入會失敗：之後不再寫，代理那一輪的結果直接丟掉
  let open = true;
  const send = async (payload: unknown) => {
    if (!open) return;
    try {
      await writer.write(encoder.encode(`${JSON.stringify(payload)}\n`));
    } catch {
      open = false;
    }
  };

  c.executionCtx.waitUntil(
    runAgent({ ai: c.env.AI, world: geo, router, prompt, fallback, onEvent: (event) => send(event) })
      .then((response) => send({ type: "done", response }))
      .catch((error) =>
        send({
          type: "done",
          response: fallback
            ? { ...fallback, error: `AI 代理沒有完成（${String(error)}），以下改用規則版的結果。` }
            : ({ ok: false, model: "none", steps: [], error: `AI 代理沒有完成：${String(error)}` } satisfies AgentResponse),
        }),
      )
      .finally(() => {
        if (open) writer.close().catch(() => {});
      }),
  );
  return c.newResponse(readable, {
    headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" },
  });
});

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext) {
    return app.fetch(request, env, ctx);
  },
};
