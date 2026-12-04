<script setup lang="ts">
// 代理的對話紀錄：模型說的一句話、每一次工具呼叫、最後的輸出驗證。不用 1、2、3 的編號，像看著代理工作。
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import { ChevronDown, ShieldCheck, TriangleAlert } from "lucide-vue-next";
import { app } from "../../stores/app";
import { enter } from "../../lib/anim";
import { fmtThought, modelLabel, SOURCE_LABEL, STEP_ICONS, viewOf } from "../../lib/agent";

/** 方案畫面的第一張卡正在講「代理在規劃」：紀錄卡只列步驟，不再重複標題 */
defineProps<{ hideHeader?: boolean }>();
const list = ref<HTMLElement | null>(null);
/** 已經做過進場動畫的紀錄筆數 */
let seen = 0;

/** 編號之外，引擎內部的兩個步驟（重建、驗證）不列在紀錄裡，另外整理成下面那張驗證結果 */
const visible = computed(() => app.log.filter((e) => e.kind !== "tool" || !viewOf(e.step!).internal));
const model = computed(() => modelLabel(app.model || "agent"));
/** 最後一件是模型說的話、而且還在跑：句子後面掛一個游標 */
const lastIsThought = computed(() => visible.value[visible.value.length - 1]?.kind === "thought");

const now = ref(Date.now());
let timer = 0;
watch(
  () => app.running,
  (running) => {
    window.clearInterval(timer);
    if (running) {
      now.value = Date.now();
      timer = window.setInterval(() => (now.value = Date.now()), 200);
    }
  },
  { immediate: true },
);
onBeforeUnmount(() => window.clearInterval(timer));

