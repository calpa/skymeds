<script setup lang="ts">
// 方案出來之後的結果：摘要、代理的判斷、每一條航線、輸出驗證、時間是怎麼算的。
import { computed, onBeforeUnmount, reactive, watch } from "vue";
import { ChevronDown, Clock, Pause, Play, Quote, Route, Scale, ShieldCheck, Users } from "lucide-vue-next";
import { DRONE, DRONE_NOTES, FERRY_BASELINE, ROAD_NOTES } from "../../../shared/engine";
import { app } from "../../stores/app";
import { countUp } from "../../lib/anim";
import { fmtInt, fmtKm, fmtMin } from "../../lib/format";
import type { PlanMetrics, ValidationReport } from "../../../shared/types";

// 方案畫面的第一張卡（AnswerHero）已經用白話講過據點、目標與省下的分鐘：那時候不再畫這一張深色摘要
defineProps<{ hideSummary?: boolean }>();
const shown = reactive({ targets: 0, elderly: 0, saved: 0 });
let cancels: (() => void)[] = [];

// 摘要的三個數字從零數上去（數字來自方案，這裡只負責顯示的補間）
watch(
  () => app.plan,
  (plan) => {
    for (const cancel of cancels) cancel();
    cancels = [];
    if (!plan) return;
    cancels.push(
      countUp(0, plan.totals.targets, 600, (v) => (shown.targets = v)),
      countUp(0, plan.totals.elderly, 1100, (v) => (shown.elderly = v)),
      countUp(0, plan.totals.savedMinutes, 1100, (v) => (shown.saved = v)),
    );
  },
  { immediate: true },
);
onBeforeUnmount(() => cancels.forEach((cancel) => cancel()));

const failed = computed(() => app.validation?.checks.filter((c) => c.status === "fail").length ?? 0);
const warned = computed(() => app.validation?.checks.filter((c) => c.status === "warn").length ?? 0);
const passed = computed(() => app.validation?.checks.filter((c) => c.status === "pass").length ?? 0);
const verdict = computed(() => {
  if (!app.validation) return "未驗證";
  if (failed.value) return `驗證 ${failed.value} 項不通過`;
  if (warned.value) return `驗證 ${passed.value} 項通過、${warned.value} 項留意`;
  return `驗證 ${app.validation.checks.length} 項全過`;
});
const verdictClass = computed(() => (failed.value ? "bg-coral text-white" : warned.value ? "bg-amber text-white" : "bg-teal text-white"));
const saved = (drone: number, baseline: number) => (Number.isFinite(drone) ? Math.round((baseline - drone) * 10) / 10 : NaN);
const methodLabel = (m: string) => (m === "astar" ? "繞行陸地" : m === "blocked" ? "找不到航線" : m === "road" ? "道路配送" : "直飛");
const playable = (m: string) => m === "direct" || m === "astar";

interface HubComparison {
  code: string;
  name: string;
  metrics?: PlanMetrics;
  validation?: ValidationReport;
  blocked: number;
  routes: number;
}

const comparisons = computed<HubComparison[]>(() => {
  const byHub = new Map<string, HubComparison>();
  for (const step of app.steps) {
    const code = typeof step.args.hubCode === "string" ? step.args.hubCode : "";
    if (!code || !["findDeliveryRoutes", "evaluateDeliveryPlan", "validateDeliveryPlan"].includes(step.tool)) continue;
    const entry = byHub.get(code) ?? { code, name: code, blocked: 0, routes: 0 };
    if (!byHub.has(code)) byHub.set(code, entry);
    if (step.metrics) {
      entry.metrics = step.metrics;
      entry.name = step.metrics.hub.nameTc;
      entry.blocked = step.metrics.legs.filter((l) => l.method === "blocked").length;
      entry.routes = step.metrics.legs.length;
    }
    if (step.validation) entry.validation = step.validation;
  }
  return [...byHub.values()];
});

function comparisonValidation(c: HubComparison): { label: string; className: string } {
  if (!c.validation) return { label: "驗證未完成", className: "bg-paper text-muted" };
  const fail = c.validation.checks.filter((x) => x.status === "fail").length;
  const warn = c.validation.checks.filter((x) => x.status === "warn").length;
  if (fail) return { label: `驗證 ${fail} 項不通過`, className: "bg-coral-soft text-coral" };
  if (warn) return { label: `驗證 ${warn} 項留意`, className: "bg-amber-soft text-amber" };
  return { label: "驗證通過", className: "bg-teal-soft text-teal" };
}

function togglePlay(i: number) {
  app.activeLeg = app.activeLeg === i ? -1 : i;
}
</script>

