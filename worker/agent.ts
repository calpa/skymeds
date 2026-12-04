// AI 代理的執行迴圈：模型只負責決定呼叫哪個工具、挑哪些代碼；數字全部由引擎算，最後一定經過輸出驗證。
import { buildPlan, planMetrics, runTool, TOOL_DEFINITIONS, validatePlan } from "../shared/engine";
import type { GeoWorld, Router } from "../shared/engine";
import type { AgentEvent, AgentResponse, AgentStep } from "../shared/types";

export interface AiBinding {
  run(model: string, input: unknown): Promise<unknown>;
}

interface ToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

// 工具結果的回送用 Workers AI 文件保證的寫法：assistant 放工具呼叫的 JSON 字串，tool 放結果的 JSON 字串
type Message = { role: "system" | "user" | "assistant" | "tool"; content: string };

/**
 * 依序嘗試的模型（Workers AI 的型錄，OpenAI 相容的 chat completion 介面）。
 * 2026-11-30 實測：glm-5.3 每次呼叫約 1 秒；glm-4.7-flash 與 gpt-oss-20b 傳 tools 會回 8001 Invalid input；qwen3.8-27b 可用但慢（每次 5 到 20 秒）且常回 3040 容量不足。
 */
export const AGENT_MODELS = ["@cf/zai-org/glm-5.3", "@cf/deepseek-ai/deepseek-v4.1-flash-1017", "@cf/qwen/qwen3.8-27b"];

/** 同一組訊息的兩種送法：有的設定不接受，回 8001 就換另一種 */
function inputVariants(messages: Message[]): unknown[] {
  return [
    { messages, tools: TOOL_DEFINITIONS, temperature: 0.1 },
    { messages, tools: TOOL_DEFINITIONS },
  ];
}

export const SYSTEM_PROMPT = `你是 SkyMeds（藥到家・跨越山海）的配送規劃代理，協助醫療物流規劃人員評估用無人機把藥物送到長者社區的方案。
規則：
1. 座標、距離、時間、人口數字一律以工具的回傳為準。你不可以自己編造座標、距離、時間或任何飛行許可。
2. 配送據點與目標只能用工具回傳的代碼（hubCode、小合併組的 code）。不確定的代碼先用工具查，不要猜。
3. 標準流程：getPopulationDistribution 找出目標社區（一次把所有目標放在同一個呼叫）→ getServicePoints 帶 targetCodes 查看社區內的長者中心、安老院、診所與渡輪碼頭 → getMedicalFacilities 帶 targetCodes 找配送據點（工具會依到目標的直線飛行時間排序並排除目標所在的島；據點要是 hubEligible 的醫院）→ findDeliveryRoutes → evaluateDeliveryPlan → validateDeliveryPlan。同一輪可以同時呼叫多個工具，不必一步一步來。
4. 挑配送據點時，對 getMedicalFacilities 排名前兩名的醫院各呼叫一次 findDeliveryRoutes（放在同一輪），比較回傳的 savedMinutes（每件省下的分鐘），選省下最多、而且 validateDeliveryPlan 全部通過的那一間；如果驗證有不通過的項目，換下一個候選或調整目標再試一次。
5. 每一輪呼叫工具之前，先用一到兩句簡短的繁體中文說明你這一步要做什麼、為什麼（放在 content），然後再呼叫工具。不要列出工具的名稱或代碼，像在向規劃人員報告進度一樣。
6. 完成後只回傳一個 JSON 物件，不要加其他文字：{"hubCode":"…","targetCodes":["…"],"rationale":"一到三句話，說明為什麼選這個據點與這些目標。裡面的數字只能原樣引用工具回傳的數字，工具沒有回傳的數字不要寫"}
使用者用的是繁體中文，說明與 rationale 也用繁體中文。`;

interface ChatMessage {
  role?: unknown;
  content?: unknown;
  tool_calls?: unknown;
  function_call?: unknown;
}

/** Workers AI 現在回 OpenAI 相容的 chat completion；舊的 { response, tool_calls } 形狀也相容 */
export function messageOf(response: unknown): { text: string; calls: ToolCall[] } {
  const r = response as { choices?: { message?: ChatMessage }[]; response?: unknown; content?: unknown; tool_calls?: unknown } | null;
  let text = "";
  const rawCalls: unknown[] = [];
  const first = r?.choices?.[0]?.message;
  if (first) {
    text = typeof first.content === "string" ? first.content : Array.isArray(first.content) ? first.content.map((c) => (typeof c?.text === "string" ? c.text : "")).join("") : "";
    if (Array.isArray(first.tool_calls)) rawCalls.push(...first.tool_calls);
    if (first.function_call && typeof first.function_call === "object") rawCalls.push(first.function_call);
  } else {
    if (typeof r?.response === "string") text = r.response;
    else if (typeof r?.content === "string") text = r.content;
    if (Array.isArray(r?.tool_calls)) rawCalls.push(...r.tool_calls);
  }
  const calls = rawCalls
    .map((c, i) => {
      const call = c as { id?: unknown; name?: unknown; arguments?: unknown; input?: unknown; function?: { name?: unknown; arguments?: unknown } } | null;
      const fn = call?.function;
      const raw = fn?.arguments ?? call?.arguments ?? call?.input;
      const parsed = typeof raw === "string" ? safeParse(raw) : raw;
      return {
        id: String(call?.id ?? `call_${i}`),
        name: String(fn?.name ?? call?.name ?? ""),
        arguments: parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {},
      };
    })
    .filter((c) => c.name);
  return { text, calls };
}

function safeParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** 從模型的最後一段文字裡取出 JSON 物件 */
export function parseFinalAnswer(text: string): { hubCode: string; targetCodes: string[]; rationale: string } | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  const parsed = safeParse(text.slice(start, end + 1)) as { hubCode?: unknown; targetCodes?: unknown; rationale?: unknown } | null;
  if (!parsed || typeof parsed.hubCode !== "string" || !Array.isArray(parsed.targetCodes)) return null;
  return {
    hubCode: parsed.hubCode.trim(),
    targetCodes: parsed.targetCodes.filter((c): c is string => typeof c === "string").map((c) => c.trim()),
    rationale: typeof parsed.rationale === "string" ? parsed.rationale.trim() : "",
  };
}

/** 模型在工具呼叫之外說的話：去掉夾雜的 JSON 與工具名稱，只留給人看的一兩句 */
export function thoughtOf(text: string): string {
  const clean = text
    .replace(/\{[\s\S]*\}/g, "")
    .replace(/<\|[^|]*\|>/g, "")
    .replace(/\b(getPopulationDistribution|getServicePoints|getMedicalFacilities|findDeliveryRoutes|evaluateDeliveryPlan|validateDeliveryPlan)\b/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return clean.length > 160 ? `${clean.slice(0, 160)}。` : clean;
}

const DEBUG = false; // 除錯時改成 true，每一輪的原始回應會印到 console

interface RunOptions {
  ai: AiBinding;
  world: GeoWorld;
  router: Router;
  prompt: string;
  fallback?: AgentResponse;
  /** 進度：換了模型、模型開始想、模型這一輪說的一句話、每完成一次工具呼叫都送出來（串流端點用） */
  onEvent?: (event: AgentEvent) => void | Promise<void>;
}

/** 千分位的逗號拿掉，數字才對得起來（工具回傳 5204，模型可能寫 5,204） */
const flatNumbers = (s: string) => s.replace(/(\d),(?=\d{3}\b)/g, "$1");

/**
 * 模型的判斷只保留「數字都對得上工具結果」的句子：AI 只負責解讀，數字由引擎計算（鐵律 3）。
 * 一個句子裡有任何工具沒回傳的數字，整句不用
 */
export function groundedRationale(text: string, seen: Set<string>, otherHubNames: string[] = []): string {
  return flatNumbers(text)
    .split(/(?<=[。；！\n])/)
    .map((s) => s.trim())
    .filter(Boolean)
    .filter((s) => {
      const numbers = [...s.matchAll(/\d+(?:\.\d+)?/g)];
      if (numbers.length && otherHubNames.some((name) => s.includes(name))) return false;
      return numbers.every((m) => seen.has(m[0]));
    })
    .join("");
}

/** 跑一輪代理；模型都失敗時退回規則版的結果（如果有） */
export async function runAgent({ ai, world, router, prompt, fallback, onEvent }: RunOptions): Promise<AgentResponse> {
  const emit = (event: AgentEvent) => onEvent?.(event);
  const steps: AgentStep[] = [];
  const errors: string[] = [];
  for (const model of AGENT_MODELS) {
    await emit({ type: "model", model });
    const messages: Message[] = [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: prompt },
    ];
    let final: ReturnType<typeof parseFinalAnswer> = null;
    let jsonRetries = 0;
    let fatal = "";
    const seenNumbers = new Set<string>();
    for (let turn = 0; turn < 12 && !final && !fatal; turn++) {
      await emit({ type: "status", text: "思考下一步" });
      let response: unknown;
      let lastError = "";
      const started = Date.now();
      // 回 8001 就換一種送法；回 3040（容量暫時不足）就等一下再試，最多三次
      for (let attempt = 0; attempt < 3 && response === undefined; attempt++) {
        for (const input of inputVariants(messages)) {
          try {
            response = await ai.run(model, input);
            break;
          } catch (error) {
            lastError = String(error);
            if (!/8001|Invalid input/i.test(lastError)) break;
          }
        }
        if (response === undefined && /3040|Capacity/i.test(lastError)) await new Promise((r) => setTimeout(r, 3000));
        else break;
      }
      if (response === undefined) {
        fatal = lastError;
        break;
      }
      const ms = Date.now() - started;
      const { text, calls } = messageOf(response);
      if (DEBUG) console.log(`[agent] ${model} turn ${turn} (${ms} ms): ${JSON.stringify(response).slice(0, 700)}`);
      const thought = thoughtOf(text);
      if (calls.length === 0) {
        final = parseFinalAnswer(text);
        if (!final) {
          // 沒有工具呼叫也不是最後的答案：當成模型在想事情，請它繼續
          if (thought) await emit({ type: "thought", text: thought, ms });
          jsonRetries++;
          if (jsonRetries > 2) {
            fatal = "最後的回覆裡沒有可解析的 JSON";
            break;
          }
          messages.push({ role: "assistant", content: text || "…" });
          messages.push({ role: "user", content: "請繼續：需要資料就呼叫工具；已經有足夠的資料就只回傳一個 JSON 物件：{\"hubCode\":\"…\",\"targetCodes\":[\"…\"],\"rationale\":\"…\"}，不要加其他文字。" });
        }
        continue;
      }
      if (thought) await emit({ type: "thought", text: thought, ms });
      messages.push({ role: "assistant", content: JSON.stringify(calls.length === 1 ? { name: calls[0].name, arguments: calls[0].arguments } : calls.map((c) => ({ name: c.name, arguments: c.arguments }))) });
      for (const call of calls) {
        const toolStarted = Date.now();
        const result = runTool(world, router, call.name, call.arguments);
        const step: AgentStep = { tool: call.name, args: call.arguments, summary: result.summary, ms: Date.now() - toolStarted, error: result.error, title: result.title, source: result.source, preview: result.preview, metrics: result.metrics, validation: result.validation, codes: result.codes };
        steps.push(step);
        await emit({ type: "step", step });
        messages.push({ role: "tool", content: JSON.stringify(result.ok ? { ok: true, result: result.result } : { ok: false, error: result.error }) });
        for (const m of flatNumbers(`${result.summary} ${JSON.stringify(result.ok ? result.result : "")}`).matchAll(/\d+(?:\.\d+)?/g)) seenNumbers.add(m[0]);
      }
    }
    if (!final && !fatal) fatal = "超過 12 回合上限，沒有給出最後的答案";
    if (!final) {
      errors.push(`${model}：${fatal}`);
      await emit({ type: "status", text: "這個模型沒有完成，換下一個模型" });
      continue;
    }
    // 不論模型說了什麼，方案都由引擎重建並驗證
    await emit({ type: "status", text: "引擎重建方案並驗證" });
    try {
      const plan = buildPlan(world, final.hubCode, final.targetCodes, router);
      // 模型給的目標有一個認不得，就不算完成：寧可換模型，也不回一個少了目標的方案
      if (plan.legs.length !== new Set(final.targetCodes).size) throw new Error("模型給的目標代碼有資料裡找不到的");
      const validation = validatePlan(world, plan, router);
      steps.push({ tool: "engine.rebuild", args: { hubCode: final.hubCode, targetCodes: final.targetCodes }, summary: "方案由引擎依代碼重建，所有數字重算", ms: 0, title: "引擎重建方案", source: "engine" });
      await emit({ type: "step", step: steps[steps.length - 1] });
      steps.push({
        tool: "engine.validate",
        args: {},
        summary: validation.ok ? `${validation.checks.length} 項檢查全部通過` : `${validation.checks.filter((c) => c.status === "fail").length} 項檢查不通過`,
        ms: 0,
        title: "輸出驗證",
        source: "engine",
        error: validation.ok ? undefined : "輸出驗證沒有全部通過",
      });
      await emit({ type: "step", step: steps[steps.length - 1] });
      return {
        ok: validation.ok,
        model,
        steps,
        plan,
        validation,
        rationale: groundedRationale(final.rationale, seenNumbers, world.facilities.filter((f) => f.code !== final.hubCode).map((f) => f.nameTc)),
        error: validation.ok ? undefined : "輸出驗證沒有全部通過，請調整據點或目標。",
      };
    } catch (error) {
      errors.push(`${model}：${String(error)}`);
    }
  }
  if (fallback) return { ...fallback, error: `AI 代理沒有完成（${errors.join("；")}），以下改用規則版的結果。` };
  return { ok: false, model: "none", steps, error: `AI 代理沒有完成：${errors.join("；")}` };
}

/** 給前端顯示用的精簡指標 */
export function summarize(plan: NonNullable<AgentResponse["plan"]>) {
  return planMetrics(plan);
}
