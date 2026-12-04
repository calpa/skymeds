// 共用零件（第六版「晨光」，2026-12-04 站長：「畫面偏暗，其實這個是充滿光明的一個道路」）：不壓暗、沒有黑邊；
// 底色是晨光的奶油白與天空藍，字用深墨綠，重點用醫療綠、朝陽金與珊瑚紅。
// 時間常數一律以 30 fps 的「格」撰寫，fps 改成 60 也不必重算。
import type { ReactNode } from "react";
import { AbsoluteFill, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { COLORS } from "./script";
import { useCopy } from "./copy-context";

export const FONT = "PingFang TC, PingFang HK, Noto Sans TC, sans-serif";
/** AI 代理的顏色（跟網站同一個紫羅蘭） */
export const AGENT = "#6350E2";
export const AGENT_SOFT = "#ECE9FC";

/** 目前是第幾「格」（30 fps 為單位） */
export function useT(): number {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return (frame * 30) / fps;
}

/** 從 at 格開始進場的彈簧（0 到 1） */
export const enter = (t: number, at: number, damping = 15, stiffness = 160) => spring({ frame: t - at, fps: 30, config: { damping, stiffness } });
/** 從 a 格到 b 格的線性推移（夾在 from 與 to 之間） */
export const ramp = (t: number, from: number, to: number, a: number, b: number) => interpolate(t, [a, b], [from, to], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
export const rgba = (hex: string, alpha: number): string => {
  const v = hex.replace("#", "");
  return `rgba(${parseInt(v.slice(0, 2), 16)},${parseInt(v.slice(2, 4), 16)},${parseInt(v.slice(4, 6), 16)},${alpha})`;
};

/** 晨光的底：天空藍到奶油白的漸層，右上角一輪很淡的朝陽。warm：奶油白多一些（講愛的那一段） */
export function LightCanvas({ children, warm = false }: { children?: ReactNode; warm?: boolean }) {
  return (
    <AbsoluteFill style={{ background: warm ? "linear-gradient(160deg, #FFEBD0 0%, #FFF9F1 50%, #F1FAFF 100%)" : "linear-gradient(165deg, #CBE6FF 0%, #E9F5FF 46%, #FFF8EE 100%)" }}>
      <div style={{ position: "absolute", right: 100, top: -340, width: 1040, height: 1040, borderRadius: "50%", background: "radial-gradient(circle, rgba(255,204,126,0.72) 0%, rgba(255,204,126,0) 62%)" }} />
      {children}
    </AbsoluteFill>
  );
}

/** 照片或截圖最下面淡回奶油白：眉標、主標與字幕都落在這一片上，深色的字才讀得到 */
export function SoftFloor({ strength = 0.92 }: { strength?: number }) {
  return <AbsoluteFill style={{ background: `linear-gradient(180deg, rgba(255,248,238,0) 38%, rgba(255,248,238,${strength * 0.6}) 66%, rgba(255,248,238,${strength}) 92%)` }} />;
}

/**
 * 照片或截圖：保持原來的亮度，飽和度只拉高一點，下面淡回奶油白。跟著底圖走的覆層放在 children（同一個座標系一起縮放）。
 * veil：整張淡上一層奶油白（地圖上的字才清楚）
 */
export function PhotoCanvas({
  src,
  scale,
  children,
  position = "50% 50%",
  veil = 0,
  floor = true,
  dx = 0,
}: {
  src: string;
  scale: number;
  children?: ReactNode;
  position?: string;
  veil?: number;
  floor?: boolean;
  /** 往右挪多少像素：左邊要放卡片，地圖的重點才不會被蓋住 */
  dx?: number;
}) {
  const { width, height } = useVideoConfig();
  return (
    <AbsoluteFill style={{ overflow: "hidden", background: COLORS.cream }}>
      <div style={{ position: "absolute", inset: 0, transform: `translateX(${dx}px) scale(${scale})`, transformOrigin: "50% 50%" }}>
        <Img src={staticFile(src)} style={{ width, height, objectFit: "cover", objectPosition: position, filter: "saturate(1.08) brightness(1.02)" }} />
        {veil ? <AbsoluteFill style={{ background: `rgba(255,250,244,${veil})` }} /> : null}
        {children}
      </div>
      {floor ? <SoftFloor /> : null}
    </AbsoluteFill>
  );
}

/** 字幕：畫面最下面一行，奶油白的底、深色的字 */
export function Subtitle({ text }: { text: string }) {
  const t = useT();
  const e = ramp(t, 0, 1, 0, 8);
  if (!text) return null;
  return (
    <div style={{ position: "absolute", left: 0, right: 0, bottom: 28, display: "flex", justifyContent: "center", zIndex: 9, opacity: e, transform: `translateY(${(1 - e) * 10}px)` }}>
      <div style={{ padding: "12px 32px", borderRadius: 999, background: "rgba(255,255,255,0.94)", boxShadow: "0 8px 30px rgba(21,38,43,0.14)", color: COLORS.ink, fontSize: 36, fontWeight: 600, letterSpacing: 0.4, fontFamily: FONT, whiteSpace: "nowrap" }}>{text}</div>
    </div>
  );
}

/** 眉標與主標：左下角。mark 是章節的大字（信、望、愛），放在一個圓裡。halo：壓在插畫上時背後墊一片奶油白，字才讀得到 */
export function Title({
  eyebrow,
  mark,
  title,
  color = COLORS.teal,
  halo = false,
  top = false,
  at = 4,
  still = false,
  plate = false,
}: {
  eyebrow?: string;
  mark?: string;
  title: string;
  color?: string;
  halo?: boolean;
  /** 放左上角：畫面下面要留給別的東西 */
  top?: boolean;
  /** 第幾格進場 */
  at?: number;
  /** 不做進場的動作，第一格就在：畫面上已經有別的東西在動的時候用（一次只有一個變動點） */
  still?: boolean;
  /** 墊一塊奶油白的底板：壓在正式站的錄影上，字才不會跟畫面上的字疊在一起 */
  plate?: boolean;
}) {
  const t = useT();
  const e = still ? 1 : enter(t, at, 16, 140);
  const line = still ? 1 : ramp(t, 0, 1, at, at + 26);
  return (
    <div style={{ position: "absolute", left: halo || plate ? 56 : 96, top: top ? (halo ? 56 : 64) : undefined, bottom: top ? undefined : halo ? 100 : 132, zIndex: 6, opacity: e, transform: `translateY(${(1 - e) * 24}px)`, padding: halo ? "36px 120px 36px 40px" : plate ? "22px 44px 26px 36px" : 0, borderRadius: 60, background: halo ? "radial-gradient(ellipse at 30% 50%, rgba(255,250,244,0.95) 0%, rgba(255,250,244,0.82) 46%, rgba(255,250,244,0) 74%)" : plate ? "rgba(255,250,244,0.94)" : undefined, boxShadow: plate ? "0 14px 40px rgba(21,38,43,0.14)" : undefined }}>
      {eyebrow ? (
        <div style={{ display: "flex", alignItems: "center", gap: 18, marginBottom: 14 }}>
          {mark ? (
            <span style={{ display: "grid", placeItems: "center", width: 68, height: 68, borderRadius: "50%", background: color, color: "#fff", fontSize: 40, fontWeight: 900, fontFamily: FONT, boxShadow: `0 10px 26px ${rgba(color, 0.34)}` }}>{mark}</span>
          ) : null}
          <span style={{ width: line * 56, height: 4, background: color, display: "inline-block", borderRadius: 2 }} />
          <span style={{ color, fontSize: 28, fontWeight: 800, letterSpacing: 5, fontFamily: FONT }}>{eyebrow}</span>
        </div>
      ) : null}
      <div style={{ color: COLORS.ink, fontSize: title.length > 22 ? 60 : title.length > 14 ? 74 : 88, fontWeight: 900, letterSpacing: 1, lineHeight: 1.12, fontFamily: FONT, textShadow: "0 2px 22px rgba(255,255,255,0.95)" }}>{title}</div>
    </div>
  );
}

/** 一句接一句的大字：新的進場時舊的淡出 */
export function KineticText({ items, x, y, size = 112 }: { items: { at: number; text: string; color: string }[]; x: number; y: number; size?: number }) {
  const t = useT();
  let idx = -1;
  items.forEach((it, i) => {
    if (t >= it.at) idx = i;
  });
  if (idx < 0) return null;
  const cur = items[idx];
  const next = items[idx + 1];
  const out = next ? ramp(t, 1, 0, next.at - 6, next.at) : 1;
  const e = enter(t, cur.at, 13, 190);
  return (
    <div style={{ position: "absolute", left: x, top: y, opacity: e * out, transform: `translateX(${(1 - e) * -40}px) scale(${0.94 + e * 0.06 + (1 - out) * 0.05})`, transformOrigin: "left center", zIndex: 6 }}>
      <div style={{ fontSize: size, fontWeight: 900, color: cur.color, letterSpacing: 2, lineHeight: 1.05, fontFamily: FONT, textShadow: "0 2px 24px rgba(255,255,255,0.95)", whiteSpace: "nowrap" }}>{cur.text}</div>
    </div>
  );
}

/** 會數上去的大數字，一條色線、一句說明與出處。直排好幾個數字時用 captionFirst：說明放在數字上面，才不會被讀成下一個數字的說明 */
export function Stat({
  at,
  value,
  prefix = "",
  suffix = "",
  decimals = 0,
  label,
  source,
  color = COLORS.teal,
  x,
  y,
  size = 148,
  captionFirst = false,
  duration = 40,
}: {
  at: number;
  value: number;
  prefix?: string;
  suffix?: string;
  decimals?: number;
  label?: string;
  source?: string;
  color?: string;
  x: number;
  y: number;
  size?: number;
  captionFirst?: boolean;
  duration?: number;
}) {
  const t = useT();
  const c = useCopy();
  const e = enter(t, at);
  const eased = 1 - Math.pow(1 - ramp(t, 0, 1, at, at + duration), 3);
  const num = (value * eased).toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  const line = ramp(t, 0, 1, at, at + 30);
  const number = (
    <div style={{ fontSize: size, fontWeight: 900, color, letterSpacing: -2, lineHeight: 1, fontFamily: FONT, whiteSpace: "nowrap" }}>
      {prefix}
      {num}
      {suffix}
    </div>
  );
  const rule = <div style={{ marginTop: 12, height: 4, width: `${line * 100}%`, background: color, borderRadius: 2 }} />;
  const caption = label ? (
    <div style={{ marginTop: 12, color: COLORS.ink, fontSize: 32, fontWeight: 700, fontFamily: FONT, whiteSpace: "nowrap" }}>
      {label}
      {source ? <div style={{ marginTop: 4, color: COLORS.muted, fontSize: 24, fontFamily: FONT }}>{c.sourcePrefix}{source}</div> : null}
    </div>
  ) : null;
  return (
    <div style={{ position: "absolute", left: x, top: y, opacity: e, transform: `translateY(${(1 - e) * 30}px)`, zIndex: 5 }}>
      {captionFirst ? (
        <>
          {caption}
          {number}
          {rule}
        </>
      ) : (
        <>
          {number}
          {rule}
          {caption}
        </>
      )}
    </div>
  );
}

/** 白色的卡片：給放在地圖上的清單與數字 */
export function Card({ x, y, w, h, at = 0, children, pad = 32 }: { x: number; y: number; w: number; h?: number; at?: number; children: ReactNode; pad?: number }) {
  const t = useT();
  const e = enter(t, at, 16, 150);
  return (
    <div style={{ position: "absolute", left: x, top: y, width: w, height: h, padding: pad, boxSizing: "border-box", borderRadius: 28, background: "rgba(255,255,255,0.95)", boxShadow: "0 18px 50px rgba(21,38,43,0.14)", opacity: e, transform: `translateY(${(1 - e) * 24}px)`, zIndex: 5 }}>
      {children}
    </div>
  );
}

/** 小標籤：白色的小藥丸，左邊一點顏色 */
export function Chip({ at, x, y, children, color = COLORS.teal, size = 26 }: { at: number; x: number; y: number; children: ReactNode; color?: string; size?: number }) {
  const t = useT();
  const e = enter(t, at);
  return (
    <div style={{ position: "absolute", left: x, top: y, display: "flex", alignItems: "center", gap: 10, padding: "8px 18px", borderRadius: 999, background: "rgba(255,255,255,0.95)", boxShadow: "0 6px 20px rgba(21,38,43,0.12)", color: COLORS.ink, fontSize: size, fontWeight: 700, fontFamily: FONT, opacity: e, transform: `translateY(${(1 - e) * 14}px)`, whiteSpace: "nowrap", zIndex: 6 }}>
      <span style={{ width: 10, height: 10, borderRadius: "50%", background: color }} />
      {children}
    </div>
  );
}

/** 地圖上的脈動 */
export function Pulse({ x, y, size = 26, color = COLORS.coral }: { x: number; y: number; size?: number; color?: string }) {
  const t = useT();
  const beat = (Math.sin((t / 30) * Math.PI * 2) + 1) / 2;
  return (
    <div style={{ position: "absolute", left: x, top: y, width: size, height: size }}>
      <div style={{ position: "absolute", inset: -size * (0.6 + beat * 1.1), borderRadius: "50%", background: color, opacity: 0.26 * (1 - beat * 0.55) }} />
      <div style={{ position: "absolute", inset: 0, borderRadius: "50%", background: color, border: "2.5px solid #fff", boxShadow: `0 4px 16px ${rgba(color, 0.5)}` }} />
    </div>
  );
}

/** 地圖上的小標籤（給會縮放的地圖層用） */
export function MapTag({ x, y, children, color = COLORS.teal, at = 0 }: { x: number; y: number; children: ReactNode; color?: string; at?: number }) {
  const t = useT();
  const e = at ? enter(t, at) : 1;
  return (
    <div style={{ position: "absolute", left: x, top: y, transform: "translate(-50%,-50%)", padding: "8px 16px", borderRadius: 10, background: "rgba(255,255,255,0.96)", borderLeft: `4px solid ${color}`, color: COLORS.ink, fontSize: 24, fontWeight: 700, fontFamily: FONT, whiteSpace: "nowrap", opacity: e, boxShadow: "0 6px 18px rgba(21,38,43,0.14)" }}>
      {children}
    </div>
  );
}

/** 無人機：四個旋翼、機身，下面吊著一個有十字的藥箱 */
export function Drone({ x, y, size = 64, color = COLORS.tealDeep }: { x: number; y: number; size?: number; color?: string }) {
  return (
    <svg style={{ position: "absolute", left: x - size / 2, top: y - size / 2, width: size, height: size, filter: "drop-shadow(0 8px 12px rgba(21,38,43,0.28))" }} viewBox="0 0 64 64">
      <g fill="none" stroke={color} strokeWidth={3.4} strokeLinecap="round">
        <path d="M15 23 L27 31 M49 23 L37 31 M15 41 L27 35 M49 41 L37 35" />
        <path d="M7 23 H23 M41 23 H57 M7 41 H23 M41 41 H57" strokeWidth={4.6} />
      </g>
      <rect x={23} y={26} width={18} height={14} rx={6} fill={color} />
      <rect x={27} y={41} width={10} height={11} rx={2.5} fill="#fff" stroke={color} strokeWidth={2.6} />
      <path d="M32 43 V50 M28.5 46.5 H35.5" stroke={color} strokeWidth={2.2} strokeLinecap="round" />
    </svg>
  );
}

/** 三次貝茲曲線上的點 */
export function cubicPoint(p0: { x: number; y: number }, p1: { x: number; y: number }, p2: { x: number; y: number }, p3: { x: number; y: number }, t: number): { x: number; y: number } {
  const u = 1 - t;
  return {
    x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
    y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y,
  };
}

export const num = (value: number, decimals = 0): string => value.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });

/** 緩入緩出：鏡頭起步與停下都慢，中途快 */
export const easeInOut = (u: number): number => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);

export type CamKey = { at: number; x: number; y: number; z: number };

/**
 * 鏡頭（2026-12-04 站長：「一張圖片很大，將局部聚焦，在不同的地方移動，有大而小的感覺」）：
 * 在一張比畫面大的圖上移動。x、y 是圖上的焦點（原始像素），z 是倍率（1 是整張圖剛好填滿畫面）。
 * keys 是「第幾格到哪裡」：兩個關鍵格之間緩入緩出，前後相同的兩個關鍵格就是停著不動；永遠不會露出圖的外面。
 * children 放在畫面的座標（不跟著圖縮放），給鏡頭停了之後才出現的字用。
 * 圖要比畫面大（這裡用 3840×2160 的插畫與截圖），推近才不會糊。
 */
export function Camera({ src, width, height, keys, children }: { src: string; width: number; height: number; keys: CamKey[]; children?: ReactNode }) {
  const t = useT();
  const { width: vw, height: vh } = useVideoConfig();
  let i = 0;
  keys.forEach((key, k) => {
    if (t >= key.at) i = k;
  });
  const a = keys[i];
  const b = keys[Math.min(i + 1, keys.length - 1)];
  const u = b.at > a.at ? easeInOut(ramp(t, 0, 1, a.at, b.at)) : 1;
  const fit = vw / width;
  const z = a.z + (b.z - a.z) * u;
  const x = a.x + (b.x - a.x) * u;
  const y = a.y + (b.y - a.y) * u;
  const clamp = (v: number, low: number, high: number): number => Math.min(high, Math.max(low, v));
  const w = width * fit * z;
  const h = height * fit * z;
  return (
    <AbsoluteFill style={{ overflow: "hidden", background: COLORS.cream }}>
      <Img src={staticFile(src)} style={{ position: "absolute", left: clamp(vw / 2 - x * fit * z, vw - w, 0), top: clamp(vh / 2 - y * fit * z, vh - h, 0), width: w, height: h }} />
      {children}
    </AbsoluteFill>
  );
}
