// 每個場景的視覺（第七版，2026-12-04 站長看過「晨光」之後的指示）：
// (1) 一次只有一個變動點（「一個畫面同時非常多的變動，比較分散注意力」「期待左邊出來有東西，右邊已經跑出來」）：
//     每一幕照說話的順序，一次只讓一個東西動，動完才換下一個；鏡頭在動的時候畫面上不出現新的字，字也不跟著鏡頭跑。
// (2) 電影的運鏡（「一張圖片很大，將局部聚焦，在不同的地方畫來畫去，有大而小的感覺」）：四張 3840×2160 的插畫上用 Camera
//     推近婆婆與她手裡的藥袋、順著她的視線搖到對岸（眼線對位）、從藥袋拉遠看見整個家、朝三座島慢慢推近。
// (3) 怎麼做到與望兩段用正式站的實際操作（錄影與每一步的截圖，public/rec/）：打字、按 Enter、代理一步一步查，答案與航線最後才出現。
// (4) 卡片裡的數字留足內距：卡片跟著內容的大小走，不再把數字塞進固定的框。
// 文字一律從 content.ts 來（地雷 24）。
import { AbsoluteFill, Img, OffthreadVideo, Sequence, interpolate, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import type { CSSProperties, ReactNode } from "react";
import { AGENT, Camera, Card, Chip, FONT, LightCanvas, SoftFloor, Stat, Subtitle, Title, enter, num, ramp, rgba, useT, type CamKey } from "./cine";
import { useCopy } from "./copy-context";
import { COLORS, HUBS, type Scene } from "./script";

/** 插畫與正式站截圖的大小（3840×2160）：比畫面大一倍，鏡頭推近才不會糊 */
const UHD = { width: 3840, height: 2160 };

/** 這一段的第幾「格」換成第幾格（composition 是 60 fps，時間常數以 30 fps 的格撰寫） */
const frames = (ticks: number, fps: number): number => Math.round((ticks * fps) / 30);

/** 正式站的實際操作（public/rec/run.mp4：1920×1080、30 fps 的錄影）。from 是錄影裡開始的秒數，rate 是播放速度 */
function Rec({ from, rate = 1 }: { from: number; rate?: number }) {
  const { fps } = useVideoConfig();
  return <OffthreadVideo src={staticFile("rec/run.mp4")} style={{ width: "100%", height: "100%" }} startFrom={Math.round(from * fps)} playbackRate={rate} />;
}

/** 透明度從 a 格到 b 格：兩張截圖交錯用 */
function Fade({ a, b, children }: { a: number; b: number; children: ReactNode }) {
  const t = useT();
  return <AbsoluteFill style={{ opacity: ramp(t, 0, 1, a, b) }}>{children}</AbsoluteFill>;
}

/** 一句接一句：大的短句配上小的說明，新的進場時舊的淡出（放在畫面下面） */
function KineticStack({ items }: { items: { at: number; big: string; small: string }[] }) {
  const t = useT();
  let idx = -1;
  items.forEach((item, i) => {
    if (t >= item.at) idx = i;
  });
  if (idx < 0) return null;
  const cur = items[idx];
  const next = items[idx + 1];
  const out = next ? ramp(t, 1, 0, next.at - 6, next.at) : 1;
  const e = enter(t, cur.at, 14, 170);
  return (
    <div style={{ position: "absolute", left: 96, bottom: 132, zIndex: 6, opacity: e * out, transform: `translateX(${(1 - e) * -40}px)` }}>
      <div style={{ fontSize: 116, fontWeight: 900, color: COLORS.ink, letterSpacing: 2, lineHeight: 1.05, fontFamily: FONT, textShadow: "0 2px 24px rgba(255,255,255,0.95)", whiteSpace: "nowrap" }}>{cur.big}</div>
      <div style={{ marginTop: 6, fontSize: 48, fontWeight: 800, color: COLORS.ink2, fontFamily: FONT, textShadow: "0 2px 24px rgba(255,255,255,0.95)", whiteSpace: "nowrap" }}>{cur.small}</div>
    </div>
  );
}

/** 問題：鏡頭在碼頭那張插畫上。先停在看對岸的婆婆，推近她手裡空空的藥袋，再順著她的視線搖到對岸（取藥要去的地方） */
function ProblemScene() {
  return (
    <Camera
      src="art/waiting.webp"
      {...UHD}
      keys={[
        { at: 0, x: 2100, y: 900, z: 1.55 },
        { at: 44, x: 2100, y: 900, z: 1.55 },
        { at: 100, x: 2000, y: 880, z: 1.85 },
        { at: 128, x: 2000, y: 880, z: 1.85 },
        { at: 190, x: 1000, y: 820, z: 1.5 },
      ]}
    >
      <SoftFloor />
    </Camera>
  );
}

function ProblemOverlay({ title }: { title: ReactNode }) {
  const c = useCopy();
  return (
    <>
      {title}
      {/* 「示範情境」的標示一直在右上角，不做動作 */}
      <div style={{ position: "absolute", right: 56, top: 64, display: "flex", alignItems: "center", gap: 10, padding: "8px 18px", borderRadius: 999, background: "rgba(255,255,255,0.9)", boxShadow: "0 6px 20px rgba(21,38,43,0.1)", color: COLORS.muted, fontSize: 24, fontWeight: 700, fontFamily: FONT, zIndex: 6 }}>
        <span style={{ width: 10, height: 10, borderRadius: "50%", background: COLORS.muted }} />
        {c.problem.note}
      </div>
      <KineticStack items={c.problem.kinetic.map((line, i) => ({ ...line, at: [26, 104, 194][i] }))} />
    </>
  );
}

/** 為什麼要緊：一個有出處的大數字，下面一條畫出來的心電圖，右邊三個小標籤依序出現；最後才是這一段的標題（讀起來像結論） */
function RiskScene({ title }: { title: ReactNode }) {
  const t = useT();
  const c = useCopy();
  const risk = c.risks[0];
  const draw = ramp(t, 0, 1, 48, 104);
  return (
    <LightCanvas>
      <Stat at={6} value={risk.value} prefix={risk.prefix} decimals={risk.decimals} label={risk.label} source={risk.source} color={COLORS.coral} x={96} y={150} size={300} />
      <svg style={{ position: "absolute", left: 96, top: 620, width: 900, height: 200 }} viewBox="0 0 900 200">
        <path d="M0 100 H190 L230 30 L270 170 L310 100 H470 L510 10 L550 190 L590 100 H900" fill="none" stroke={COLORS.coral} strokeWidth={9} strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray="1" strokeDashoffset={1 - draw} />
      </svg>
      {c.risk.steps.map((step, i) => (
        <Chip key={step} at={110 + i * 16} x={1010} y={200 + i * 92} color={COLORS.coral} size={36}>
          {step}
        </Chip>
      ))}
      {title}
    </LightCanvas>
  );
}

/** 信：鏡頭從婆婆期待的臉，順著她的視線搖到吊著藥箱的無人機；鏡頭停了，「15 分鐘」才在無人機旁邊跳出來 */
function TurnScene() {
  const t = useT();
  const c = useCopy();
  const line = c.lines["s03-turn"];
  const mark = enter(t, 0, 16, 150);
  const e = enter(t, 58, 13, 120);
  return (
    <Camera
      src="art/lookup.webp"
      {...UHD}
      keys={[
        { at: 0, x: 2780, y: 980, z: 2.2 },
        { at: 16, x: 2780, y: 980, z: 2.2 },
        { at: 52, x: 1050, y: 560, z: 2.0 },
      ]}
    >
      <div style={{ position: "absolute", left: 96, top: 84, display: "flex", alignItems: "center", gap: 22, opacity: mark, transform: `translateY(${(1 - mark) * 16}px)` }}>
        <span style={{ display: "grid", placeItems: "center", width: 96, height: 96, borderRadius: "50%", background: COLORS.teal, color: "#fff", fontSize: 56, fontWeight: 900, fontFamily: FONT, boxShadow: `0 12px 30px ${rgba(COLORS.teal, 0.36)}` }}>{line.mark}</span>
        <span style={{ color: COLORS.tealDeep, fontSize: 38, fontWeight: 800, letterSpacing: 6, fontFamily: FONT, textShadow: "0 2px 22px rgba(255,255,255,0.95)" }}>{line.eyebrow}</span>
      </div>
      <div style={{ position: "absolute", left: 1200, top: 330, opacity: e, transform: `scale(${0.7 + e * 0.3})`, transformOrigin: "left center", textShadow: "0 2px 30px rgba(255,255,255,0.95)" }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 30 }}>
          <span style={{ color: COLORS.teal, fontSize: 300, fontWeight: 900, letterSpacing: -8, lineHeight: 0.9, fontFamily: FONT }}>{c.turn.big}</span>
          <span style={{ color: COLORS.tealDeep, fontSize: 120, fontWeight: 900, fontFamily: FONT }}>{c.turn.unit}</span>
        </div>
        <div style={{ marginTop: 14, color: COLORS.ink, fontSize: 52, fontWeight: 800, fontFamily: FONT, whiteSpace: "nowrap" }}>{c.turn.sub}</div>
      </div>
    </Camera>
  );
}

