<script setup lang="ts">
// 關於：為什麼做這個原型、為什麼用 CSDI、資料從哪裡來、AI 如何負責任地使用、這個原型不做的事。
// 這些內容以前塞在每一個分頁的收尾，第一眼像說明文件；現在收進自己的分頁，需要的時候才看。
import { computed } from "vue";
import { BrainCircuit, Building2, Database, HeartHandshake, Rocket, Scale, Users } from "lucide-vue-next";
import { app } from "../../stores/app";

const builtAt = computed(() => {
  const iso = app.world?.meta.builtAt;
  return iso ? new Date(iso).toLocaleDateString("zh-HK", { year: "numeric", month: "numeric", day: "numeric" }) : "";
});

const dataSources = computed(() => (app.world?.meta.sources ?? []).filter((s) => s.id !== "roads" && s.id !== "places" && s.id !== "landFar"));
const baseSources = computed(() => (app.world?.meta.sources ?? []).filter((s) => s.id === "roads" || s.id === "places" || s.id === "landFar"));
const counts = computed(() => app.world?.meta.counts);

const WHY_CSDI = [
  "權威與持續更新：人口普查與醫院目錄由政府部門發佈，不是社群編輯或爬蟲拼湊，決策能向持份者交代出處。",
  "空間就緒：資料自帶界線與座標、有標準化元數據與 API，可以直接進入分析管線，不需要人工對表。",
  "可擴展：平台已發佈超過 1,100 個數據集。這個原型已經接入人口、醫院、長者服務、診所與渡輪碼頭，之後更多數據集都可以沿用同一條管線接入。",
  "免費開放：物流業者、社福機構與政府部門用的是同一份資料，協作時不用各自買一套地圖。",
];

const WHY_NOT = [
  "一般導航地圖回答「怎麼走」，不回答「值不值得用另一種方式走」：它不會比較渡輪轉乘與直飛的時間差，也不知道哪個社區的長者最多。",
  "人工經驗排線無法規模化：香港有 211 個小合併組、44 間醫院與機構，組合超過人能逐一評估的範圍，而且每次人口資料更新都要重來。",
  "純 AI 生成不可靠：模型會編造距離與時間。這裡的 AI 只負責理解需求與選取代碼，每一個數字都由確定性引擎重算並驗證給使用者看。",
];

const WHO = [
  { icon: HeartHandshake, title: "離島與跨海社區的長者", text: "覆診取藥不用再花半天搭船轉車；慢性病的處方續配可以穩定送達。" },
  { icon: Building2, title: "醫管局與藥劑部門", text: "用同一份公開資料評估外展配送的據點與服務範圍，規劃有數字支持。" },
  { icon: Rocket, title: "低空經濟營運者", text: "特區政府正推動低空經濟監管沙盒，醫療配送是最具社會價值的場景之一；這裡提供選址與需求的量化依據。" },
  { icon: Users, title: "社福機構與地區組織", text: "知道哪些社區的長者最依賴跨海交通，外展服務與藥物教育可以先去到最需要的地方。" },
];

const RESPONSIBLE = [
  "AI 代理只挑代碼（哪間醫院、哪些社區）；座標、距離、時間、人口數字全部由確定的引擎計算。",
  "方案產生後一律由引擎重建並做輸出驗證，逐項結果顯示給使用者看。",
  "模型沒有完成、或 AI 不可用時，自動退回不靠模型的規則版。",
];

const LIMITS = [
  "人口分布僅作潛在需求的代理指標，與實際訂單及個人就醫紀錄無關。",
  "航線與時間是規劃用的估計，不是任何單位批准的飛行航線；示意禁飛區不是民航處公布的正式界線。",
  "渡輪航程已按運輸署服務詳情核對；等船與兩端接駁時間仍是估計，會在畫面上分開標示。",
  "地圖上的道路與地名只用來辨認位置，不參與計算。",
];
</script>

