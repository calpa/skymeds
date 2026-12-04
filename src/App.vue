<script setup lang="ts">
// 外殼：一打開先問你在哪裡（AskScreen），選好才進到方案（PlanView）。探索、比較、關於沿用「地圖加面板」的排版。
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref, watch } from "vue";
import type { Component } from "vue";
import { Route as RouteIcon, X } from "lucide-vue-next";
import ScanOverlay from "./components/ScanOverlay.vue";
import SiteHeader from "./components/SiteHeader.vue";
import BottomSheet from "./components/BottomSheet.vue";
import DiscoverPanel from "./features/discover/DiscoverPanel.vue";
import ComparePanel from "./features/compare/ComparePanel.vue";
import AboutPanel from "./features/about/AboutPanel.vue";
import AskScreen from "./features/ask/AskScreen.vue";
import { app, clearSelection, loadDistricts, loadWorld, restoreFromUrl, selectedCommunities } from "./stores/app";
import { fmtInt, pct } from "./lib/format";

// MapLibre 有八百多 KB，方案畫面與探索才用得到：進到那些畫面才開始下載，第一屏只有文字與選單
const PlanView = defineAsyncComponent(() => import("./features/plan/PlanView.vue"));
const MapCanvas = defineAsyncComponent(() => import("./map/MapCanvas.vue"));

const PANELS: Record<"discover" | "compare" | "about", Component> = { discover: DiscoverPanel, compare: ComparePanel, about: AboutPanel };

/** 手機底部面板的三個高度（占地圖區域的比例）：微開只看得到重點數字、半開、全開 */
const STOPS = [0.34, 0.6, 0.93];
/** 1024px 以上改為地圖在左、面板在右 */
const WIDE_QUERY = "(min-width: 1024px)";

const mq = window.matchMedia(WIDE_QUERY);
const wide = ref(mq.matches);
const onMediaChange = (event: MediaQueryListEvent) => (wide.value = event.matches);

const main = ref<HTMLElement | null>(null);
const mainHeight = ref(0);
let observer: ResizeObserver | null = null;

const stopsPx = computed(() => STOPS.map((fraction) => Math.round(mainHeight.value * fraction)));
const stop = ref(1);
const sheetHeight = ref(0);

/** 在地圖上點選的社區（一次看一個）：資料卡浮在地圖上，不必捲面板 */
const pinned = computed(() => (app.selectedByAgent ? null : selectedCommunities.value[0]) ?? null);
const pinnedStyle = computed(() => (wide.value ? { left: "12px", bottom: "116px" } : { left: "12px", right: "60px", bottom: `${sheetHeight.value + 12}px` }));

/** 探索時把地圖留在畫面上（面板微開）；比較與關於要讀內容，面板先開到半開 */
watch(
  () => app.module,
  (id) => {
    stop.value = id === "discover" ? 0 : 1;
  },
);

/** 從地圖上的社區直接進入規劃：需求帶著走，一到方案畫面就開跑 */
function planForPinned() {
  if (!pinned.value) return;
  app.where = null;
  app.draftPrompt = `改善${pinned.value.displayName}長者的藥物配送服務，請分析適合的配送據點與配送方案。`;
  app.selected = [];
  app.autoRun = true;
  app.module = "plan";
}

onMounted(() => {
  restoreFromUrl();
  // 世界資料（約 2 MB）在背景載入；十八區的界線很小，先到，選地區的清單才不必等
  void loadWorld();
  void loadDistricts();
  mq.addEventListener("change", onMediaChange);
});

// 探索、比較、關於的畫面出現時才量得到高度（手機底部面板的三個高度靠它）
watch(main, (el) => {
  observer?.disconnect();
  if (!el) return;
  observer = new ResizeObserver(([entry]) => {
    mainHeight.value = Math.round(entry.contentRect.height);
  });
  observer.observe(el);
});

onBeforeUnmount(() => {
  mq.removeEventListener("change", onMediaChange);
  observer?.disconnect();
});
</script>

<template>
  <AskScreen v-if="app.module === 'ask'" />
  <PlanView v-else-if="app.module === 'plan'" />

  <div v-else class="flex h-dvh flex-col overflow-hidden bg-paper">
    <SiteHeader />
    <main ref="main" class="relative min-h-0 flex-1">
      <div class="absolute inset-0"><MapCanvas :inset="sheetHeight" :side-panel="wide" /></div>
      <ScanOverlay />

      <!-- 點選的社區 -->
      <div v-if="pinned" class="absolute z-10 w-[min(340px,calc(100%-72px))] rounded-2xl bg-card p-3.5 shadow-float ring-1 ring-line" :style="pinnedStyle">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <div class="flex items-center gap-1.5 text-sm font-semibold">
              <span class="h-2.5 w-2.5 shrink-0 rounded-full bg-teal ring-4 ring-teal-soft"></span>
              <span class="truncate">{{ pinned.displayName }}</span>
            </div>
            <div class="num mt-1 text-xs leading-5 text-muted">65 歲及以上 <span class="font-semibold text-ink">{{ fmtInt(pinned.elderly) }}</span> 人（{{ pct(pinned.elderlyShare) }}）</div>
            <div class="text-xs leading-5 text-muted">{{ pinned.landmassName }}・最近的醫院 {{ pinned.nearestHospital.nameTc }}，{{ pinned.nearestHospital.distanceKm.toFixed(1) }} km{{ pinned.nearestHospital.sameLandmass ? "" : "，要過海" }}</div>
          </div>
          <button type="button" class="-mr-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-paper text-muted hover:text-ink" aria-label="取消選取" @click="clearSelection()"><X :size="16" /></button>
        </div>
        <button type="button" class="btn btn-primary mt-2.5 w-full" @click="planForPinned"><RouteIcon :size="16" />交給 AI 代理規劃</button>
      </div>

      <BottomSheet v-if="!wide" v-model:stop="stop" :stops="stopsPx" @resize="sheetHeight = $event">
        <Transition name="panel" appear><component :is="PANELS[app.module]" :key="app.module" /></Transition>
      </BottomSheet>
      <aside v-else class="panel-scroll absolute inset-y-3 right-3 w-[400px] overflow-y-auto rounded-2xl bg-card shadow-float ring-1 ring-line">
        <div class="p-5">
          <Transition name="panel" appear><component :is="PANELS[app.module]" :key="app.module" /></Transition>
        </div>
      </aside>
    </main>
  </div>
</template>