/** 代理思考時的三張截圖（正式站同一輪，每多幾列就截一張）與換圖的格；鏡頭推到左邊那一欄，字才讀得到 */
const AGENT_SHOTS: [string, number][] = [
  ["rec/think-b.jpg", 56],
  ["rec/think-c.jpg", 104],
  ["rec/think-d.jpg", 148],
];
const AGENT_ZOOM: CamKey[] = [{ at: 0, x: 1400, y: 800, z: 1.6 }];
/** 右邊說明卡換字的格（跟著旁白：查人口、比醫院規劃航線、空間引擎重算） */
const AGENT_CAPTIONS = [66, 104, 148];

/**
 * 怎麼做到：正式站的實際操作。打字（錄影加快）→ 按 Enter、換到規劃的畫面（錄影）→ 代理一步一步查（截圖，右邊的說明跟著換字）。
 * 答案在這一段還沒有出現：它要在下一段講完資料、再回到錄影的時候才跳出來。
 */
function AgentScene({ title }: { title: ReactNode }) {
  const t = useT();
  const { fps } = useVideoConfig();
  const c = useCopy();
  return (
    <AbsoluteFill style={{ background: COLORS.cream }}>
      <Sequence from={0} durationInFrames={frames(20, fps)}>
        <Rec from={2.16} rate={3.1} />
      </Sequence>
      <Sequence from={frames(20, fps)} durationInFrames={frames(36, fps)}>
        <Rec from={5.45} />
      </Sequence>
      {AGENT_SHOTS.map(([src, at]) => (
        <Sequence key={src} from={frames(at, fps)}>
          <Fade a={0} b={7}>
            <Camera src={src} {...UHD} keys={AGENT_ZOOM} />
          </Fade>
        </Sequence>
      ))}
      <div style={{ position: "absolute", left: 1210, top: 330, width: 650, padding: "36px 40px", boxSizing: "border-box", borderRadius: 32, background: "rgba(255,255,255,0.96)", boxShadow: "0 18px 50px rgba(21,38,43,0.14)", opacity: enter(t, 60), zIndex: 6 }}>
        <div style={{ color: AGENT, fontSize: 26, fontWeight: 800, letterSpacing: 3, fontFamily: FONT }}>{c.agent.captionEyebrow}</div>
        <div style={{ position: "relative", height: 140, marginTop: 8 }}>
          {c.agent.captions.map((text, i) => {
            // 下一句進場時這一句同時淡出：文字疊在一起不會互相遮住，要自己收
            const next = AGENT_CAPTIONS[i + 1];
            const e = enter(t, AGENT_CAPTIONS[i], 18, 170) * (1 - (next === undefined ? 0 : enter(t, next, 14, 200)));
            return (
              <div key={text} style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", opacity: e, transform: `translateX(${(1 - e) * 24}px)`, color: COLORS.ink, fontSize: 50, fontWeight: 900, lineHeight: 1.25, fontFamily: FONT }}>
                {text}
              </div>
            );
          })}
        </div>
      </div>
      {/* 標題在打字與換頁的時候就在（不做動作），截圖推近之前先淡出，才不會壓到左邊那一欄 */}
      <AbsoluteFill style={{ opacity: ramp(t, 1, 0, 44, 52) }}>{title}</AbsoluteFill>
    </AbsoluteFill>
  );
}

