<script setup lang="ts">
// 探索：從空間數據看需求。點任何一列，地圖飛過去並把社區選起來。
import { computed } from "vue";
import { ChevronRight, Hospital, MapPin, Percent, Users, Waves } from "lucide-vue-next";
import { landmassSummary, rankCommunities, summarize } from "../../../shared/engine";
import { app, focusOn } from "../../stores/app";
import type { LngLat } from "../../../shared/types";
import { fmtInt, fmtServiceCounts, pct } from "../../lib/format";
import SiteFooter from "../../components/SiteFooter.vue";

/** 社區代表點有沒有落在目前地圖的可視範圍裡（範圍未知時當作全港，不過濾） */
function inViewport(center: LngLat): boolean {
  const v = app.viewport;
  if (!v) return true;
  return center[0] >= v[0] && center[0] <= v[2] && center[1] >= v[1] && center[1] <= v[3];
}

/** 可視範圍內的社區；超過九成都在畫面裡就當作「全港」，數字與標籤都不用變 */
const visible = computed(() => {
  if (!app.world) return { list: [], all: true };
  const list = app.world.communities.filter((c) => inViewport(c.center));
  return { list, all: list.length >= app.world.communities.length * 0.9 };
});

const summary = computed(() => {
  if (!app.world) return null;
  if (visible.value.all) return { ...summarize(app.world), scoped: false };
  // 數字跟著地圖範圍即時重算：畫面內的長者、依賴渡輪的社區
  const list = visible.value.list;
  const elderly = list.reduce((n, c) => n + c.elderly, 0);
  const pop = list.reduce((n, c) => n + c.tPop, 0);
  const ferry = list.filter((c) => !c.roadConnected);
  return {
    elderly,
    elderlyShare: pop > 0 ? elderly / pop : 0,
    ferryDependentCommunities: ferry.length,
    ferryDependentElderly: ferry.reduce((n, c) => n + c.elderly, 0),
    scoped: true,
  };
});
const priorities = computed(() => (app.world ? rankCommunities(app.world, { limit: 80, acrossWaterOnly: true }).filter((r) => inViewport(r.community.center)).slice(0, 8) : []));
/** 島上沒有醫院的陸地，依長者人數排（取藥一定要過海） */
const islands = computed(() => (app.world ? landmassSummary(app.world).filter((l) => !l.hasHospital && !l.roadConnected && l.elderly >= 300 && inViewport(l.center)).slice(0, 8) : []));
const topShare = computed(() => (app.world ? [...app.world.communities].filter((c) => c.tPop >= 3000 && inViewport(c.center)).sort((a, b) => b.elderlyShare - a.elderlyShare).slice(0, 5) : []));
const hospitals = computed(() => app.world?.facilities.filter((f) => f.kind === "hospital" && (visible.value.all || inViewport([f.lng, f.lat]))).length ?? 0);
/** 長者服務與診所點的總數：渡輪碼頭不算在接收網絡裡 */
const careNetworkCount = computed(() => {
  const c = app.world?.meta.counts;
  return (c?.elderlyCentres ?? 0) + (c?.careHomes ?? 0) + (c?.primaryClinics ?? 0) + (c?.specialistClinics ?? 0);
});

/** 點一列：地圖飛過去，並把社區選起來（外框、光暈與資料卡都會出現） */
function pick(code: string, center: LngLat, zoom = 13.5) {
  app.selectedByAgent = false;
  app.selected = [code];
  focusOn(center, zoom);
}
</script>

