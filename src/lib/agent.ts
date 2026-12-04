// 代理紀錄的呈現方式：工具名稱對應到給人看的標題、圖示與依據來源；模型代碼對應到給人看的名稱。
// 純對照表，不算任何數字。
import type { Component } from "vue";
import { BrainCircuit, CheckCheck, Gauge, Hospital, MessageSquareText, Route, Users, Waypoints } from "lucide-vue-next";
import type { AgentStep } from "../../shared/types";

export type StepIcon = "intent" | "population" | "hospital" | "route" | "evaluate" | "check" | "engine";

export const STEP_ICONS: Record<StepIcon, Component> = {
  intent: MessageSquareText,
  population: Users,
  hospital: Hospital,
  route: Route,
  evaluate: Gauge,
  check: CheckCheck,
  engine: Waypoints,
};

/** 工具名稱 → 標題、圖示、依據（規則版的步驟沒有帶標題，畫面自己對照） */
const BY_TOOL: Record<string, { title: string; icon: StepIcon; source: "data" | "engine" }> = {
  parseIntent: { title: "讀懂需求", icon: "intent", source: "engine" },
  getPopulationDistribution: { title: "查看人口分布", icon: "population", source: "data" },
  getMedicalFacilities: { title: "列出醫院", icon: "hospital", source: "data" },
  findDeliveryRoutes: { title: "規劃航線", icon: "route", source: "engine" },
  evaluateDeliveryPlan: { title: "評估方案", icon: "evaluate", source: "engine" },
  validateDeliveryPlan: { title: "輸出驗證", icon: "check", source: "engine" },
  "engine.rebuild": { title: "引擎重建方案", icon: "engine", source: "engine" },
  "engine.validate": { title: "輸出驗證", icon: "check", source: "engine" },
};

export interface StepView {
  tool: string;
  title: string;
  icon: StepIcon;
  source: "data" | "engine";
  /** 引擎內部的步驟（重建與驗證）：不排進編號，另外整理成一張驗證結果 */
  internal: boolean;
}

export function viewOf(step: AgentStep): StepView {
  const known = BY_TOOL[step.tool] ?? { title: step.tool, icon: "engine" as StepIcon, source: "engine" as const };
  return {
    tool: step.tool,
    title: step.title ?? known.title,
    icon: known.icon,
    source: step.source ?? known.source,
    internal: step.tool.startsWith("engine."),
  };
}

export const SOURCE_LABEL: Record<"data" | "engine", string> = { data: "空間數據", engine: "引擎計算" };

export interface ModelLabel {
  name: string;
  vendor: string;
}

/** 模型代碼（Workers AI 的型錄）→ 給人看的名稱 */
export function modelLabel(id: string): ModelLabel {
  const model = id.split("/").pop() ?? id;
  const table: Record<string, ModelLabel> = {
    rules: { name: "規則版", vendor: "SkyMeds 引擎" },
    manual: { name: "手動調整", vendor: "SkyMeds 引擎" },
    none: { name: "沒有可用的模型", vendor: "" },
    agent: { name: "AI 代理", vendor: "Cloudflare Workers AI" },
  };
  if (table[id]) return table[id];
  if (model.startsWith("glm")) return { name: `GLM-${model.replace(/^glm-/, "")}`, vendor: "Z.ai ・ Cloudflare Workers AI" };
  if (model.startsWith("deepseek")) return { name: `DeepSeek ${model.replace(/^deepseek-/, "").replace(/-\d+$/, "").replace(/-/g, " ")}`, vendor: "DeepSeek ・ Cloudflare Workers AI" };
  if (model.startsWith("qwen")) return { name: `Qwen ${model.replace(/^qwen-/, "").replace(/-/g, " ")}`, vendor: "Alibaba Cloud ・ Cloudflare Workers AI" };
  return { name: model, vendor: "Cloudflare Workers AI" };
}

/** 思考時間 → 人話 */
export function fmtThought(ms: number): string {
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)} 秒` : `${Math.max(1, Math.round(ms / 100)) / 10} 秒`;
}

/** 給「AI 代理」身分用的圖示（對話列的頭像旁邊） */
export const AGENT_ICON = BrainCircuit;