/** 空間數據共享平台：右邊是這一輪的地圖；左邊先列出資料，再換到候選據點一列一列出現，最後選中瑪麗醫院 */
function PlansScene({ title }: { title: ReactNode }) {
  const t = useT();
  const c = useCopy();
  const max = 22;
  const feasible = HUBS.filter((hub) => hub.ok).length;
  const chosenAt = 166;
  return (
    <LightCanvas>
      <div style={{ position: "absolute", left: 1040, top: 96, width: 784, height: 704, borderRadius: 28, overflow: "hidden", boxShadow: "0 18px 50px rgba(21,38,43,0.14)", background: "#DCE9F0" }}>
        {/* 這一輪的地圖（探索畫面的截圖）：從坪洲到港島的醫院，候選據點都在這一片；上面還沒有航線 */}
        <Img src={staticFile("shot-03-corridor.png")} style={{ position: "absolute", left: -661, top: -206, width: 1882 }} />
      </div>
      <Card x={96} y={96} w={900} at={30}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
          {c.csdiLayers.map((layer, i) => {
            const e = enter(t, 30 + i * 5);
            return (
              <span key={layer} style={{ display: "inline-flex", alignItems: "center", gap: 10, padding: "9px 16px", borderRadius: 999, background: "rgba(232,162,58,0.16)", color: COLORS.amber, fontSize: 22, fontWeight: 700, fontFamily: FONT, opacity: e, transform: `translateY(${(1 - e) * 10}px)` }}>
                {layer}
              </span>
            );
          })}
        </div>
      </Card>
      <Card x={96} y={372} w={900} at={100}>
        <div style={{ position: "relative", height: 6 * 56 }}>
          {HUBS.map((hub, i) => {
            const at = 100 + i * 12;
            const e = enter(t, at);
            const grow = ramp(t, 0, 1, at, at + 20);
            const chosen = "chosen" in hub && hub.chosen;
            const on = chosen ? enter(t, chosenAt, 16, 170) : 0;
            return (
              <div key={c.hubNames[i]} style={{ position: "absolute", top: i * 56, left: -16, width: 852, padding: "0 16px", height: 48, boxSizing: "border-box", display: "flex", alignItems: "center", gap: 16, borderRadius: 999, background: rgba(COLORS.teal, 0.14 * on), opacity: e, transform: `translateX(${(1 - e) * -20}px)` }}>
                <span style={{ width: 214, display: "inline-flex", alignItems: "center", color: chosen ? COLORS.tealDeep : hub.ok ? COLORS.ink : COLORS.muted, fontSize: 28, fontWeight: chosen ? 900 : 700, fontFamily: FONT, whiteSpace: "nowrap" }}>
                  {c.hubNames[i]}
                  {chosen ? <span style={{ marginLeft: 10, padding: "2px 10px", borderRadius: 999, background: COLORS.gold, color: "#fff", fontSize: 18, fontWeight: 900, opacity: on }}>{c.plans.chosen}</span> : null}
                </span>
                <div style={{ position: "relative", width: 214, height: 10, borderRadius: 999, background: COLORS.line }}>
                  {hub.ok && hub.minutes !== null ? <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${(hub.minutes / max) * 100 * grow}%`, borderRadius: 999, background: chosen ? COLORS.teal : "rgba(11,138,130,0.35)" }} /> : null}
                </div>
                <span style={{ flex: 1, color: hub.ok ? COLORS.ink2 : COLORS.coral, fontSize: 24, fontWeight: 600, fontFamily: FONT, whiteSpace: "nowrap" }}>{hub.ok && hub.minutes !== null ? c.plans.minutesKm(hub.minutes.toFixed(1), hub.km.toFixed(1)) : c.plans.noRoute}</span>
                <span style={{ display: "grid", placeItems: "center", width: 30, height: 30, borderRadius: "50%", background: hub.ok ? COLORS.teal : COLORS.coral, color: "#fff", fontSize: 20, fontWeight: 900 }}>{hub.ok ? "✓" : "✕"}</span>
              </div>
            );
          })}
        </div>
      </Card>
      <Chip at={chosenAt + 6} x={1200} y={400} color={COLORS.gold} size={40}>
        {c.plans.picked}
      </Chip>
      {title}
    </LightCanvas>
  );
}

/** 望：回到錄影。答案卡跳出來，航線才畫出去（加快）；最後鏡頭推到「輸出驗證 11 項全部通過」那一行 */
function RouteScene({ title }: { title: ReactNode }) {
  const { fps } = useVideoConfig();
  return (
    <AbsoluteFill style={{ background: COLORS.cream }}>
      <Sequence from={0} durationInFrames={frames(21, fps)}>
        <Rec from={23.25} />
      </Sequence>
      <Sequence from={frames(21, fps)} durationInFrames={frames(130, fps)}>
        <Rec from={24.9} rate={1.6} />
      </Sequence>
      <Sequence from={frames(148, fps)}>
        <Fade a={0} b={6}>
          <Camera
            src="rec/final.jpg"
            {...UHD}
            keys={[
              { at: 0, x: 1920, y: 1080, z: 1 },
              { at: 3, x: 1920, y: 1080, z: 1 },
              { at: 27, x: 1194, y: 1420, z: 2.4 },
            ]}
          />
        </Fade>
      </Sequence>
      {title}
    </AbsoluteFill>
  );
}

/** 愛：右邊鏡頭朝三座島慢慢推近；左邊的算式一行一行出現：三座島的長者、乘上每個月一次、乘上每次省下的分鐘、換算成小時 */
function ScaleScene({ title }: { title: ReactNode }) {
  const t = useT();
  const c = useCopy();
  const s = c.scale;
  const row = (at: number): CSSProperties => {
    const e = enter(t, at, 16, 170);
    return { opacity: e, transform: `translateX(${(1 - e) * -20}px)` };
  };
  const total = 1 - Math.pow(1 - ramp(t, 0, 1, 96, 120), 3);
  const hours = Math.round((s.hours * (1 - Math.pow(1 - ramp(t, 0, 1, 176, 226), 3))) / 1000) * 1000;
  const label: CSSProperties = { color: COLORS.muted, fontSize: 26, fontWeight: 700, fontFamily: FONT };
  return (
    <>
      <Camera
        src="art/islands.webp"
        {...UHD}
        keys={[
          { at: 0, x: 2350, y: 900, z: 1.25 },
          { at: 255, x: 2450, y: 940, z: 1.42 },
        ]}
      />
      <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: 900, background: "linear-gradient(90deg, #FFF8EE 0%, #FFF8EE 78%, rgba(255,248,238,0) 100%)" }} />
      <div style={{ position: "absolute", left: 96, top: 76, width: 600 }}>
        {s.islands.map((island, i) => (
          <div key={island.name} style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", padding: "0", borderBottom: `1px solid ${COLORS.line}`, ...row(34 + i * 18) }}>
            <span style={{ color: COLORS.ink, fontSize: 44, fontWeight: 800, fontFamily: FONT }}>{island.name}</span>
            <span style={{ display: "inline-flex", alignItems: "baseline", gap: 8, color: COLORS.teal }}>
              <span style={{ fontSize: 56, fontWeight: 900, lineHeight: 1.15, fontFamily: FONT }}>{island.elderly.toLocaleString("en-US")}</span>
              <span style={label}>{s.elderlySuffix.trim()}</span>
            </span>
          </div>
        ))}
        <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", marginTop: 12, opacity: enter(t, 96) }}>
          <span style={{ color: COLORS.ink2, fontSize: 34, fontWeight: 800, fontFamily: FONT }}>{s.eqIslands}</span>
          <span style={{ display: "inline-flex", alignItems: "baseline", gap: 8, color: COLORS.amber }}>
            <span style={{ fontSize: 64, fontWeight: 900, letterSpacing: -1, fontFamily: FONT }}>{num(s.total * total)}</span>
            <span style={{ ...label, color: COLORS.amber }}>{s.totalSuffix.trim()}</span>
          </span>
        </div>
        <div style={{ marginTop: 14, display: "grid", gap: 8, color: COLORS.ink, fontSize: 36, fontWeight: 800, fontFamily: FONT }}>
          <div style={row(134)}>× 12　<span style={label}>{s.eqMonth}</span></div>
          <div style={row(150)}>× {s.eqTripValue}　<span style={label}>{s.eqTrip}</span></div>
          <div style={row(166)}>÷ 60　<span style={label}>{s.eqHours}</span></div>
        </div>
      </div>
      <div style={{ position: "absolute", left: 96, top: 558, width: 600, padding: "22px 36px 26px", boxSizing: "border-box", borderRadius: 28, background: COLORS.teal, boxShadow: `0 20px 54px ${rgba(COLORS.teal, 0.36)}`, opacity: enter(t, 176), transform: `translateY(${(1 - enter(t, 176)) * 24}px)`, zIndex: 5 }}>
        <div style={{ color: "rgba(255,255,255,0.88)", fontSize: 28, fontWeight: 700, fontFamily: FONT, marginBottom: 4 }}>{s.year}</div>
        <div style={{ display: "flex", alignItems: "baseline", gap: 8, color: "#fff", whiteSpace: "nowrap" }}>
          <span style={{ fontSize: 34, fontWeight: 800, fontFamily: FONT }}>{s.hoursPrefix}</span>
          <span style={{ fontSize: 64, fontWeight: 900, letterSpacing: -1, fontFamily: FONT }}>{num(hours)}</span>
          <span style={{ fontSize: 34, fontWeight: 800, fontFamily: FONT }}>{s.hoursSuffix}</span>
        </div>
      </div>
      {/* 示範情境的說明放在右下角（標題在左邊、字幕在中間，右邊這一塊是空的）：放在標題旁邊會擠在同一列，放在上面會壓到無人機 */}
      <div style={{ position: "absolute", right: 96, bottom: 160, width: 680, padding: "12px 24px", borderRadius: 24, background: "rgba(255,255,255,0.92)", boxShadow: "0 6px 20px rgba(21,38,43,0.1)", color: COLORS.muted, fontSize: 24, fontWeight: 700, fontFamily: FONT, lineHeight: 1.45, opacity: enter(t, 236), zIndex: 6 }}>{s.note}</div>
      {title}
    </>
  );
}

/** 收尾：鏡頭從婆婆手裡的藥袋拉遠，看見她的笑、鄰居與吊著藥箱的無人機；鏡頭停了，標語才出來 */
function EndCard() {
  const t = useT();
  const c = useCopy();
  const tag = enter(t, 100, 16, 130);
  return (
    <Camera
      src="art/handover.webp"
      {...UHD}
      keys={[
        { at: 0, x: 2050, y: 980, z: 2.6 },
        { at: 12, x: 2050, y: 980, z: 2.6 },
        { at: 90, x: 1900, y: 900, z: 1.25 },
        { at: 216, x: 1900, y: 910, z: 1.2 },
      ]}
    >
      <SoftFloor strength={0.92} />
      {/* 標語放在畫面下面中間（奶油白的地板上）：右上角是吊著藥箱的無人機，字放過去會壓到藥箱 */}
      <div style={{ position: "absolute", left: 0, right: 0, top: 776, textAlign: "center", opacity: tag, transform: `translateY(${(1 - tag) * 20}px)`, zIndex: 6 }}>
        <div style={{ color: COLORS.tealDeep, fontSize: 30, letterSpacing: 12, fontWeight: 800, fontFamily: FONT, textShadow: "0 2px 22px rgba(255,255,255,0.95)" }}>SKYMEDS</div>
        <div style={{ marginTop: 4, color: COLORS.ink, fontSize: c.end.taglineSize, fontWeight: 900, letterSpacing: 10, lineHeight: 1.1, fontFamily: FONT, textShadow: "0 2px 30px rgba(255,255,255,0.95)" }}>{c.end.tagline}</div>
      </div>
      <div style={{ position: "absolute", left: 0, right: 0, top: 938, display: "flex", gap: 14, justifyContent: "center", zIndex: 6 }}>
        {c.end.pillars.map((pillar, i) => {
          const pe = enter(t, 150 + i * 8);
          return (
            <span key={pillar} style={{ opacity: pe, transform: `translateY(${(1 - pe) * 18}px)`, padding: "8px 22px", borderRadius: 999, background: "rgba(255,255,255,0.94)", boxShadow: "0 6px 20px rgba(21,38,43,0.1)", border: `1.5px solid ${rgba(COLORS.teal, 0.5)}`, color: COLORS.tealDeep, fontSize: 26, fontWeight: 700, fontFamily: FONT, whiteSpace: "nowrap" }}>
              {pillar}
            </span>
          );
        })}
      </div>
      <div style={{ position: "absolute", left: 0, right: 0, bottom: 24, display: "flex", justifyContent: "center", zIndex: 5, opacity: enter(t, 196) }}>
        <span style={{ padding: "8px 22px", borderRadius: 999, background: "rgba(255,255,255,0.94)", boxShadow: "0 6px 20px rgba(21,38,43,0.14)", color: COLORS.ink2, fontSize: 24, fontWeight: 600, fontFamily: FONT }}>{c.end.credit}</span>
      </div>
    </Camera>
  );
}

export function SceneView({ scene }: { scene: Scene }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const dur = (scene.to - scene.from) * fps;
  // 第一個鏡頭不淡入：第 0 格就要有畫面
  const fadeIn = scene.id === "s01-problem" ? 1 : interpolate(frame, [0, 3], [0, 1], { extrapolateRight: "clamp" });
  const fadeOut = interpolate(frame, [dur - 3, dur], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const tone = scene.mark ? COLORS.teal : scene.visual === "problem" || scene.visual === "risk" ? COLORS.coral : COLORS.teal;
  const common = { eyebrow: scene.eyebrow, mark: scene.mark, title: scene.title, color: tone };
  // 標題進場的格：畫面上已有別的東西在動的時候不做動作（still），或是等別的動完了才輪到它（at）
  const titles: Record<Scene["visual"], ReactNode> = {
    problem: <Title {...common} halo top />,
    risk: <Title {...common} at={166} />,
    turn: null,
    agent: <Title {...common} still plate />,
    plans: <Title {...common} />,
    route: <Title {...common} still plate />,
    scale: <Title {...common} />,
    logo: null,
  };
  const title = titles[scene.visual];

  const content =
    scene.visual === "problem" ? (
      <>
        <ProblemScene />
        <ProblemOverlay title={title} />
      </>
    ) : scene.visual === "risk" ? (
      <RiskScene title={title} />
    ) : scene.visual === "turn" ? (
      <TurnScene />
    ) : scene.visual === "agent" ? (
      <AgentScene title={title} />
    ) : scene.visual === "plans" ? (
      <PlansScene title={title} />
    ) : scene.visual === "route" ? (
      <RouteScene title={title} />
    ) : scene.visual === "scale" ? (
      <ScaleScene title={title} />
    ) : (
      <EndCard />
    );

  return (
    <AbsoluteFill style={{ opacity: fadeIn * fadeOut, background: COLORS.cream }}>
      {content}
      <Subtitle text={scene.visual === "logo" ? "" : scene.subtitle} />
    </AbsoluteFill>
  );
}
