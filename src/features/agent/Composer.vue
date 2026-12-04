<script setup lang="ts">
// 輸入需求的那一塊：範例、規劃方式、開始按鈕，與 AI 在這裡做什麼、不做什麼。
import { computed } from "vue";
import { Bot, Cpu, RotateCcw, Send, ShieldCheck } from "lucide-vue-next";
import { app } from "../../stores/app";
import { EXAMPLES } from "./examples";

const emit = defineEmits<{ (e: "run"): void }>();

const prompt = computed({ get: () => app.draftPrompt, set: (value: string) => (app.draftPrompt = value) });
const mode = computed({ get: () => app.planMode, set: (value: "agent" | "rules") => (app.planMode = value) });

const GUARANTEES = [
  { icon: Bot, text: "模型只挑代碼" },
  { icon: Cpu, text: "數字由引擎算" },
  { icon: ShieldCheck, text: "輸出驗證逐項核對" },
  { icon: RotateCcw, text: "AI 不可用退回規則版" },
];
</script>

<template>
  <div>
    <textarea
      v-model="prompt"
      rows="3"
      class="panel-scroll mt-1 w-full resize-none rounded-xl bg-paper p-3 text-sm leading-6 ring-1 ring-line transition focus:ring-2 focus:ring-agent focus:outline-none"
      placeholder="例如：改善坪洲長者的藥物配送服務"
      aria-label="配送需求"
      @keydown.meta.enter="emit('run')"
      @keydown.ctrl.enter="emit('run')"
    ></textarea>
    <div class="no-scrollbar -mx-4 mt-2 flex gap-1.5 overflow-x-auto px-4">
      <button v-for="e in EXAMPLES" :key="e.label" type="button" class="chip shrink-0" :class="prompt === e.text ? 'chip-active' : ''" @click="prompt = e.text">{{ e.label }}</button>
    </div>
    <div class="mt-3 flex items-center gap-2">
      <div class="inline-flex shrink-0 rounded-full bg-paper p-1 ring-1 ring-line" role="group" aria-label="規劃方式">
        <button
          type="button"
          class="whitespace-nowrap rounded-full px-3 py-1.5 text-[13px] transition"
          :class="mode === 'agent' ? 'bg-agent-soft font-semibold text-agent-deep' : 'text-muted hover:text-ink'"
          @click="mode = 'agent'"
        >
          AI 代理
        </button>
        <button
          type="button"
          class="whitespace-nowrap rounded-full px-3 py-1.5 text-[13px] transition"
          :class="mode === 'rules' ? 'bg-agent-soft font-semibold text-agent-deep' : 'text-muted hover:text-ink'"
          @click="mode = 'rules'"
        >
          規則版
        </button>
      </div>
      <button type="button" class="btn btn-primary ml-auto" :disabled="app.running || !prompt.trim()" @click="emit('run')">
        <span v-if="app.running" class="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent"></span>
        <Send v-else :size="16" />
        {{ app.running ? "代理執行中" : "開始規劃" }}
      </button>
    </div>
    <ul class="mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px] leading-4 text-muted">
      <li v-for="g in GUARANTEES" :key="g.text" class="flex items-center gap-1.5"><component :is="g.icon" :size="13" class="shrink-0 text-agent" />{{ g.text }}</li>
    </ul>
  </div>
</template>
