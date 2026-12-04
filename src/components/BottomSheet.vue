<script setup lang="ts">
// 手機的底部面板：壓在地圖下方，拉把手在三個高度之間切換。面板自己不捲動頁面，內容在面板裡捲。
import { computed, onBeforeUnmount, ref, watch } from "vue";

const props = defineProps<{
  /** 三個停駐高度（像素，由矮到高）：微開、半開、全開 */
  stops: number[];
  /** 目前停在第幾個高度 */
  stop: number;
}>();
const emit = defineEmits<{ (e: "update:stop", value: number): void; (e: "resize", px: number): void }>();

const scroller = ref<HTMLElement | null>(null);
const dragging = ref(false);
const dragPx = ref(0);

const MIN_PX = 96;
const target = computed(() => props.stops[Math.min(props.stop, props.stops.length - 1)] ?? MIN_PX);
const maxHeight = computed(() => props.stops[props.stops.length - 1] ?? MIN_PX);
const height = computed(() => Math.min(maxHeight.value, Math.max(MIN_PX, target.value + dragPx.value)));

let startY = 0;
let lastY = 0;
// 拖完放開時瀏覽器還會補一個 click：拖過就把它吃掉，不然剛拉開的面板會被點回去
let suppressClick = false;

function onPointerDown(event: PointerEvent) {
  if (event.button !== 0 && event.pointerType === "mouse") return;
  suppressClick = false;
  dragging.value = true;
  startY = lastY = event.clientY;
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
}

function onPointerMove(event: PointerEvent) {
  if (!dragging.value) return;
  lastY = event.clientY;
  dragPx.value = event.clientY - startY;
}

function onPointerUp() {
  if (!dragging.value) return;
  dragging.value = false;
  const moved = lastY - startY;
  dragPx.value = 0;
  if (Math.abs(moved) > 6) suppressClick = true;
  // 往下拉超過 40 像素就往下掉一級，往上拉就往上升一級；輕輕拉放回原本的高度
  if (moved > 40 && props.stop > 0) emit("update:stop", props.stop - 1);
  else if (moved < -40 && props.stop < props.stops.length - 1) emit("update:stop", props.stop + 1);
}

function toggle() {
  if (suppressClick) {
    suppressClick = false;
    return;
  }
  emit("update:stop", props.stop === 0 ? 1 : 0);
}

// 還沒全開的時候往下捲內容，先把面板拉到全開，不然只在窄窄一條裡捲，很難用
let expanding = false;
function onScroll() {
  const el = scroller.value;
  if (!el || expanding || props.stop >= props.stops.length - 1 || el.scrollTop < 12) return;
  expanding = true;
  const keep = el.scrollTop;
  emit("update:stop", props.stops.length - 1);
  window.setTimeout(() => {
    if (scroller.value) scroller.value.scrollTop = keep;
    expanding = false;
  }, 320);
}

watch(height, (px) => emit("resize", px), { immediate: true });
onBeforeUnmount(() => emit("resize", 0));
</script>

<template>
  <section
    class="sheet absolute inset-x-0 bottom-0 z-10 flex flex-col"
    :style="{ height: `${height}px`, transition: dragging ? 'none' : 'height 0.3s cubic-bezier(0.2, 0.8, 0.2, 1)' }"
  >
    <button
      type="button"
      class="sheet-handle relative flex h-7 w-full shrink-0 touch-none items-end justify-center pb-1.5"
      aria-label="調整面板高度"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="onPointerUp"
      @click="toggle"
    >
      <span class="h-1 w-9 rounded-full bg-line"></span>
    </button>
    <div ref="scroller" class="panel-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-[max(20px,env(safe-area-inset-bottom))] pt-2" @scroll.passive="onScroll">
      <slot />
    </div>
  </section>
</template>
