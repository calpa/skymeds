// anime.js 的小包裝：畫面只跟這裡打交道。系統設定「減少動態效果」時一律直接跳到終點。
import { animate, stagger } from "animejs";

const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

type Targets = Element | Element[] | NodeListOf<Element> | string | null | undefined;

/** 進場：往上浮 10 像素並淡入。傳多個元素就依序錯開 */
export function enter(targets: Targets, delay = 0, gap = 45): void {
  if (!targets || reduced()) return;
  animate(targets, { translateY: [10, 0], opacity: [0, 1], duration: 420, delay: stagger(gap, { start: delay }), ease: "outExpo" });
}

/** 從縮小彈回原來的大小（地圖上的標記用） */
export function pop(targets: Targets): void {
  if (!targets || reduced()) return;
  animate(targets, { scale: [0.5, 1], opacity: [0, 1], duration: 520, ease: "outBack" });
}

/** 沿著橫軸滑到指定位置並改變寬度（分頁列底下那塊會動的底色） */
export function glide(target: HTMLElement, x: number, width: number): void {
  if (reduced()) {
    target.style.transform = `translateX(${x}px)`;
    target.style.width = `${width}px`;
    return;
  }
  animate(target, { translateX: x, width, duration: 420, ease: "outExpo" });
}

/** 把寬度從 0 補間到百分比（比較用的長條） */
export function growBar(target: HTMLElement, percent: number): void {
  if (reduced()) {
    target.style.width = `${percent}%`;
    return;
  }
  animate(target, { width: ["0%", `${percent}%`], duration: 900, ease: "outExpo" });
}

/** 數字從 from 數到 to；回傳取消的函式 */
export function countUp(from: number, to: number, duration: number, onFrame: (value: number) => void): () => void {
  const state = { v: from };
  if (reduced() || !Number.isFinite(to)) {
    onFrame(to);
    return () => {};
  }
  const anim = animate(state, { v: to, duration, ease: "outExpo", onUpdate: () => onFrame(state.v) });
  return () => anim.cancel();
}

/** 一條可以取消的補間：onFrame 每一幀收到 0 到 1，結束時呼叫 onDone */
export function tween(duration: number, ease: string, onFrame: (t: number) => void, onDone?: () => void): () => void {
  const state = { t: 0 };
  if (reduced()) {
    onFrame(1);
    onDone?.();
    return () => {};
  }
  const anim = animate(state, { t: 1, duration, ease, onUpdate: () => onFrame(state.t), onComplete: () => onDone?.() });
  return () => anim.cancel();
}

/** 反覆上下漂浮（標記、頭像） */
export function float(targets: Targets): void {
  if (!targets || reduced()) return;
  animate(targets, { translateY: [{ to: -4, duration: 1400, ease: "inOutSine" }, { to: 0, duration: 1400, ease: "inOutSine" }], loop: true });
}
