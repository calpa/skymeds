<script setup lang="ts">
// 每一個畫面共用的頁首：商標（回到第一屏）、目前所在的地方、三個次要的功能。
// 2026-12-04 站長：「第一次載入的時候用戶不知道如何使用」：頁首只留必要的東西，AI 代理不再是分頁，選好地方之後才登場。
import type { Component } from "vue";
import { Compass, Info, MapPin, Scale } from "lucide-vue-next";
import { app, goHome, openModule } from "../stores/app";
import type { Module } from "../stores/app";

defineProps<{
  /** 目前所在的地方（坪洲、沙田區）；還沒選的時候不顯示 */
  place?: string;
}>();

const LINKS: { id: Module; label: string; icon: Component }[] = [
  { id: "discover", label: "探索", icon: Compass },
  { id: "compare", label: "比較", icon: Scale },
  { id: "about", label: "關於", icon: Info },
];
</script>

<template>
  <header class="sticky top-0 z-30 shrink-0 border-b border-line bg-card/92 backdrop-blur-md">
    <div class="mx-auto flex h-14 max-w-[1240px] items-center gap-2 px-3 sm:gap-3 sm:px-5">
      <a href="/" class="flex shrink-0 items-center gap-2" aria-label="SkyMeds 首頁" @click.prevent="goHome()">
        <img src="/brand/icon-192.png" width="32" height="32" class="rounded-[9px]" alt="" />
        <span class="text-[16px] font-bold tracking-tight">SkyMeds</span>
        <span class="hidden text-xs text-muted md:inline">藥到家・跨越山海</span>
      </a>

      <button v-if="place" type="button" class="flex min-w-0 items-center gap-1.5 rounded-full bg-teal-soft py-1.5 pl-2.5 pr-3 text-sm font-semibold text-teal-deep transition hover:brightness-95" aria-label="更改地區" data-testid="where" @click="goHome()">
        <MapPin :size="14" class="shrink-0" />
        <span class="truncate">{{ place }}</span>
        <span class="hidden text-xs font-normal text-teal sm:inline">更改</span>
      </button>

      <nav class="ml-auto flex shrink-0 items-center gap-0.5" aria-label="其他功能">
        <button
          v-for="link in LINKS"
          :key="link.id"
          type="button"
          class="nav-link"
          :class="{ 'nav-link-active': app.module === link.id }"
          :aria-current="app.module === link.id ? 'page' : undefined"
          @click="openModule(link.id)"
        >
          <component :is="link.icon" :size="15" :stroke-width="2.2" class="hidden sm:block" />
          <span>{{ link.label }}</span>
        </button>
      </nav>
    </div>
  </header>
</template>
