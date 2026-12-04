import type { AgentEvent, AgentResponse } from "../../shared/types";

/** 呼叫 Worker 的代理（agent）或規則版（rules），一次拿回完整的結果 */
export async function requestPlan(prompt: string, mode: "agent" | "rules"): Promise<AgentResponse> {
  const res = await fetch(`/api/${mode}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt }),
  });
  let data: AgentResponse;
  try {
    data = (await res.json()) as AgentResponse;
  } catch {
    throw new Error(`伺服器回 ${res.status}，沒有可解析的內容`);
  }
  if (!res.ok && !data.plan) throw new Error(data.error ?? `伺服器回 ${res.status}`);
  return data;
}

/**
 * 呼叫 AI 代理，邊跑邊收：每一個工具呼叫一完成就送到畫面上，使用者看得到代理正在做什麼，
 * 不必對著「執行中」等幾十秒。Worker 每一行送一個 JSON 物件（NDJSON），最後一行是完整的結果。
 */
export async function requestPlanStream(prompt: string, onEvent: (event: AgentEvent) => void, signal?: AbortSignal): Promise<AgentResponse> {
  const res = await fetch("/api/agent/stream", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt }),
    signal,
  });
  if (!res.ok || !res.body) {
    if (!res.ok) {
      const data = (await res.json().catch(() => null)) as AgentResponse | null;
      throw new Error(data?.error ?? `伺服器回 ${res.status}`);
    }
    // 串流失效就退回一次拿完整結果的呼叫
    return requestPlan(prompt, "agent");
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let final: AgentResponse | null = null;
  const handle = (line: string) => {
    const message = JSON.parse(line) as AgentEvent | { type: "done"; response: AgentResponse };
    if (message.type === "done") final = message.response;
    else onEvent(message);
  };
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let newline = buffer.indexOf("\n");
    while (newline >= 0) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (line) handle(line);
      newline = buffer.indexOf("\n");
    }
  }
  if (buffer.trim()) handle(buffer.trim());
  if (!final) throw new Error("連線在代理完成前中斷了");
  return final;
}
