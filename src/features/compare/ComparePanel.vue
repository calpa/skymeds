<script setup lang="ts">
// 比較：同一個目標，無人機與傳統方式各要多久；換一個配送據點即時重算；每一個假設參數都寫明依據。
import { computed, nextTick, onBeforeUpdate, watch } from "vue";
import type { ComponentPublicInstance } from "vue";
import { ChevronDown, Clock, Plane, Sparkles } from "lucide-vue-next";
import { buildPlan, DRONE, DRONE_NOTES, FERRY_BASELINE, rankHubs, ROAD, ROAD_NOTES, targetFromCode, validatePlan } from "../../../shared/engine";
import { app, applyResult, runRules } from "../../stores/app";
import { growBar } from "../../lib/anim";
import { fmtInt, fmtMin, pct } from "../../lib/format";
import { ANALYZE_PROMPT } from "../agent/examples";
import SiteFooter from "../../components/SiteFooter.vue";

const legs = computed(() => app.plan?.legs ?? []);
const scale = computed(() => Math.max(1, ...legs.value.map((l) => l.baselineMinutes)));
const alternatives = computed(() => {
  if (!app.world || !app.plan) return [];
  const targets = app.plan.legs.map((l) => targetFromCode(app.world!, l.target.code)).filter((t): t is NonNullable<typeof t> => t !== null);
  return rankHubs(app.world, targets, { excludeTargetLandmass: true }).slice(0, 6);
});

/** 長條：換了方案就從零長出來 */
let barEls: HTMLElement[] = [];
const collect = (el: Element | ComponentPublicInstance | null) => {
  if (el instanceof HTMLElement) barEls.push(el);
};
onBeforeUpdate(() => (barEls = []));
watch(
  () => app.plan,
  async () => {
    await nextTick();
    for (const el of barEls) growBar(el, Number(el.dataset.pct));
  },
  { immediate: true },
);

function generate() {
  runRules(ANALYZE_PROMPT);
}

/** 換一個配送據點：方案即時重算、重新驗證 */
function switchHub(code: string) {
  if (!app.world || !app.plan) return;
  const plan = buildPlan(app.world, code, app.plan.legs.map((l) => l.target.code));
  const validation = validatePlan(app.world, plan);
  // 手動換據點不是代理的判斷：原本的理由是在解釋另一個據點，不沿用
  applyResult({ plan, validation, steps: app.steps, rationale: "", model: "manual", error: validation.ok ? undefined : "輸出驗證沒有全部通過。" });
}

const assumptions = computed(() => [
  ...Object.entries(DRONE).map(([key, value]) => ({ key, value: String(value), ...DRONE_NOTES[key as keyof typeof DRONE] })),
  ...Object.entries(ROAD).map(([key, value]) => ({ key: `ROAD.${key}`, value: String(value), ...ROAD_NOTES[key as keyof typeof ROAD] })),
]);
</script>