<template>
  <div v-if="!app.world" class="py-8 text-center text-sm text-muted">{{ app.loadError || "空間數據載入中" }}</div>
  <div v-else class="flex flex-col gap-5">
    <section>
      <div class="eyebrow text-teal">空間數據 ・ 人口 × 服務 × 交通</div>
      <h2 class="section-title mt-1">從地圖看需求</h2>
      <p class="mt-1 text-[13px] leading-5 text-muted">顏色越深，65 歲以上人口越多。小區年齡結構以 2021 年人口普查為基準；醫院、診所、長者服務、渡輪碼頭與海岸線用較新的資料補足現況。拖動或縮放地圖，這裡的數字會即時重算。</p>

      <div class="mt-3 grid grid-cols-3 gap-2">
        <div class="card p-3">
          <span class="icon-badge h-8 w-8 rounded-lg bg-teal-soft text-teal"><Users :size="16" /></span>
          <div class="num mt-2 text-[22px] font-bold leading-none text-teal">{{ fmtInt(summary?.elderly) }}</div>
          <div class="mt-1.5 text-xs leading-4 text-muted">{{ summary?.scoped ? "畫面內長者" : "全港長者" }}</div>
          <div class="num mt-0.5 text-[11px] leading-4 text-muted">占人口 {{ pct(summary?.elderlyShare) }}</div>
        </div>
        <div class="card p-3">
          <span class="icon-badge h-8 w-8 rounded-lg bg-agent-soft text-agent"><Waves :size="16" /></span>
          <div class="num mt-2 text-[22px] font-bold leading-none">{{ summary?.ferryDependentCommunities }}</div>
          <div class="mt-1.5 text-xs leading-4 text-muted">{{ summary?.scoped ? "畫面內跨海社區" : "對外依賴渡輪" }}</div>
          <div class="num mt-0.5 text-[11px] leading-4 text-muted">長者 {{ fmtInt(summary?.ferryDependentElderly) }} 人</div>
        </div>
        <div class="card p-3">
          <span class="icon-badge h-8 w-8 rounded-lg bg-amber-soft text-amber"><Hospital :size="16" /></span>
          <div class="num mt-2 text-[22px] font-bold leading-none">{{ hospitals }}</div>
          <div class="mt-1.5 text-xs leading-4 text-muted">{{ summary?.scoped ? "畫面內醫院" : "醫管局醫院" }}</div>
          <div class="mt-0.5 text-[11px] leading-4 text-muted">配送據點的候選</div>
        </div>
      </div>

      <p class="mt-2 text-xs leading-5 text-muted">人口是潛在需求的代理指標。放大地圖可見 {{ fmtInt(app.world.meta.counts.servicePoints) }} 個政府服務點。</p>
      <div class="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[11px] leading-4 text-muted" aria-label="服務點圖例">
        <span class="inline-flex items-center gap-1"><i class="h-2 w-2 rounded-full" style="background:#d97706"></i>長者中心</span>
        <span class="inline-flex items-center gap-1"><i class="h-2 w-2 rounded-full" style="background:#c4534e"></i>安老院</span>
        <span class="inline-flex items-center gap-1"><i class="h-2 w-2 rounded-full" style="background:#2c6faf"></i>家庭醫學</span>
        <span class="inline-flex items-center gap-1"><i class="h-2 w-2 rounded-full" style="background:#6350e2"></i>專科門診</span>
        <span class="inline-flex items-center gap-1"><i class="h-2 w-2 rounded-full" style="background:#0f766e"></i>渡輪碼頭</span>
      </div>

      <div class="mt-2 inline-flex rounded-full bg-paper p-1 ring-1 ring-line" role="group" aria-label="著色方式">
        <button type="button" class="flex items-center gap-1 whitespace-nowrap rounded-full px-3.5 py-1.5 text-[13px] transition" :class="app.metric === 'share' ? 'bg-card font-semibold text-ink shadow-sm' : 'text-muted hover:text-ink'" @click="app.metric = 'share'"><Percent :size="13" />長者比例</button>
        <button type="button" class="flex items-center gap-1 whitespace-nowrap rounded-full px-3.5 py-1.5 text-[13px] transition" :class="app.metric === 'elderly' ? 'bg-card font-semibold text-ink shadow-sm' : 'text-muted hover:text-ink'" @click="app.metric = 'elderly'"><Users :size="13" />長者人數</button>
      </div>
    </section>

    <section>
      <h3 class="text-sm font-bold">多層資料如何參與決策</h3>
      <p class="mt-0.5 text-xs leading-5 text-muted">SkyMeds 把「誰需要、從哪裡出發、送到哪裡、怎樣跨海」放在同一個空間引擎裡計算。</p>
      <div class="card mt-2 divide-y divide-line overflow-hidden">
        <div class="flex items-start gap-3 px-3 py-2.5">
          <span class="icon-badge h-7 w-7 rounded-lg bg-teal-soft text-teal"><Users :size="14" /></span>
          <div class="min-w-0">
            <div class="text-sm font-semibold leading-5">誰最需要</div>
            <div class="text-xs leading-5 text-muted">{{ fmtInt(app.world.meta.counts.stpug) }} 個小合併組的人口與年齡結構，找出長者集中的社區。</div>
          </div>
        </div>
        <div class="flex items-start gap-3 px-3 py-2.5">
          <span class="icon-badge h-7 w-7 rounded-lg bg-amber-soft text-amber"><Hospital :size="14" /></span>
          <div class="min-w-0">
            <div class="text-sm font-semibold leading-5">從哪裡出發</div>
            <div class="text-xs leading-5 text-muted">{{ fmtInt(app.world.meta.counts.hospitals) }} 間醫管局醫院與機構，是配送據點的候選。</div>
          </div>
        </div>
        <div class="flex items-start gap-3 px-3 py-2.5">
          <span class="icon-badge h-7 w-7 rounded-lg bg-agent-soft text-agent"><MapPin :size="14" /></span>
          <div class="min-w-0">
            <div class="text-sm font-semibold leading-5">送到哪裡、誰能接收</div>
            <div class="text-xs leading-5 text-muted">{{ fmtInt(careNetworkCount) }} 個長者中心、安老院與診所，與社區界線做空間疊置。</div>
          </div>
        </div>
        <div class="flex items-start gap-3 px-3 py-2.5">
          <span class="icon-badge h-7 w-7 rounded-lg bg-teal-soft text-teal"><Waves :size="14" /></span>
          <div class="min-w-0">
            <div class="text-sm font-semibold leading-5">怎樣跨海</div>
            <div class="text-xs leading-5 text-muted">{{ fmtInt(app.world.meta.counts.ferryPiers) }} 個渡輪碼頭、道路連通與海岸線，用來算傳統時間，也規劃避開陸地的航線。</div>
          </div>
        </div>
      </div>
    </section>

    <section>
      <h3 class="text-sm font-bold">優先研究的社區</h3>
      <p class="mt-0.5 text-xs leading-5 text-muted">取藥要過海，而且用無人機省下的時間最多（長者人數 × 省下的分鐘）。</p>
      <ul class="card mt-2 divide-y divide-line overflow-hidden">
        <li v-for="(r, i) in priorities" :key="r.community.code">
          <button type="button" class="row-btn" :class="{ 'row-btn-active': app.selected.includes(r.community.code) }" @click="pick(r.community.code, r.community.center, 13.5)">
            <span class="grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-bold" :class="i === 0 ? 'bg-agent text-white' : i < 3 ? 'bg-ink text-white' : 'bg-paper text-muted'">{{ i + 1 }}</span>
            <span class="min-w-0 flex-1">
              <span class="block text-sm font-semibold leading-5">{{ r.community.displayName }}</span>
              <span class="block text-xs leading-4 text-muted">最近的醫院 {{ r.community.nearestHospital.nameTc }}，{{ r.community.nearestHospital.distanceKm.toFixed(1) }} km</span>
              <span v-if="fmtServiceCounts(r.community.servicePoints)" class="block text-[11px] leading-4 text-teal">服務點 {{ r.community.servicePoints.total }}：{{ fmtServiceCounts(r.community.servicePoints) }}</span>
            </span>
            <span class="num shrink-0 text-right text-xs leading-5">
              <span class="block font-semibold">長者 {{ fmtInt(r.community.elderly) }}</span>
              <span class="text-teal">省約 {{ Math.round(r.gapMinutes) }} 分</span>
            </span>
            <ChevronRight :size="16" class="shrink-0 text-muted" />
          </button>
        </li>
        <li v-if="priorities.length === 0" class="px-4 py-3 text-sm text-muted">這個範圍沒有符合的社區。</li>
      </ul>
    </section>

    <section class="flex flex-col gap-5">
      <div>
        <h3 class="text-sm font-bold">只能跨海取藥的島嶼</h3>
        <p class="mt-0.5 text-xs leading-5 text-muted">島上沒有醫院，也沒有道路連往主要陸地，取藥一定要搭船。</p>
        <ul class="card mt-2 divide-y divide-line overflow-hidden text-sm">
          <li v-for="l in islands" :key="l.name">
            <button type="button" class="row-btn" @click="focusOn(l.center, 13)">
              <span class="min-w-0 flex-1">
                <span class="block font-semibold leading-5">{{ l.name }}</span>
                <span class="num block text-xs leading-4 text-muted">{{ l.communities }} 區 ・ 長者 {{ fmtInt(l.elderly) }} 人</span>
              </span>
              <ChevronRight :size="16" class="shrink-0 text-muted" />
            </button>
          </li>
          <li v-if="islands.length === 0" class="px-4 py-3 text-muted">這個範圍沒有符合的島嶼。</li>
        </ul>
      </div>
      <div>
        <h3 class="text-sm font-bold">長者比例最高</h3>
        <p class="mt-0.5 text-xs leading-5 text-muted">人口 3,000 人以上的小合併組裡，65 歲以上占最多的。</p>
        <ul class="card mt-2 divide-y divide-line overflow-hidden text-sm">
          <li v-for="c in topShare" :key="c.code">
            <button type="button" class="row-btn" :class="{ 'row-btn-active': app.selected.includes(c.code) }" @click="pick(c.code, c.center, 13.5)">
              <span class="min-w-0 flex-1">
                <span class="block font-semibold leading-5">{{ c.displayName }}</span>
                <span class="block text-xs text-muted">{{ c.nearestHospital.sameLandmass ? "同一塊陸地上有醫院" : "要過海" }}</span>
              </span>
              <span class="num shrink-0 text-right text-xs leading-5">
                <span class="block font-semibold">{{ pct(c.elderlyShare) }}</span>
                <span class="text-muted">{{ fmtInt(c.elderly) }} 人</span>
              </span>
              <ChevronRight :size="16" class="shrink-0 text-muted" />
            </button>
          </li>
        </ul>
      </div>
    </section>

    <SiteFooter />
  </div>
</template>
