<script setup lang="ts">
// 方案畫面（2026-12-04 站長：「載入地圖，對用戶來說真的看不懂」）：答案先講，地圖在旁邊當佐證。
// 寬螢幕左邊讀答案、右邊是地圖；手機由上到下：答案、地圖、細節。代理人怎麼想、每一條航線與輸出驗證排在答案後面。
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, watch } from "vue";
import { Play, RefreshCw, Square, TriangleAlert } from "lucide-vue-next";
import { app, askWithText, goHome, runPlan } from "../../stores/app";
import SiteHeader from "../../components/SiteHeader.vue";
import SiteFooter from "../../components/SiteFooter.vue";
import AnswerHero from "./AnswerHero.vue";
import LocalAnswer from "./LocalAnswer.vue";
import AgentTranscript from "../agent/AgentTranscript.vue";
import PlanResult from "../agent/PlanResult.vue";
import Composer from "../agent/Composer.vue";

// MapLibre 有八百多 KB：進到這個畫面才開始下載（第一屏沒有地圖）
const MapCanvas = defineAsyncComponent(() => import("../../map/MapCanvas.vue"));

const fresh = computed(() => !app.plan && !app.running && app.log.length === 0 && !app.error);
const loading = computed(() => app.pending || (!app.world && !app.loadError));
const playable = computed(() => !!app.plan?.legs.some((l) => l.method === "direct" || l.method === "astar"));

function togglePlay() {
  app.activeLeg = app.activeLeg >= 0 ? -1 : 0;
}

function retryWithRules() {
  app.planMode = "rules";
  void runPlan();
}

// 方案一出來，無人機沿著航線飛一次給使用者看（航線先畫完，約 1.1 秒）
let playTimer = 0;
watch(
  () => app.plan,
  (plan) => {
    window.clearTimeout(playTimer);
    app.activeLeg = -1;
    if (plan)
      playTimer = window.setTimeout(() => {
        if (app.plan === plan) app.activeLeg = 0;
      }, 1400);
  },
);

onMounted(() => {
  window.scrollTo(0, 0);
  // 從探索、比較或網址的 ?q= 交接過來：一到這個畫面就開跑，不讓使用者對著填好的框發呆
  if (app.autoRun && !app.running && app.draftPrompt.trim()) {
    app.autoRun = false;
    void runPlan();
  }
});
onBeforeUnmount(() => window.clearTimeout(playTimer));
</script>

<template>
  <div class="min-h-dvh bg-paper">
    <SiteHeader :place="app.where?.place" />

    <div class="mx-auto grid max-w-[1240px] gap-3.5 p-3 sm:p-4 lg:grid-cols-[minmax(0,30rem)_minmax(0,1fr)] lg:grid-rows-[auto_minmax(0,1fr)] lg:gap-5">
      <!-- 答案 -->
      <div class="min-w-0 lg:col-start-1 lg:row-start-1">
        <div v-if="loading" class="card p-6 text-center text-sm text-muted" role="status">空間數據載入中…</div>
        <div v-else-if="!app.world" class="card p-5 text-sm leading-6 text-coral" role="alert">{{ app.loadError }}</div>
        <section v-else-if="app.error && !app.plan" class="flex items-start gap-3 rounded-2xl bg-coral-soft p-4" role="alert">
          <TriangleAlert :size="18" class="mt-0.5 shrink-0 text-coral" />
          <div class="min-w-0 flex-1">
            <div class="text-sm font-bold text-coral">這一輪沒有完成</div>
            <p class="mt-0.5 text-[13px] leading-5 text-ink-2">{{ app.error }}</p>
            <div class="mt-2.5 flex flex-wrap gap-2">
              <button v-if="app.planMode === 'agent'" type="button" class="btn btn-ghost min-h-9 text-xs" @click="retryWithRules"><RefreshCw :size="14" />改用規則版再試一次</button>
              <button type="button" class="btn btn-ghost min-h-9 text-xs" @click="goHome">換一個地方</button>
            </div>
          </div>
        </section>
        <template v-else>
          <AnswerHero v-if="app.where?.needsPlan" />
          <LocalAnswer v-else-if="app.where" />
          <section v-else-if="fresh" class="card p-4" aria-label="告訴代理你要送哪裡"><Composer @run="askWithText" /></section>
        </template>
      </div>

      <!-- 地圖：手機在答案下面；寬螢幕在右邊，捲細節的時候留在畫面上 -->
      <div
        class="relative h-[42dvh] min-h-[250px] overflow-hidden rounded-3xl bg-water ring-1 ring-line lg:sticky lg:top-[76px] lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:h-[calc(100dvh-96px)] lg:self-start"
        data-testid="plan-map"
      >
        <MapCanvas :inset="0" :side-panel="false" bare :services="!!app.where && !app.where.needsPlan" :highlight="app.where && !app.where.needsPlan ? (app.districts?.find((d) => d.name === app.where?.district)?.geometry ?? null) : null" :user-at="app.where?.point ?? null" />
        <button v-if="playable" type="button" class="btn btn-card absolute bottom-3 left-3" data-testid="play-route" @click="togglePlay">
          <Square v-if="app.activeLeg >= 0" :size="16" /><Play v-else :size="16" />{{ app.activeLeg >= 0 ? "暫停" : "播放航線" }}
        </button>
      </div>

      <!-- 細節：代理的紀錄、判斷、航線與輸出驗證 -->
      <div v-if="!loading && app.world" class="flex min-w-0 flex-col gap-3.5 lg:col-start-1 lg:row-start-2">
        <AgentTranscript v-if="app.log.length || app.running" :hide-header="!!app.where" />
        <PlanResult :hide-summary="!!app.where" />
        <details v-if="!fresh" class="card group" data-testid="adjust">
          <summary class="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 py-2.5 text-sm font-bold [&::-webkit-details-marker]:hidden">
            {{ app.where ? "換一個需求，重新規劃" : "調整需求，重新規劃" }}
            <span class="ml-auto text-xs font-normal text-muted">展開</span>
          </summary>
          <div class="border-t border-line px-4 pb-4 pt-3"><Composer @run="askWithText" /></div>
        </details>
        <SiteFooter />
      </div>
    </div>
  </div>
</template>
