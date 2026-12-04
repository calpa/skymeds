<script setup lang="ts">
// 有道路連到醫院的地方，不用規劃航線：告訴使用者這裡取藥不用過海、區內有什麼服務（用瀏覽器定位時再算離你最近的），
// 然後把真正需要跨海送藥的社區端上來。所有數字都是空間疊置的結果（shared/engine/locate.ts）。
import { computed, type Component } from "vue";
import { ArrowRight, Building2, HeartHandshake, Hospital, Stethoscope } from "lucide-vue-next";
import { describeDistrict, islandPlaces, nearestTo, type IslandPlace } from "../../../shared/engine";
import { app, goWhere } from "../../stores/app";
import { fmtInt } from "../../lib/format";
import type { ServicePoint } from "../../../shared/types";

const where = computed(() => app.where);
const district = computed(() => (where.value ? app.districts?.find((d) => d.name === where.value?.district) ?? null : null));
const summary = computed(() => (app.world && district.value ? describeDistrict(app.world, district.value) : null));
const islands = computed(() => (app.world ? islandPlaces(app.world) : []));

/** 三種情況：選了地方（東涌）、只選了地區（沙田區）、選了有島的地區的「其他地方」（離島區） */
const intro = computed(() => {
  const name = where.value?.place ?? "";
  const districtName = district.value?.name ?? name;
  if (where.value?.landmass) return { title: "這裡取藥，不用過海。", text: `${name}有道路連到醫院，藥物經陸路就送到。` };
  const ferry = summary.value?.islands.filter((i) => !i.roadConnected).map((i) => i.landmass) ?? [];
  if (ferry.length) return { title: "這裡大部分地方，取藥不用過海。", text: `${districtName}有道路連到醫院的地方，藥物經陸路就送到；${ferry.join("、")}要靠渡輪。` };
  return { title: "這裡取藥，不用過海。", text: `${districtName}有道路連到醫院，藥物經陸路就送到。` };
});

const stats = computed(() => {
  const s = summary.value;
  if (!s) return [];
  const rows: { icon: Component; label: string; value: string }[] = [
    { icon: HeartHandshake, label: "長者鄰舍中心", value: `${s.servicePoints.elderlyCentres} 間` },
    { icon: Stethoscope, label: "普通科門診", value: `${s.servicePoints.primaryClinics} 間` },
    { icon: Building2, label: "專科門診診所", value: `${s.servicePoints.specialistClinics} 間` },
  ];
  return rows;
});

/** 用瀏覽器定位的時候：離你最近的長者中心、普通科門診與醫院 */
const nearest = computed(() => {
  const pt = where.value?.point;
  const world = app.world;
  if (!pt || !world) return [];
  const at = (p: ServicePoint) => [p.lng, p.lat] as [number, number];
  const out: { label: string; name: string; km: number }[] = [];
  const centre = nearestTo(pt, world.servicePoints.filter((p) => p.category === "elderly-centre"), at);
  if (centre) out.push({ label: "長者鄰舍中心", name: centre.item.nameTc, km: centre.km });
  const clinic = nearestTo(pt, world.servicePoints.filter((p) => p.category === "primary-clinic"), at);
  if (clinic) out.push({ label: "普通科門診", name: clinic.item.nameTc, km: clinic.km });
  const hospital = nearestTo(pt, world.facilities.filter((f) => f.kind === "hospital"), (f) => [f.lng, f.lat]);
  if (hospital) out.push({ label: "醫院", name: hospital.item.nameTc, km: hospital.km });
  return out;
});

const hint = (place: IslandPlace): string => (place.acrossWater ? "島上沒有醫院，取藥要過海" : "出入靠渡輪，專科藥物要過海");

function see(landmass: string) {
  if (where.value) goWhere({ place: landmass, landmass, district: where.value.district, via: "picker" });
}
</script>

<template>
  <div class="flex flex-col gap-3.5">
    <section class="card p-5 sm:p-6" data-testid="local-answer">
      <div class="eyebrow text-teal">你在{{ where?.place }}<template v-if="district && district.name !== where?.place">・{{ district.name }}</template></div>
      <h1 class="mt-1 text-[26px] font-bold leading-[1.2] tracking-tight sm:text-[30px]">{{ intro.title }}</h1>
      <p class="mt-2 text-[15px] leading-6 text-ink-2">{{ intro.text }}</p>

      <dl v-if="stats.length" class="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
        <div v-for="s in stats" :key="s.label" class="rounded-2xl bg-paper p-3 last:col-span-2 sm:last:col-span-1">
          <dt class="flex items-center gap-1.5 text-xs leading-5 text-muted"><component :is="s.icon" :size="14" class="shrink-0 text-teal" />{{ s.label }}</dt>
          <dd class="num mt-1.5 text-[20px] font-bold leading-none">{{ s.value }}</dd>
        </div>
      </dl>
      <p v-if="summary?.hospitals.length" class="mt-3 text-[14px] leading-6 text-ink-2">區內醫院：{{ summary.hospitals.map((h) => h.nameTc).join("、") }}。</p>
      <p v-if="summary" class="mt-1 text-xs leading-5 text-muted">{{ district?.name }}的合計：服務點與醫院依位置落在區界內計算。</p>

      <div v-if="nearest.length" class="mt-4 rounded-2xl bg-teal-soft p-4 text-teal-deep" data-testid="nearest">
        <div class="eyebrow">離你最近</div>
        <ul class="mt-1.5 space-y-1">
          <li v-for="n in nearest" :key="n.label" class="flex items-baseline justify-between gap-3 text-[14px] leading-6">
            <span>{{ n.label }}：{{ n.name }}</span><span class="num shrink-0 font-semibold">{{ n.km.toFixed(1) }} 公里</span>
          </li>
        </ul>
      </div>
    </section>

    <section v-if="islands.length" class="card p-5" data-testid="island-list">
      <div class="eyebrow text-coral">需要跨海送藥的社區</div>
      <h2 class="mt-1 text-lg font-bold leading-snug">無人機真正幫得上的是這些島</h2>
      <ul class="mt-3 divide-y divide-line">
        <li v-for="p in islands" :key="p.landmass">
          <button type="button" class="row-btn" @click="see(p.landmass)">
            <span class="icon-badge h-10 w-10 rounded-xl bg-coral-soft text-coral"><Hospital :size="18" /></span>
            <span class="min-w-0 flex-1">
              <span class="block text-[15px] font-bold">{{ p.landmass }}</span>
              <span class="block text-xs leading-5 text-muted">65 歲以上 {{ fmtInt(p.elderly) }} 人・{{ hint(p) }}</span>
            </span>
            <span class="flex shrink-0 items-center gap-1 text-sm font-semibold text-teal-deep">看方案<ArrowRight :size="16" /></span>
          </button>
        </li>
      </ul>
    </section>
  </div>
</template>
