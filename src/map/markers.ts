// 地圖上的 DOM 標記：據點、目標、無人機、選取的社區。圖示用 Lucide，與介面同一套。
// 標記都不攔截地圖的點擊與拖曳（CSS 的 .mk { pointer-events: none }）。
import { createVNode, render } from "vue";
import type { Component } from "vue";
import { Hospital, MapPin, Plane } from "lucide-vue-next";

function mountIcon(parent: HTMLElement, icon: Component, size: number): void {
  render(createVNode(icon, { size, strokeWidth: 2.4, color: "currentColor" }), parent);
}

function badge(className: string, icon: Component, size: number): HTMLElement {
  const el = document.createElement("span");
  el.className = `mk-badge ${className}`;
  mountIcon(el, icon, size);
  return el;
}

/** 配送據點（醫院）：深色徽章、紫羅蘭色的脈動光暈、下面掛著醫院名稱 */
export function createHubMarker(name: string): HTMLElement {
  const el = document.createElement("div");
  el.className = "mk mk-hub";
  const ring = document.createElement("span");
  ring.className = "mk-ring";
  el.appendChild(ring);
  el.appendChild(badge("", Hospital, 16));
  const label = document.createElement("span");
  label.className = "mk-label";
  label.textContent = name;
  el.appendChild(label);
  return el;
}

/** 配送目標：醫療綠的徽章，會呼吸 */
export function createTargetMarker(name: string): HTMLElement {
  const el = document.createElement("div");
  el.className = "mk mk-target";
  const ring = document.createElement("span");
  ring.className = "mk-ring";
  el.appendChild(ring);
  el.appendChild(badge("", MapPin, 14));
  const label = document.createElement("span");
  label.className = "mk-label";
  label.textContent = name;
  el.appendChild(label);
  return el;
}

/** 選取的社區：中心一個點，外面一圈往外擴的環 */
export function createSelectMarker(): HTMLElement {
  const el = document.createElement("div");
  el.className = "mk mk-select";
  const ring = document.createElement("span");
  ring.className = "mk-ring";
  const dot = document.createElement("span");
  dot.className = "mk-dot";
  el.appendChild(ring);
  el.appendChild(dot);
  return el;
}

/** 使用者的位置（瀏覽器定位）：藍點，外面一圈往外擴的環 */
export function createUserMarker(): HTMLElement {
  const el = document.createElement("div");
  el.className = "mk mk-user";
  const ring = document.createElement("span");
  ring.className = "mk-user-ring";
  const dot = document.createElement("span");
  dot.className = "mk-user-dot";
  el.appendChild(ring);
  el.appendChild(dot);
  return el;
}

/** 沿著航線飛的無人機：內層的圖示會轉向航線的方向 */
export function createDroneMarker(): { el: HTMLElement; heading: HTMLElement } {
  const el = document.createElement("div");
  el.className = "mk mk-drone";
  const inner = document.createElement("span");
  inner.className = "mk-badge";
  inner.style.display = "grid";
  inner.style.transition = "transform 0.12s linear";
  mountIcon(inner, Plane, 15);
  el.appendChild(inner);
  return { el, heading: inner };
}
