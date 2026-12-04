<script setup lang="ts">
// 第一屏（2026-12-04 站長兩次指示）：不先給地圖，像 ChatGPT 那樣先給一個大的輸入框，大家才知道這是 AI；
// 下面三條建議問題一按就問，再下面教人怎麼寫提示詞。選地區與用瀏覽器定位留著，收成次要入口。
import { computed, nextTick, ref } from "vue";
import { ArrowRight, ArrowUp, LocateFixed, MapPin, MessageSquareText } from "lucide-vue-next";
import { app, ask, cancelLocating, goWhere, openModule, useMyLocation } from "../../stores/app";
import { districtsOf, placesOfDistrict, REGION_LABEL } from "../../../shared/engine";
import type { District, Region } from "../../../shared/types";
import { EXAMPLES } from "../agent/examples";
import SiteHeader from "../../components/SiteHeader.vue";

const text = ref("");
const input = ref<HTMLTextAreaElement | null>(null);

/** 一按就問的三條建議問題：坪洲的示範、讓代理自己比較據點、全離島的排序 */
const SUGGESTED = ["我在坪洲，藥可以怎樣送到我手上？", "我在南丫島，哪間醫院當據點最好？", "離島的長者，哪個社區最值得先做？"];

/** 輸入框跟著文字長高（最多四行） */
async function resize(): Promise<void> {
  await nextTick();
  const el = input.value;
  if (!el) return;
  el.style.height = "auto";
  el.style.height = `${Math.min(el.scrollHeight, 4 * 30 + 24)}px`;
}

function send(): void {
  const value = text.value.trim();
  if (!value) return;
  text.value = "";
  ask(value);
}

/** 選字還沒選完（輸入法組字中）的 Enter 是確認字，不是送出 */
function onKeydown(event: KeyboardEvent): void {
  if (event.key !== "Enter" || event.shiftKey) return;
  if (event.isComposing || event.keyCode === 229) return;
  event.preventDefault();
  send();
}

/** 帶進輸入框、改一改再送出的範例 */
async function fill(example: string): Promise<void> {
  text.value = example;
  await resize();
  input.value?.focus();
}

const picking = ref(false);
const REGIONS: { id: Region; label: string }[] = (["HK", "KLN", "NT"] as Region[]).map((id) => ({ id, label: REGION_LABEL[id] }));
const region = ref<Region>("HK");
const districts = computed(() => (app.districts ? districtsOf(app.districts, region.value) : []));
const byName = (name: string): District | undefined => app.districts?.find((d) => d.name === name);

/** 選了一個有島的區之後，再問在哪一座、哪一帶：島各一個選項，有道路的大嶼山列出幾個地名 */
const follow = ref<string | null>(null);
const chips = computed(() => {
  const district = follow.value ? byName(follow.value) : undefined;
  if (!district || !app.world) return [];
  return placesOfDistrict(app.world, district).flatMap((place) =>
    place.roadConnected
      ? place.names.filter((name) => name !== place.landmass).slice(0, 4).map((name) => ({ place: name, landmass: place.landmass, hint: "" }))
      : [{ place: place.landmass, landmass: place.landmass, hint: place.acrossWater ? "取藥要過海" : "出入靠渡輪" }],
  );
});

function pickRegion(id: Region) {
  region.value = id;
  follow.value = null;
}

function pickDistrict(district: District) {
  if (app.world && placesOfDistrict(app.world, district).length) follow.value = district.name;
  else goWhere({ place: district.name, landmass: "", district: district.name, via: "picker" });
}

function pickChip(chip: { place: string; landmass: string }) {
  goWhere({ place: chip.place, landmass: chip.landmass, district: follow.value ?? "", via: "picker" });
}

const ready = computed(() => !!app.world && !!app.districts);
const LOCATING_TEXT: Record<string, string> = {
  denied: "瀏覽器沒有允許定位。請在網址列的權限裡開啟定位，或直接選擇地區。",
  unavailable: "這個瀏覽器不支援定位，請直接選擇地區。",
  outside: "你現在的位置不在香港境內，請選擇地區。",
  failed: "讀不到你的位置。請再試一次，或直接選擇地區。",
};
</script>

