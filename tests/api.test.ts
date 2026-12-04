import { describe, expect, it } from "vitest";
import worker from "../worker/index";
import type { Env } from "../worker/index";
import type { AgentResponse } from "../shared/types";

const ctx = { waitUntil: () => {}, passThroughOnException: () => {} } as unknown as ExecutionContext;

function request(path: string, body: unknown, ip = "203.0.113.10"): Request {
  return new Request(`https://example.test${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", "cf-connecting-ip": ip },
    body: JSON.stringify(body),
  });
}

function envWithRateLimit(results: boolean[]): Env {
  let i = 0;
  return {
    AI: undefined as never,
    AGENT_RATE_LIMIT: {
      async limit() {
        const success = results[Math.min(i, results.length - 1)];
        i++;
        return { success };
      },
    },
  } as Env;
}

describe("API 輸入與速率限制", () => {
  it("空 prompt 回 400", async () => {
    const res = await worker.fetch(request("/api/agent", { prompt: " " }), envWithRateLimit([true]), ctx);
    expect(res.status).toBe(400);
    expect(((await res.json()) as AgentResponse).error).toContain("請輸入配送需求");
  });

  it("prompt 超過 800 字回 400，不會進入代理流程", async () => {
    const res = await worker.fetch(request("/api/agent", { prompt: "長".repeat(801) }), envWithRateLimit([true]), ctx);
    expect(res.status).toBe(400);
    expect(((await res.json()) as AgentResponse).error).toContain("800 字以內");
  });

  it("JSON body 超過 8 KB 回 413", async () => {
    const res = await worker.fetch(request("/api/agent", { prompt: "長".repeat(9000) }), envWithRateLimit([true]), ctx);
    expect(res.status).toBe(413);
    expect(((await res.json()) as AgentResponse).error).toContain("請求內容太大");
  });

  it("超過速率限制時 /api/agent 回 429 與 Retry-After", async () => {
    const res = await worker.fetch(request("/api/agent", { prompt: "改善長洲長者的藥物配送服務" }), envWithRateLimit([false]), ctx);
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("60");
    expect(((await res.json()) as AgentResponse).error).toContain("每分鐘最多 4 次規劃");
  });

  it("超過速率限制時 /api/agent/stream 也回 429", async () => {
    const res = await worker.fetch(request("/api/agent/stream", { prompt: "改善長洲長者的藥物配送服務" }), envWithRateLimit([false]), ctx);
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("60");
  });

  it("限制內的正常短 prompt 會進入流程；沒有 AI 綁定時退回規則版", async () => {
    const res = await worker.fetch(request("/api/agent", { prompt: "改善長洲長者的藥物配送服務" }), envWithRateLimit([true]), ctx);
    expect(res.status).toBe(200);
    const body = (await res.json()) as AgentResponse;
    expect(body.model).toBe("rules");
    expect(body.plan?.legs.length).toBeGreaterThan(0);
    expect(body.validation?.ok).toBe(true);
  });
});