<template>
  <div v-if="app.plan" class="flex flex-col gap-3.5">
    <!-- 摘要：方案一產生就放在最上面，面板收到底也看得到 -->
    <section v-if="!hideSummary" class="card-dark p-4">
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0">
          <div class="text-xs text-white/65">配送據點</div>
          <div class="mt-0.5 truncate text-lg font-bold leading-tight">{{ app.plan.hub.nameTc }}</div>
          <div class="mt-0.5 truncate text-xs text-white/65">{{ app.plan.hub.clusterTc }} ・ {{ app.plan.legs.length }} 個目標</div>
        </div>
        <span class="chip shrink-0" :class="verdictClass">{{ verdict }}</span>
      </div>
      <div class="num mt-4 grid grid-cols-3 gap-2 text-center">
        <div class="rounded-2xl bg-white/5 py-2.5">
          <div class="text-[22px] font-bold leading-none">{{ fmtInt(shown.targets) }}</div>
          <div class="mt-1 text-xs text-white/65">目標</div>
        </div>
        <div class="rounded-2xl bg-white/5 py-2.5">
          <div class="text-[22px] font-bold leading-none">{{ fmtInt(shown.elderly) }}</div>
          <div class="mt-1 text-xs text-white/65">涵蓋長者</div>
        </div>
        <div class="rounded-2xl bg-teal/25 py-2.5">
          <div class="text-[22px] font-bold leading-none text-amber-bright">{{ fmtMin(shown.saved) }}</div>
          <div class="mt-1 text-xs text-white/70">每件省下</div>
        </div>
      </div>
    </section>
    <p v-if="!hideSummary" class="text-xs leading-5 text-muted">航線與時間是規劃用的估計，並非任何單位批准的飛行航線。</p>

    <section v-if="app.rationale" class="card p-4">
      <h3 class="flex items-center gap-1.5 text-xs font-bold text-agent"><Quote :size="14" />代理的判斷</h3>
      <p class="mt-1.5 text-sm leading-6">{{ app.rationale }}</p>
    </section>

    <section v-if="comparisons.length" class="card p-4">
      <div class="flex items-center justify-between gap-2">
        <h3 class="flex items-center gap-1.5 text-sm font-bold"><Scale :size="16" class="text-agent" />據點比較</h3>
        <span class="num text-[11px] text-muted">{{ comparisons.length }} 間候選</span>
      </div>
      <p class="mt-1 text-xs leading-5 text-muted">代理實際規劃過的候選；分鐘與驗證都取自工具回傳，不在前端重算。</p>
      <ul class="mt-3 space-y-2">
        <li v-for="c in comparisons" :key="c.code" class="rounded-2xl p-3 ring-1" :class="c.code === app.plan?.hub.code ? 'bg-teal-soft/55 ring-teal/40' : 'bg-paper ring-line'">
          <div class="flex items-start justify-between gap-3">
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="truncate text-sm font-bold">{{ c.name }}</span>
                <span v-if="c.code === app.plan?.hub.code" class="rounded-full bg-teal px-2 py-0.5 text-[11px] font-semibold text-white">最後選中</span>
              </div>
              <div class="num mt-1 text-xs leading-5 text-muted">無人機 {{ fmtMin(c.metrics?.weightedDroneMinutes) }} ・ 傳統 {{ fmtMin(c.metrics?.weightedBaselineMinutes) }}</div>
            </div>
            <div class="num shrink-0 text-right">
              <div class="text-sm font-bold text-amber">{{ fmtMin(c.metrics?.savedMinutes) }}</div>
              <div class="text-[11px] text-muted">每件省下</div>
            </div>
          </div>
          <div class="mt-2 flex flex-wrap gap-1.5 text-[11px] font-semibold">
            <span class="rounded-full px-2 py-1" :class="comparisonValidation(c).className">{{ comparisonValidation(c).label }}</span>
            <span v-if="c.blocked" class="rounded-full bg-coral-soft px-2 py-1 text-coral">找不到航線 {{ c.blocked }} 條</span>
            <span v-if="!c.metrics" class="rounded-full bg-paper px-2 py-1 text-muted">評估未完成</span>
          </div>
        </li>
      </ul>
      <p v-if="comparisons.length === 1" class="mt-2 text-xs leading-5 text-muted">代理只完成一間候選的比較。</p>
    </section>

    <section class="card p-4">
      <div class="flex items-center justify-between gap-2">
        <h3 class="flex items-center gap-1.5 text-sm font-bold"><Route :size="16" class="text-teal" />每一條航線</h3>
        <span class="num flex items-center gap-2 text-[11px] text-muted"><span>最長 {{ fmtKm(app.plan.totals.maxDistanceKm) }}</span><span>最久 {{ fmtMin(app.plan.totals.maxDroneMinutes) }}</span></span>
      </div>
      <ul class="mt-2 divide-y divide-line">
        <li v-for="(leg, i) in app.plan.legs" :key="leg.target.code" class="flex items-center gap-3 py-2.5" :class="{ 'text-coral': leg.method === 'blocked' }">
          <button
            type="button"
            class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition disabled:opacity-40"
            :class="[playable(leg.method) ? (app.activeLeg === i ? 'bg-agent text-white shadow-[0_6px_16px_rgba(108,92,231,0.4)]' : 'bg-teal-soft text-teal hover:bg-teal hover:text-white') : 'bg-paper']"
            :disabled="!playable(leg.method)"
            :title="leg.method === 'blocked' ? '找不到航線' : '播放這條航線'"
            :aria-label="`播放到${leg.target.name}的航線`"
            @click="togglePlay(i)"
          >
            <Pause v-if="app.activeLeg === i" :size="16" />
            <Play v-else :size="16" />
          </button>
          <div class="min-w-0 flex-1">
            <div class="truncate text-sm font-semibold">{{ leg.target.name }}</div>
            <div class="num truncate text-xs text-muted">長者 {{ fmtInt(leg.target.elderly) }} ・ {{ fmtKm(leg.distanceKm) }} ・ {{ methodLabel(leg.method) }}</div>
            <div class="mt-1.5 space-y-1">
              <div class="flex items-center gap-2">
                <Users :size="11" class="shrink-0 text-teal" />
                <div class="h-1.5 flex-1 overflow-hidden rounded-full bg-paper"><div class="bar-fill h-full rounded-full bg-teal" :style="{ width: `${(leg.droneMinutes / Math.max(leg.droneMinutes, leg.baselineMinutes, 1)) * 100}%` }"></div></div>
                <span class="num w-12 shrink-0 text-right text-xs font-semibold text-teal">{{ fmtMin(leg.droneMinutes) }}</span>
              </div>
              <div class="flex items-center gap-2">
                <Clock :size="11" class="shrink-0 text-muted" />
                <div class="h-1.5 flex-1 overflow-hidden rounded-full bg-paper"><div class="bar-fill h-full rounded-full bg-[#b4bfc2]" :style="{ width: `${(leg.baselineMinutes / Math.max(leg.droneMinutes, leg.baselineMinutes, 1)) * 100}%` }"></div></div>
                <span class="num w-12 shrink-0 text-right text-xs text-muted">{{ fmtMin(leg.baselineMinutes) }}</span>
              </div>
            </div>
          </div>
          <div class="num shrink-0 text-right text-xs leading-5">
            <div class="font-semibold text-amber">省 {{ fmtMin(saved(leg.droneMinutes, leg.baselineMinutes)) }}</div>
          </div>
        </li>
      </ul>
    </section>

    <details class="card group">
      <summary class="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 py-2.5 text-sm font-bold [&::-webkit-details-marker]:hidden">
        <ShieldCheck :size="16" class="text-teal" />輸出驗證 <span class="text-xs font-normal text-muted">{{ app.validation?.checks.length }} 項</span>
        <ChevronDown :size="16" class="ml-auto text-muted transition group-open:rotate-180" />
      </summary>
      <ul class="space-y-1.5 px-3 pb-3">
        <li
          v-for="c in app.validation?.checks ?? []"
          :key="c.id"
          class="rounded-xl px-3 py-2 text-xs"
          :class="c.status === 'pass' ? 'bg-teal-soft/50 text-teal' : c.status === 'warn' ? 'bg-amber-soft text-amber' : 'bg-coral-soft text-coral'"
        >
          <span class="font-semibold">{{ c.status === "pass" ? "通過" : c.status === "warn" ? "留意" : "不通過" }} ・ {{ c.label }}</span>
          <span class="block leading-5 text-muted">{{ c.detail }}</span>
        </li>
      </ul>
    </details>

    <details class="card group">
      <summary class="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 py-2.5 text-sm font-bold [&::-webkit-details-marker]:hidden">
        這些時間是怎麼算的
        <ChevronDown :size="16" class="ml-auto text-muted transition group-open:rotate-180" />
      </summary>
      <div class="space-y-1.5 px-4 pb-4 text-xs leading-5 text-muted">
        <p>無人機：航線距離 ÷ {{ DRONE.cruiseKmh }} 公里／小時 + 起降 {{ DRONE.fixedMinutes }} 分鐘。{{ DRONE_NOTES.cruiseKmh.note }}</p>
        <p>道路：{{ ROAD_NOTES.speedKmh.note }}</p>
        <p>渡輪：{{ Object.keys(FERRY_BASELINE).join("、") }}的航程已用運輸署服務詳情核對；<span class="text-amber">等船與兩端接駁仍是規劃估計</span>。</p>
      </div>
    </details>
  </div>
</template>