<template>
  <div class="flex flex-col gap-6">
    <section>
      <div class="eyebrow text-agent">空間數據智慧賦能 創造無限可能 ∞</div>
      <h2 class="section-title mt-1">為什麼是 SkyMeds</h2>
      <p class="mt-2 text-[13px] leading-6 text-muted">
        香港約兩成人口是 65 歲以上的長者。坪洲、南丫島沒有醫院，長洲只有一間小型社區醫院，專科覆診與配藥都要跨海。
        無人機直線飛行可以大幅縮短這段距離。但在哪裡設據點、先服務哪些社區，不能憑感覺。
        SkyMeds 用空間數據回答這個問題，AI 代理負責理解需求，確定性引擎負責每一個數字。
      </p>
    </section>

    <section>
      <h3 class="flex items-center gap-1.5 text-sm font-bold"><Database :size="15" class="text-teal" />為什麼建基於 CSDI，而不是別的平台</h3>
      <ul class="mt-2 space-y-2 text-[13px] leading-6 text-muted">
        <li v-for="line in WHY_CSDI" :key="line" class="flex gap-2"><span class="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-teal"></span>{{ line }}</li>
      </ul>
    </section>

    <section>
      <h3 class="flex items-center gap-1.5 text-sm font-bold"><BrainCircuit :size="15" class="text-agent" />為什麼不是導航地圖、人工經驗或純 AI</h3>
      <ul class="mt-2 space-y-2 text-[13px] leading-6 text-muted">
        <li v-for="line in WHY_NOT" :key="line" class="flex gap-2"><span class="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-agent"></span>{{ line }}</li>
      </ul>
    </section>

    <section>
      <h3 class="flex items-center gap-1.5 text-sm font-bold"><Users :size="15" class="text-coral" />誰會受益</h3>
      <div class="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div v-for="w in WHO" :key="w.title" class="card p-3.5">
          <span class="icon-badge h-8 w-8 rounded-lg bg-coral-soft text-coral"><component :is="w.icon" :size="16" /></span>
          <div class="mt-2 text-[13px] font-bold leading-5">{{ w.title }}</div>
          <p class="mt-1 text-xs leading-5 text-muted">{{ w.text }}</p>
        </div>
      </div>
    </section>

    <section>
      <h3 class="flex items-center gap-1.5 text-sm font-bold"><Database :size="15" class="text-teal" />空間數據從哪裡來</h3>
      <ul class="mt-2 space-y-1.5 text-[13px] leading-6 text-muted">
        <li v-for="s in dataSources" :key="s.id">
          <span class="font-semibold text-ink-2">{{ s.label }}</span>：{{ s.provider }}
          <span v-if="s.dataset" class="num text-xs">（資料集 {{ s.dataset }}）</span>
        </li>
        <li class="num">{{ counts?.stpug }} 個小合併組、{{ counts?.hospitals }} 間醫院與機構，以及 {{ counts?.servicePoints }} 個長者服務、診所與渡輪碼頭服務點，全部是政府開放資料。</li>
      </ul>
      <p class="mt-1.5 text-xs leading-5 text-muted">
        底圖參考（不參與計算）：<span v-for="s in baseSources" :key="s.id">{{ s.label }}、</span>© OpenStreetMap 貢獻者，依
        <a class="text-teal underline" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">Open Database License</a> 使用。
        <span v-if="builtAt" class="num">資料整理於 {{ builtAt }}。</span>
      </p>
    </section>

    <section>
      <h3 class="flex items-center gap-1.5 text-sm font-bold"><BrainCircuit :size="15" class="text-agent" />AI 如何負責任地使用</h3>
      <ul class="mt-2 list-disc space-y-1 pl-5 text-[13px] leading-6 text-muted">
        <li v-for="line in RESPONSIBLE" :key="line">{{ line }}</li>
      </ul>
    </section>

    <section>
      <h3 class="flex items-center gap-1.5 text-sm font-bold"><Scale :size="15" class="text-amber" />這個原型不做的事</h3>
      <ul class="mt-2 list-disc space-y-1 pl-5 text-[13px] leading-6 text-muted">
        <li v-for="line in LIMITS" :key="line">{{ line }}</li>
      </ul>
    </section>

    <p class="num border-t border-line pt-4 text-xs leading-5 text-muted">
      SkyMeds「藥到家・跨越山海」・「空間數據共享平台大獎 2026」組別四參賽作品<br />
      人口分布僅作潛在需求的代理指標。航線屬規劃估計，未經任何單位批准。
    </p>
  </div>
</template>
