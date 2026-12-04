<script setup lang="ts">
// 各分頁收尾的精簡免責聲明：這兩句是直接影響解讀的限制，必須留在原地；
// 資料出處、AI 使用方式與完整限制都在「關於」分頁。
import { Info } from "lucide-vue-next";
import { app } from "../stores/app";
</script>

<template>
  <footer class="mt-1 rounded-2xl bg-paper px-4 py-3 text-xs leading-5 text-muted ring-1 ring-line">
    <p>人口分布僅作潛在需求的代理指標。航線與時間屬規劃估計，未經任何單位批准。</p>
    <button type="button" class="mt-1.5 inline-flex items-center gap-1 font-semibold text-teal hover:underline" @click="app.module = 'about'">
      <Info :size="13" />資料來源、AI 使用方式與所有限制，見「關於」
    </button>
  </footer>
</template>