const elapsed = computed(() => {
  if (!app.startedAt) return "";
  const end = app.running ? now.value : app.finishedAt || now.value;
  const ms = Math.max(0, end - app.startedAt);
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)} 秒` : "";
});

const validationCounts = computed(() => {
  const checks = app.validation?.checks ?? [];
  return {
    pass: checks.filter((c) => c.status === "pass").length,
    warn: checks.filter((c) => c.status === "warn").length,
    fail: checks.filter((c) => c.status === "fail").length,
  };
});
const validationTone = computed(() => {
  if (!app.validation) return "none";
  if (validationCounts.value.fail) return "fail";
  if (validationCounts.value.warn) return "warn";
  return "pass";
});
const verdict = computed(() => {
  const v = app.validation;
  if (!v) return "";
  if (validationCounts.value.fail) return `輸出驗證有 ${validationCounts.value.fail} 項不通過`;
  if (validationCounts.value.warn) return `輸出驗證 ${validationCounts.value.pass} 項通過、${validationCounts.value.warn} 項留意`;
  return `輸出驗證 ${v.checks.length} 項全部通過`;
});

// 新的紀錄一筆一筆浮出來（規則版是一次送到，也依序出現）
watch(
  () => visible.value.length,
  async (count) => {
    if (count <= seen) {
      seen = 0;
      return;
    }
    await nextTick();
    const items = list.value ? [...list.value.querySelectorAll(".log-item")] : [];
    enter(items.slice(seen), 0, 90);
    seen = count;
  },
);
</script>

<template>
  <section class="card p-3.5" :class="{ sheen: app.running }">
    <header v-if="!hideHeader" class="flex items-center gap-3">
      <div class="relative h-10 w-10 shrink-0 overflow-hidden rounded-full bg-agent-soft ring-2 ring-agent/25">
        <img src="/brand/agent.webp" alt="" class="h-full w-full object-contain" />
      </div>
      <div class="min-w-0 flex-1">
        <div class="text-sm font-bold">{{ app.running ? "代理正在規劃" : "代理的規劃紀錄" }}</div>
        <div class="flex flex-wrap items-center gap-x-2 text-xs text-muted">
          <span class="font-semibold text-agent">{{ model.name }}</span>
          <span class="num">{{ elapsed }}</span>
          <span v-if="model.vendor">{{ model.vendor }}</span>
        </div>
      </div>
      <span v-if="app.running" class="flex h-8 w-8 items-center justify-center rounded-full bg-agent-soft"><span class="typing"><i></i><i></i><i></i></span></span>
      <span v-else-if="app.validation" class="chip" :class="validationTone === 'pass' ? 'bg-teal-soft text-teal' : validationTone === 'warn' ? 'bg-amber-soft text-amber' : 'bg-coral-soft text-coral'">{{ validationTone === "pass" ? "已驗證" : validationTone === "warn" ? "有留意" : "驗證未過" }}</span>
    </header>

    <details :open="app.running" class="group">
      <summary class="flex min-h-9 cursor-pointer list-none items-center justify-between text-xs font-semibold text-muted [&::-webkit-details-marker]:hidden">
        <span>{{ app.running ? "即時紀錄" : `展開紀錄（${visible.length} 則）` }}</span>
        <ChevronDown :size="16" class="transition group-open:rotate-180" />
      </summary>

      <ol ref="list" class="mt-1.5 space-y-2">
        <li v-for="e in visible" :key="e.id" class="log-item">
          <div v-if="e.kind === 'thought'" class="flex items-start gap-2">
            <img src="/brand/agent.webp" alt="" class="mt-0.5 h-6 w-6 shrink-0 rounded-full bg-agent-soft object-contain" />
            <p class="min-w-0 rounded-2xl rounded-tl-md bg-agent-soft px-3 py-2 text-[13px] leading-5 text-ink">
              {{ e.text }}<span v-if="lastIsThought && app.running" class="ml-0.5 inline-block h-3.5 w-0.5 translate-y-0.5 bg-agent animate-pulse"></span>
            </p>
            <span v-if="e.ms" class="num mt-2 shrink-0 text-[11px] text-muted">想了 {{ fmtThought(e.ms) }}</span>
          </div>
          <div v-else-if="e.kind === 'note'" class="flex items-center gap-3 px-2 py-1 text-xs font-semibold text-muted">
            <span class="h-px flex-1 bg-line"></span>
            <span>{{ e.text }}</span>
            <span class="h-px flex-1 bg-line"></span>
          </div>
          <div v-else-if="e.step" class="flex items-start gap-3 rounded-2xl bg-paper p-2.5 ring-1 ring-line">
            <span class="icon-badge" :class="viewOf(e.step).source === 'data' ? 'bg-teal-soft text-teal' : 'bg-agent-soft text-agent'">
              <component :is="STEP_ICONS[viewOf(e.step).icon]" :size="16" />
            </span>
            <div class="min-w-0 flex-1">
              <div class="text-[13px] font-semibold leading-5" :class="e.step.error ? 'text-coral' : ''">{{ viewOf(e.step).title }}</div>
              <div class="text-xs leading-5 text-muted">{{ e.text }}</div>
            </div>
            <span class="chip shrink-0 text-[11px]">{{ SOURCE_LABEL[viewOf(e.step).source] }}</span>
          </div>
        </li>
        <li v-if="app.running && !lastIsThought" class="flex items-center gap-2 pl-1 text-xs text-muted">
          <span class="typing"><i></i><i></i><i></i></span>{{ app.status }}
        </li>
      </ol>
    </details>

    <div v-if="!app.running && app.validation" class="mt-3 flex items-center gap-3 rounded-2xl p-3" :class="validationTone === 'pass' ? 'bg-teal-soft' : validationTone === 'warn' ? 'bg-amber-soft' : 'bg-coral-soft'">
      <ShieldCheck v-if="validationTone === 'pass'" :size="20" class="shrink-0 text-teal" />
      <TriangleAlert v-else :size="20" class="shrink-0" :class="validationTone === 'warn' ? 'text-amber' : 'text-coral'" />
      <div class="min-w-0 flex-1">
        <div class="text-sm font-bold">{{ verdict }}</div>
        <div class="text-xs text-muted">據點、目標、航線與時間由引擎逐項重算核對</div>
      </div>
    </div>
  </section>
</template>
