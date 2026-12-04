<script setup lang="ts">
// 方案畫面的第一張卡：用一般人看得懂的話講完「藥怎樣來」。數字全部來自引擎算好的方案，這裡只負責排。
// 代理還在跑的時候是一張安靜的進度卡；方案一出來就換成答案：現在的做法對 SkyMeds、省下多少、三個步驟。
import { computed } from "vue";
import { MapPin, Pill, Plane, ShieldCheck, TriangleAlert } from "lucide-vue-next";
import { isAcrossWater } from "../../../shared/engine";
import { app } from "../../stores/app";
import { fmtInt, fmtKilometers, fmtMinutes } from "../../lib/format";

const where = computed(() => app.where);
const place = computed(() => where.value?.place ?? "");
/** 這一塊陸地上的方案航線（一句需求送好幾個地方的時候，只挑使用者在的那一條） */
const leg = computed(() => {
  const landmass = where.value?.landmass;
  return app.plan?.legs.find((l) => l.target.landmassName === landmass) ?? null;
});
const group = computed(() => (app.world && where.value?.landmass ? app.world.communities.filter((c) => c.landmassName === where.value?.landmass) : []));
const islandHospital = computed(() => app.world?.facilities.find((f) => f.kind === "hospital" && f.landmassName === where.value?.landmass)?.nameTc ?? "");

/** 開場的兩句話：島上沒有醫院的，講處方藥要過海；島上有小醫院的（長洲），講專科藥物仍然要過海 */
const intro = computed(() => {
  const elderly = fmtInt(group.value.reduce((sum, c) => sum + c.elderly, 0));
  const hub = app.plan?.hub.nameTc ?? "";
  if (!group.value.length || group.value.some((c) => isAcrossWater(c))) {
    return {
      title: "藥可以這樣來，不用坐船。",
      text: `${place.value}沒有醫院，65 歲以上長者 ${elderly} 人。慢性病的處方藥，要到對岸的醫院才領得到。`,
      now: `坐船再轉車，到${hub}覆診、領藥（單程）`,
    };
  }
  return {
    title: "專科藥物可以這樣來，不用坐船。",
    text: `${place.value}有${islandHospital.value}，一般取藥在島上；專科門診與專科藥物在${hub}，現在要坐船去。`,
    now: `坐船到港島或九龍的大醫院覆診、領藥（單程）`,
  };
});

const hub = computed(() => app.plan?.hub.nameTc ?? "");
const saved = computed(() => (leg.value ? Math.round((leg.value.baselineMinutes - leg.value.droneMinutes) * 10) / 10 : NaN));
const method = computed(() => (leg.value?.method === "astar" ? "繞過陸地" : "直飛"));
const steps = computed(() => [
  { icon: Pill, title: "配藥", text: `藥在${hub.value}配好，交給無人機。` },
  { icon: Plane, title: "起飛", text: `沿海面飛 ${fmtKilometers(leg.value?.distanceKm)}，${method.value}，避開示意禁飛區，約 ${fmtMinutes(leg.value?.droneMinutes)}。` },
  { icon: MapPin, title: "著陸", text: `降落在${place.value}的著陸點。示範以社區代表點代替，落點怎麼選是下一階段。` },
]);
const verdict = computed(() => {
  const checks = app.validation?.checks ?? [];
  const failed = checks.filter((c) => c.status === "fail").length;
  const warned = checks.filter((c) => c.status === "warn").length;
  if (!checks.length) return "";
  if (failed) return `輸出驗證有 ${failed} 項不通過`;
  if (warned) return `輸出驗證 ${checks.length - warned} 項通過、${warned} 項留意`;
  return `輸出驗證 ${checks.length} 項全部通過`;
});
</script>

<template>
  <section v-if="!leg" class="card p-5 sm:p-6" data-testid="answer-hero">
    <div class="flex items-center gap-3">
      <img src="/brand/agent.webp" alt="" class="h-14 w-14 shrink-0 rounded-2xl bg-agent-soft object-contain p-1" />
      <div class="min-w-0">
        <div class="eyebrow text-agent">AI 代理</div>
        <h1 class="mt-0.5 text-[22px] font-bold leading-tight sm:text-[26px]">正在為{{ place }}規劃</h1>
      </div>
      <span class="typing ml-auto"><i></i><i></i><i></i></span>
    </div>
    <p class="mt-3 text-[15px] leading-6 text-muted" role="status">
      {{ app.status || "準備開始" }}。代理會查人口分布、比較醫院、規劃航線，通常要 15 到 35 秒。
    </p>
  </section>

  <section v-else class="card p-5 sm:p-6" data-testid="answer-hero">
    <div class="eyebrow text-teal">你在{{ place }}<template v-if="where?.district && where.district !== place">・{{ where.district }}</template></div>
    <h1 class="mt-1 text-[26px] font-bold leading-[1.2] tracking-tight sm:text-[30px]">{{ intro.title }}</h1>
    <p class="mt-2 text-[15px] leading-6 text-ink-2">{{ intro.text }}</p>

    <div class="mt-5 grid gap-2.5 sm:grid-cols-2">
      <div class="rise rounded-2xl bg-paper p-4">
        <div class="eyebrow text-muted">現在</div>
        <div class="mt-1 text-[15px] font-semibold leading-6">{{ intro.now }}</div>
        <div class="num mt-2 text-[30px] font-bold leading-none">{{ fmtMinutes(leg.baselineMinutes) }}</div>
        <div class="mt-2 text-xs leading-5 text-muted">{{ leg.baselineNote }}</div>
      </div>
      <div class="rise rounded-2xl bg-teal-soft p-4 text-teal-deep">
        <div class="eyebrow">SkyMeds</div>
        <div class="mt-1 text-[15px] font-semibold leading-6">無人機從{{ hub }}出發</div>
        <div class="num mt-2 text-[30px] font-bold leading-none">{{ fmtMinutes(leg.droneMinutes) }}</div>
        <div class="mt-2 text-xs leading-5">{{ fmtKilometers(leg.distanceKm) }}・{{ method }}</div>
      </div>
    </div>
    <p class="num rise rise-2 mt-3 text-center text-[17px] font-bold text-amber" data-testid="saved">每件省下 {{ fmtMinutes(saved) }}</p>

    <ol class="mt-5 space-y-3">
      <li v-for="step in steps" :key="step.title" class="flex items-start gap-3">
        <span class="icon-badge h-10 w-10 rounded-xl bg-teal-soft text-teal"><component :is="step.icon" :size="18" /></span>
        <div class="min-w-0 pt-1.5">
          <div class="text-[15px] font-bold leading-5">{{ step.title }}</div>
          <div class="mt-0.5 text-[14px] leading-6 text-ink-2">{{ step.text }}</div>
        </div>
      </li>
    </ol>

    <p v-if="verdict" class="mt-4 flex items-start gap-1.5 text-xs leading-5 text-muted" data-testid="verdict">
      <ShieldCheck v-if="app.validation?.ok" :size="14" class="mt-0.5 shrink-0 text-teal" />
      <TriangleAlert v-else :size="14" class="mt-0.5 shrink-0 text-amber" />
      <span>{{ verdict }}；航線與時間是規劃用的估計。</span>
    </p>
  </section>
</template>
