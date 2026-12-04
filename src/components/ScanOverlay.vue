<script setup lang="ts">
// 代理執行中的「掃描」覆層：雷達掃過地圖、掃描線由上而下、四角取景框與狀態文字。
// 純 DOM 與 CSS 動畫（不進 MapLibre 的渲染迴圈）：iPhone Safari 穩定，也不會擋住地圖互動。
// prefers-reduced-motion 時只剩靜態取景框與狀態文字，沒有移動的光影。
import { computed } from "vue";
import { app } from "../stores/app";

const active = computed(() => app.running);
const status = computed(() => app.status || "AI 代理正在分析空間數據");
</script>

<template>
  <div v-if="active" class="scan-overlay" aria-hidden="true">
    <div class="scan-frame">
      <span class="scan-corner scan-corner-tl"></span>
      <span class="scan-corner scan-corner-tr"></span>
      <span class="scan-corner scan-corner-bl"></span>
      <span class="scan-corner scan-corner-br"></span>
    </div>
    <div class="scan-sweep"></div>
    <div class="scan-line"></div>
    <div class="scan-ring scan-ring-1"></div>
    <div class="scan-ring scan-ring-2"></div>
    <div class="scan-status num">
      <span class="scan-dot"></span>{{ status }}
    </div>
  </div>
</template>

<style scoped>
.scan-overlay {
  position: absolute;
  inset: 0;
  z-index: 5;
  pointer-events: none;
  overflow: hidden;
}

/* 四角的取景框：讓整張地圖看起來進入「分析模式」 */
.scan-frame {
  position: absolute;
  inset: 10px;
}
.scan-corner {
  position: absolute;
  width: 26px;
  height: 26px;
  border-color: var(--color-agent);
  border-style: solid;
  border-width: 0;
  opacity: 0.9;
  filter: drop-shadow(0 0 6px rgba(99, 80, 226, 0.55));
}
.scan-corner-tl { top: 0; left: 0; border-top-width: 3px; border-left-width: 3px; border-top-left-radius: 8px; }
.scan-corner-tr { top: 0; right: 0; border-top-width: 3px; border-right-width: 3px; border-top-right-radius: 8px; }
.scan-corner-bl { bottom: 0; left: 0; border-bottom-width: 3px; border-left-width: 3px; border-bottom-left-radius: 8px; }
.scan-corner-br { bottom: 0; right: 0; border-bottom-width: 3px; border-right-width: 3px; border-bottom-right-radius: 8px; }

/* 雷達掃描：以地圖中心為軸旋轉的光楔 */
.scan-sweep {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 160vmax;
  height: 160vmax;
  transform: translate(-50%, -50%);
  background: conic-gradient(from 0deg, rgba(99, 80, 226, 0) 0deg, rgba(99, 80, 226, 0) 305deg, rgba(99, 80, 226, 0.05) 330deg, rgba(99, 80, 226, 0.16) 355deg, rgba(148, 136, 255, 0.28) 360deg);
  border-radius: 50%;
  animation: scan-rotate 3.2s linear infinite;
  mix-blend-mode: multiply;
}

/* 由上而下的掃描線 */
.scan-line {
  position: absolute;
  left: 0;
  right: 0;
  height: 2px;
  background: linear-gradient(90deg, transparent, rgba(99, 80, 226, 0.65) 20%, rgba(148, 136, 255, 0.9) 50%, rgba(99, 80, 226, 0.65) 80%, transparent);
  box-shadow: 0 0 14px rgba(99, 80, 226, 0.5);
  animation: scan-vertical 2.6s ease-in-out infinite;
}

/* 中心擴散的脈動環 */
.scan-ring {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 90px;
  height: 90px;
  margin: -45px 0 0 -45px;
  border: 2px solid rgba(99, 80, 226, 0.5);
  border-radius: 50%;
  animation: scan-pulse 2.4s ease-out infinite;
}
.scan-ring-2 {
  animation-delay: 1.2s;
}

/* 左上角狀態列：等寬數字風格的任務提示 */
.scan-status {
  position: absolute;
  top: 18px;
  left: 20px;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  max-width: min(78%, 460px);
  padding: 7px 12px;
  border-radius: 9999px;
  background: rgba(21, 38, 43, 0.82);
  color: #e9e6ff;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.02em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  backdrop-filter: blur(4px);
}
.scan-dot {
  width: 8px;
  height: 8px;
  flex: none;
  border-radius: 50%;
  background: #9488ff;
  box-shadow: 0 0 8px rgba(148, 136, 255, 0.9);
  animation: scan-blink 1s ease-in-out infinite;
}

@keyframes scan-rotate {
  to { transform: translate(-50%, -50%) rotate(360deg); }
}
@keyframes scan-vertical {
  0% { top: -2px; opacity: 0; }
  8% { opacity: 1; }
  92% { opacity: 1; }
  100% { top: 100%; opacity: 0; }
}
@keyframes scan-pulse {
  0% { transform: scale(0.4); opacity: 0.9; }
  100% { transform: scale(3.2); opacity: 0; }
}
@keyframes scan-blink {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.35; }
}

@media (prefers-reduced-motion: reduce) {
  .scan-sweep,
  .scan-line,
  .scan-ring,
  .scan-dot {
    animation: none;
  }
  .scan-sweep,
  .scan-ring {
    display: none;
  }
  .scan-line {
    top: 50%;
    opacity: 0.4;
  }
}
</style>