<template>
  <div v-if="!app.world" class="py-8 text-center text-sm text-muted">{{ app.loadError || "空間數據載入中" }}</div>
  <div v-else class="flex flex-col gap-4">
    <section>
      <div class="eyebrow text-teal">無人機 對 傳統方式</div>
      <h2 class="section-title mt-1">比較配送方案</h2>
      <p class="mt-1 text-[13px] leading-5 text-muted">同一個目標，無人機與傳統方式各要多久。傳統方式：同一塊陸地走道路，隔海搭渡輪再加轉乘。</p>
      <button v-if="!app.plan" type="button" class="btn btn-primary mt-3" @click="generate"><Sparkles :size="16" />產生一個方案來比較</button>
    </section>

    <template v-if="app.plan">
      <section class="card-dark p-4">
        <div class="flex items-start justify-between gap-3">
          <div class="min-w-0">
            <div class="text-xs text-white/65">配送據點</div>
            <div class="mt-0.5 truncate text-lg font-bold leading-tight">{{ app.plan.hub.nameTc }}</div>
          </div>
          <div class="num shrink-0 text-right">
            <div class="text-[22px] font-bold leading-none text-amber-bright">{{ fmtMin(app.plan.totals.savedMinutes) }}</div>
            <div class="mt-1 text-xs text-white/65">每件省下</div>
          </div>
        </div>
      </section>

      <section>
        <div class="text-xs font-semibold text-muted">換一個配送據點，方案即時重算（依長者人數加權的飛行時間排序）</div>
        <div class="mt-2 flex flex-wrap gap-1.5">
          <button
            v-for="a in alternatives"
            :key="a.facility.code"
            type="button"
            class="chip"
            :class="a.facility.code === app.plan.hub.code ? 'chip-active' : ''"
            @click="switchHub(a.facility.code)"
          >
            {{ a.facility.nameTc }} ・ <span class="num">{{ a.weightedMinutes.toFixed(1) }}</span> 分
          </button>
        </div>
      </section>

      <section class="space-y-3">
        <article v-for="leg in legs" :key="leg.target.code" class="card p-4">
          <div class="text-sm font-bold">{{ leg.target.name }}</div>
          <div class="num mt-0.5 text-xs text-muted">65 歲及以上 {{ fmtInt(leg.target.elderly) }} 人 ・ 航線 {{ leg.distanceKm.toFixed(1) }} km ・ {{ leg.method === "astar" ? "繞行陸地" : leg.method === "blocked" ? "找不到航線" : leg.method === "road" ? "道路配送" : "直飛" }}</div>
          <div class="mt-3 space-y-2">
            <div class="flex items-center gap-2">
              <span class="flex w-14 shrink-0 items-center gap-1 text-xs text-muted"><Plane :size="12" class="text-teal" />無人機</span>
              <div class="h-3.5 flex-1 overflow-hidden rounded-full bg-paper"><div :ref="collect" class="h-full rounded-full bg-teal" :data-pct="(leg.droneMinutes / scale) * 100" style="width: 0%"></div></div>
              <span class="num w-14 shrink-0 text-right text-xs font-semibold text-teal">{{ fmtMin(leg.droneMinutes) }}</span>
            </div>
            <div class="flex items-center gap-2">
              <span class="flex w-14 shrink-0 items-center gap-1 text-xs text-muted"><Clock :size="12" />傳統</span>
              <div class="h-3.5 flex-1 overflow-hidden rounded-full bg-paper"><div :ref="collect" class="h-full rounded-full bg-[#b4bfc2]" :data-pct="(leg.baselineMinutes / scale) * 100" style="width: 0%"></div></div>
              <span class="num w-14 shrink-0 text-right text-xs text-muted">{{ fmtMin(leg.baselineMinutes) }}</span>
            </div>
          </div>
          <div class="num mt-2.5 text-xs font-semibold text-amber">每件省 {{ fmtMin(leg.baselineMinutes - (Number.isFinite(leg.droneMinutes) ? leg.droneMinutes : NaN)) }}（{{ pct((leg.baselineMinutes - leg.droneMinutes) / leg.baselineMinutes, 0) }}）</div>
          <div class="mt-1 text-xs leading-5 text-muted">{{ leg.baselineNote }}</div>
        </article>
        <div class="num card p-3.5 text-sm">加權（依長者人數）：無人機 <span class="font-semibold text-teal">{{ fmtMin(app.plan.totals.weightedDroneMinutes) }}</span>，傳統 {{ fmtMin(app.plan.totals.weightedBaselineMinutes) }}，每件省 <span class="font-semibold text-amber">{{ fmtMin(app.plan.totals.savedMinutes) }}</span></div>
      </section>
    </template>

    <details class="card group">
      <summary class="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 py-2.5 text-sm font-bold [&::-webkit-details-marker]:hidden">
        假設參數與依據
        <ChevronDown :size="16" class="ml-auto text-muted transition group-open:rotate-180" />
      </summary>
      <ul class="space-y-2 p-3">
        <li v-for="a in assumptions" :key="a.key" class="rounded-xl bg-paper p-3">
          <div class="flex items-center justify-between gap-2 text-xs">
            <span class="font-semibold">{{ a.label }}</span>
            <span class="num text-muted">{{ a.value }}</span>
          </div>
          <div class="mt-1 text-xs leading-5 text-muted">{{ a.note }}</div>
          <div class="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs leading-5">
            <span class="rounded-full px-2 py-0.5" :class="a.verified ? 'bg-teal-soft text-teal' : 'bg-amber-soft text-amber'">{{ a.verified ? "已核對第一手來源" : "假設，待核對" }}</span>
            <span class="text-muted">{{ a.source }}</span>
          </div>
        </li>
        <li v-for="(f, name) in FERRY_BASELINE" :key="name" class="rounded-xl bg-paper p-3">
          <div class="flex items-center justify-between gap-2 text-xs">
            <span class="font-semibold">往{{ name }}的渡輪</span>
            <span class="num text-muted">航程 {{ f.sailingMinutes }} 分 + 轉乘 {{ f.transferMinutes }} 分</span>
          </div>
          <div class="mt-1 text-xs leading-5 text-muted">{{ f.from }}至{{ f.to }} ・ {{ f.source }}</div>
          <div class="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs leading-5">
            <span class="rounded-full px-2 py-0.5" :class="f.verified ? 'bg-teal-soft text-teal' : 'bg-amber-soft text-amber'">{{ f.verified ? "航程已核對" : "航程待核對" }}</span>
            <span class="rounded-full bg-amber-soft px-2 py-0.5 text-amber">轉乘仍是估計</span>
            <a v-if="f.sourceUrl" class="font-semibold text-teal underline decoration-teal/40 underline-offset-2" :href="f.sourceUrl" target="_blank" rel="noopener">來源</a>
            <span v-if="f.checkedAt" class="text-muted">{{ f.checkedAt }} 查證</span>
          </div>
        </li>
      </ul>
    </details>

    <SiteFooter />
  </div>
</template>