<template>
  <div class="min-h-dvh bg-card">
    <SiteHeader />

    <main class="mx-auto w-full max-w-[680px] px-5 pb-10 pt-4 sm:pt-5">
      <img
        src="/brand/hero.webp"
        alt="無人機把藥物從醫院帶過海，送到島上"
        width="1400"
        height="800"
        fetchpriority="high"
        decoding="async"
        class="aspect-[7/3] w-full rounded-3xl object-cover sm:aspect-[10/3]"
      />
      <h1 class="mt-6 text-[30px] font-bold leading-[1.2] tracking-tight sm:text-[36px]">藥，送到你家附近。</h1>
      <p class="mt-2.5 text-[17px] leading-7 text-ink-2">離島的長者取一次藥，來回要兩小時；無人機，15 分鐘。</p>

      <section class="mt-5 rounded-[28px] bg-card p-4 shadow-card ring-1 ring-line sm:p-5" aria-label="問 AI 代理">
        <form data-testid="ask-form" @submit.prevent="send">
          <div class="prompt-box">
            <textarea
              ref="input"
              v-model="text"
              rows="1"
              class="min-h-14 w-full resize-none bg-transparent text-[18px] leading-[30px] text-ink placeholder:text-muted focus:outline-none"
              placeholder="我在離島，藥可以怎樣送到我手上？"
              aria-label="問 AI 代理"
              data-testid="ask-input"
              @input="resize"
              @keydown="onKeydown"
            ></textarea>
            <button type="submit" class="send" :disabled="!text.trim()" aria-label="送出" data-testid="ask-send"><ArrowUp :size="22" :stroke-width="2.6" /></button>
          </div>
        </form>

        <div class="eyebrow mt-4 text-muted">試試這樣問</div>
        <div class="mt-2 flex flex-col gap-2">
          <button v-for="s in SUGGESTED" :key="s" type="button" class="suggest" data-testid="suggest" @click="ask(s)">
            <MessageSquareText :size="18" class="shrink-0 text-agent" />
            <span class="min-w-0 flex-1 text-left">{{ s }}</span>
            <ArrowRight :size="16" class="shrink-0 text-muted" />
          </button>
        </div>
      </section>

      <div class="mt-3 grid grid-cols-2 gap-2">
        <button type="button" class="btn btn-ghost h-12 text-[15px]" :disabled="app.locating === 'pending'" data-testid="use-location" @click="useMyLocation">
          <LocateFixed :size="18" />{{ app.locating === "pending" ? "正在定位…" : "使用我現在的位置" }}
        </button>
        <button type="button" class="btn btn-ghost h-12 text-[15px]" :aria-expanded="picking" data-testid="pick-district" @click="picking = !picking"><MapPin :size="18" />選擇地區</button>
      </div>
      <div v-if="app.locating" class="mt-3 flex items-start gap-3 rounded-2xl bg-coral-soft px-4 py-3" role="status" data-testid="locating">
        <p class="min-w-0 flex-1 text-[15px] leading-6 text-coral">
          {{ app.locating === "pending" ? "瀏覽器會問你要不要允許定位。座標只用在你的裝置上，換成地區與地名。" : LOCATING_TEXT[app.locating] }}
        </p>
        <button v-if="app.locating === 'pending'" type="button" class="shrink-0 text-sm font-semibold text-coral underline" @click="cancelLocating">取消</button>
      </div>

      <section v-if="picking" class="card mt-3 p-4" aria-label="選擇地區">
        <div class="text-[16px] font-bold">你在哪一區？<span v-if="!ready" class="ml-2 text-sm font-normal text-muted">地區載入中…</span></div>
        <div role="tablist" aria-label="香港島、九龍或新界" class="seg mt-3">
          <button v-for="r in REGIONS" :key="r.id" role="tab" type="button" :aria-selected="region === r.id" @click="pickRegion(r.id)">{{ r.label }}</button>
        </div>
        <div class="mt-3 flex flex-wrap gap-2">
          <button v-for="d in districts" :key="d.code" type="button" class="pick" :aria-expanded="follow === d.name" @click="pickDistrict(d)">{{ d.name }}</button>
        </div>
        <div v-if="follow" class="mt-4 border-t border-line pt-4" data-testid="follow-up">
          <div class="text-[16px] font-semibold">你在{{ follow }}的哪裡？</div>
          <div class="mt-3 flex flex-wrap gap-2">
            <button v-for="chip in chips" :key="chip.place" type="button" class="pick" @click="pickChip(chip)">
              {{ chip.place }}<span v-if="chip.hint" class="ml-1.5 text-xs font-normal text-coral">{{ chip.hint }}</span>
            </button>
            <button v-if="byName(follow)" type="button" class="pick pick-quiet" @click="pickDistrict(byName(follow)!)">其他地方</button>
          </div>
        </div>
      </section>

      <section class="mt-6" aria-label="怎麼寫提示詞">
        <div class="eyebrow text-muted">不知道怎麼問？</div>
        <p class="mt-1 text-[15px] leading-6 text-ink-2">寫出你在哪裡，加上想解決的事就好。地名可以用坪洲、長洲、南丫島、東涌，或任何一區（「我在大埔」）；也可以指明據點。按一下帶進輸入框，改一改再送出：</p>
        <div class="mt-2.5 flex flex-wrap gap-2">
          <button v-for="e in EXAMPLES" :key="e.text" type="button" class="pick pick-text" data-testid="example" @click="fill(e.text)">{{ e.text }}</button>
        </div>
      </section>
    </main>

    <footer class="border-t border-line">
      <div class="mx-auto max-w-[680px] px-5 py-5 text-[13px] leading-6 text-muted">
        <p>這是「空間數據共享平台大獎 2026」的參賽原型。航線與時間是規劃用的估計，並非批准的飛行航線；人口分布是潛在需求的代理指標。</p>
        <p class="mt-1">
          定位只在本機換成地區與地名，座標不會上傳；交給 AI 代理（Cloudflare Workers AI）的只有你輸入的一句話，請不要輸入個人資料。
          <button type="button" class="font-semibold text-teal hover:underline" @click="openModule('about')">資料來源與所有限制</button>
        </p>
      </div>
    </footer>
  </div>
</template>
