#!/usr/bin/env node
// 旁白合成：ElevenLabs（正式版）或 edge-tts（沒有金鑰時的草稿，只留來對時間軸；站長 2026-12-04 說草稿的聲音不行）。
// 文字來自 src/content.ts（zh 普通話、en 英文），同一份也產字幕與畫面上的字；送給合成器的字經 SPOKEN 改寫（坪洲、中風、重算）。
//
// 用法（在 video/ 底下）：
//   npx tsx scripts/tts.mjs --lang zh --provider elevenlabs --voice <voice_id> [--model eleven_v4] [--whole] [--tempo 1.04] [--f0 200:300]
//   npx tsx scripts/tts.mjs --lang en --provider edge                       草稿
//   --whole          整篇一次合成，用每個字的時間戳切回八段。同一次生成不會中途換人；一段一段合成的話，
//                    ElevenLabs 用英文聲音唸中文時偶爾會有一句變成另一個人（2026-12-04 實證：八句裡兩句）
//   --f0 最小:最大    每一段的基頻中位數要落在這個範圍（Hz；女聲約 200 到 300、男聲約 90 到 160），不在就重做
//   --tempo 倍率     加快（不變調）。ElevenLabs 沒有語速參數，內建聲音唸得比 edge 的草稿慢
//   --only s01,s06   只重做那幾段（時間軸要全部跑過一次才會重排）；--force 重新合成；--dry 只列出會合成什麼
// 金鑰：~/.secrets/elevenlabs-onboard.env 的 ELEVENLABS_API_KEY（或環境變數），不會印出來。
// 產物：public/voice/<lang>/<場景>.wav（48 kHz 單聲道、去掉頭尾的靜音）、src/timing.<lang>.json（每段的秒數）。
// 沒改的段落照 meta.json 的雜湊跳過；合成器回來的原始 mp3 快取在 output/tts-cache/（不進 repo），換語速不重新合成。
// 總長超過 59.5 秒（大會上限 60 秒）會擋下來，要刪字、加快語速（--tempo）或縮短 GAP。
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { COPY, SCENE_IDS, speak } from "../src/content.ts";
import { buildScenes, totalOf } from "../src/script.ts";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");

const args = process.argv.slice(2);
const opt = { lang: "zh", provider: "edge", voice: "", model: "eleven_v4", stability: 0.5, similarity: 0.75, rate: "+0%", tempo: 1, f0: null, whole: false, only: null, force: false, dry: false };
for (let i = 0; i < args.length; i++) {
  const eq = args[i].indexOf("=");
  const k = eq > 0 ? args[i].slice(0, eq) : args[i];
  const next = () => (eq > 0 ? args[i].slice(eq + 1) : args[++i]);
  if (k === "--lang") opt.lang = next();
  else if (k === "--provider") opt.provider = next();
  else if (k === "--voice") opt.voice = next();
  else if (k === "--model") opt.model = next();
  else if (k === "--stability") opt.stability = Number(next());
  else if (k === "--similarity") opt.similarity = Number(next());
  else if (k === "--rate") opt.rate = next();
  else if (k === "--tempo") opt.tempo = Number(next());
  else if (k === "--whole") opt.whole = true;
  else if (k === "--f0") {
    const range = /^(\d+):(\d+)$/.exec(next());
    if (!range) throw new Error("--f0 要寫成 最小:最大，例如 200:300");
    opt.f0 = [Number(range[1]), Number(range[2])];
  } else if (k === "--only") opt.only = next().split(",");
  else if (k === "--force") opt.force = true;
  else if (k === "--dry") opt.dry = true;
  else throw new Error(`不認得的旗標 ${k}`);
}
if (!(opt.lang in COPY)) throw new Error("--lang 只能是 zh 或 en");
if (opt.provider !== "edge" && opt.provider !== "elevenlabs") throw new Error("--provider 只能是 elevenlabs 或 edge");

// 沒指定聲音時的預設：edge 用台灣腔的普通話與美式英文；ElevenLabs 的聲音用 scripts/voices.mjs 查
// 定案（2026-12-04 站長聽過兩輪樣本）：普通話 Sarah、英文 Matilda
const EDGE_VOICES = { zh: "zh-TW-HsiaoChenNeural", en: "en-US-AvaNeural" };
const ELEVEN_VOICES = { zh: "EXAVITQu4vr4xnSDxMaL", en: "XrExE9yKIg1WjnnlVkGX" };
if (!opt.voice) opt.voice = opt.provider === "edge" ? EDGE_VOICES[opt.lang] : ELEVEN_VOICES[opt.lang];

function apiKey() {
  if (process.env.ELEVENLABS_API_KEY) return process.env.ELEVENLABS_API_KEY;
  const file = join(homedir(), ".secrets", "elevenlabs-onboard.env");
  if (existsSync(file)) {
    const m = readFileSync(file, "utf8").match(/^ELEVENLABS_API_KEY=(.+)$/m);
    if (m && m[1].trim().length > 10) return m[1].trim();
  }
  throw new Error("沒有 ElevenLabs 的金鑰：~/.secrets/elevenlabs-onboard.env 裡的 ELEVENLABS_API_KEY 是空的");
}

/** 重做時把聲音拉得更緊（相似度 1、穩定度加 0.3），減少換成另一個人的機會 */
const voiceSettings = (firmer) => ({ stability: firmer ? Math.min(1, opt.stability + 0.3) : opt.stability, similarity_boost: firmer ? 1 : opt.similarity, use_speaker_boost: true });

async function eleven(path, text, firmer) {
  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${opt.voice}${path}`, {
    method: "POST",
    headers: { "xi-api-key": apiKey(), "Content-Type": "application/json" },
    body: JSON.stringify({ text, model_id: opt.model, language_code: opt.lang, voice_settings: voiceSettings(firmer), output_format: "mp3_44100_128" }),
  });
  if (!res.ok) throw new Error(`ElevenLabs ${res.status}：${(await res.text()).slice(0, 300)}`);
  return res;
}

/** 回 mp3 的 Buffer */
async function synthesize(text, firmer = false) {
  if (opt.provider === "edge") {
    const tmp = join(root, "output", `tts-${process.pid}.mp3`);
    mkdirSync(dirname(tmp), { recursive: true });
    execFileSync("uvx", ["edge-tts", "--voice", opt.voice, `--rate=${opt.rate}`, "--text", text, "--write-media", tmp], { stdio: ["ignore", "ignore", "inherit"] });
    return readFileSync(tmp);
  }
  return Buffer.from(await (await eleven("", text, firmer)).arrayBuffer());
}

/** 整篇一次合成，回 mp3 與每一個字的起訖秒數（時間戳的字元跟輸入的文字一一對應，換行也佔一個） */
async function synthesizeWhole(text, firmer = false) {
  const data = await (await eleven("/with-timestamps", text, firmer)).json();
  const alignment = data.alignment;
  if (!data.audio_base64 || !Array.isArray(alignment?.characters) || alignment.characters.length !== text.length) {
    throw new Error("ElevenLabs 沒有回每一個字的時間戳，或是對不起輸入的文字");
  }
  return { mp3: Buffer.from(data.audio_base64, "base64"), starts: alignment.character_start_times_seconds.map(Number), ends: alignment.character_end_times_seconds.map(Number) };
}

/** 音檔 → 48 kHz 單聲道 wav，去掉頭尾的靜音（各留 0.04 秒）；tempo 大於 1 是加快（不變調） */
function toWav(input, out, seek = []) {
  const trim = "silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.04,areverse,silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.04,areverse";
  const filters = opt.tempo === 1 ? trim : `${trim},atempo=${opt.tempo}`;
  execFileSync("ffmpeg", ["-loglevel", "error", "-y", ...seek, "-i", input, "-af", filters, "-ar", "48000", "-ac", "1", out], { stdio: ["ignore", "ignore", "inherit"] });
}

/** 從整篇的音檔切出 start 到 end 那一段（秒）。這裡重新解碼：直接複製影格會切在 26 毫秒的邊界上，兩句之間的停頓只有幾十毫秒 */
const cutToWav = (input, start, end, out) => toWav(input, out, ["-ss", start.toFixed(3), "-to", end.toFixed(3)]);

const secondsOf = (wav) => Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "json", wav], { encoding: "utf8" }).match(/"duration":\s*"([\d.]+)"/)[1]);

/**
 * 這一段聽起來是誰：有聲的框的基頻中位數（Hz），自相關估計。
 * ElevenLabs 用英文聲音唸中文時，偶爾有一句整個變成另一個人（2026-12-04：s05 從 Sarah 的 230 Hz 變成 166 Hz 的男聲，站長一聽就發現），型別檢查與回聽都抓不到。
 */
function medianPitch(wav) {
  const pcm = execFileSync("ffmpeg", ["-v", "error", "-i", wav, "-ac", "1", "-ar", "16000", "-f", "s16le", "-"], { maxBuffer: 64 * 1024 * 1024 });
  const samples = new Int16Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.byteLength));
  const rate = 16000;
  const frame = 640;
  const hop = 320;
  const lagMin = Math.floor(rate / 400);
  const lagMax = Math.ceil(rate / 70);
  const pitches = [];
  const corr = new Float64Array(lagMax + 1);
  for (let start = 0; start + frame <= samples.length; start += hop) {
    let energy = 0;
    for (let i = 0; i < frame; i++) energy += (samples[start + i] / 32768) ** 2;
    if (Math.sqrt(energy / frame) < 0.02) continue;
    for (let lag = 0; lag <= lagMax; lag++) {
      let sum = 0;
      for (let i = 0; i + lag < frame; i++) sum += samples[start + i] * samples[start + i + lag];
      corr[lag] = sum;
    }
    const zero = corr[0] || 1;
    let peak = lagMin;
    for (let lag = lagMin; lag <= lagMax; lag++) {
      corr[lag] /= zero;
      if (corr[lag] > corr[peak]) peak = lag;
    }
    // 最高的峰常是倍頻：往回找延遲更長、也有一定高度的那一個才是真正的週期
    let best = peak;
    for (const multiple of [2, 3, 4]) {
      const candidate = Math.floor(peak / multiple);
      if (candidate >= lagMin && corr[candidate] >= 0.5 * corr[peak]) best = candidate;
    }
    if (corr[best] > 0.45) pitches.push(rate / best);
  }
  if (!pitches.length) return null;
  pitches.sort((a, b) => a - b);
  return pitches[Math.floor(pitches.length / 2)];
}

const inPitchRange = (pitch) => !opt.f0 || pitch === null || (pitch >= opt.f0[0] && pitch <= opt.f0[1]);
const pitchText = (pitch) => (pitch === null ? "安靜" : `${pitch.toFixed(0)} Hz`);

const outDir = join(root, "public", "voice", opt.lang);
mkdirSync(outDir, { recursive: true });
mkdirSync(join(root, "output", "tts-cache"), { recursive: true });
const cacheDir = join(root, "output", "tts-cache");
const metaPath = join(outDir, "meta.json");
const meta = existsSync(metaPath) ? JSON.parse(readFileSync(metaPath, "utf8")) : {};
const durations = {};
let made = 0;
let synthesized = 0;
const texts = Object.fromEntries(SCENE_IDS.map((id) => [id, speak(opt.lang, COPY[opt.lang].lines[id].vo)]));
// 聲音相關的設定決定要合成哪一段（快取的鍵）；語速只影響本機的轉檔
const voiceKey = (text) => createHash("sha256").update([opt.provider, opt.voice, opt.model, opt.stability, opt.similarity, opt.rate, text].join("|")).digest("hex").slice(0, 16);

/**
 * 整篇的音訊裡每一段該從哪裡切到哪裡（秒）。時間戳只有大概準，第一個字的聲音常比標的時間早一點
 *（2026-12-04 實證：照時間戳往前 0.06 秒切，s05 的「資」、s08 的「藥」各被切掉半個字）。
 * 兩句之間找最安靜的 40 毫秒，從那裡切；第一段的開頭與最後一段的結尾多留一點，交給 toWav 去靜音。
 */
function segmentBounds(file, starts, ends, lineStarts) {
  const pcm = execFileSync("ffmpeg", ["-v", "error", "-i", file, "-ac", "1", "-ar", "16000", "-f", "s16le", "-"], { maxBuffer: 256 * 1024 * 1024 });
  const samples = new Int16Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.byteLength));
  const rate = 16000;
  const hop = 160;
  const win = 320;
  const frames = Math.max(0, Math.floor((samples.length - win) / hop) + 1);
  const energy = new Float64Array(frames);
  for (let f = 0; f < frames; f++) {
    let sum = 0;
    for (let i = 0; i < win; i++) sum += (samples[f * hop + i] / 32768) ** 2;
    energy[f] = sum;
  }
  const quietest = (from, to) => {
    const first = Math.max(0, Math.floor((from * rate) / hop));
    const last = Math.min(frames - 2, Math.ceil((to * rate) / hop));
    let best = first;
    for (let f = first; f <= last; f++) if (energy[f] + energy[f + 1] < energy[best] + energy[best + 1]) best = f;
    return (best * hop + win) / rate;
  };
  const count = SCENE_IDS.length;
  const firstChar = (id) => lineStarts[id];
  const lastChar = (id) => lineStarts[id] + texts[id].length - 1;
  const cuts = [Math.max(0, starts[firstChar(SCENE_IDS[0])] - 0.2)];
  for (let i = 1; i < count; i++) cuts.push(quietest(ends[lastChar(SCENE_IDS[i - 1])] - 0.15, starts[firstChar(SCENE_IDS[i])] + 0.15));
  cuts.push(ends[lastChar(SCENE_IDS[count - 1])] + 0.4);
  return SCENE_IDS.map((id, i) => ({ start: cuts[i], end: cuts[i + 1] }));
}

if (opt.whole && !opt.only && opt.provider !== "edge") {
  if (opt.dry) {
    console.log(`[tts] 整篇一次合成：${SCENE_IDS.map((id) => texts[id]).join(" ⏎ ")}`);
    process.exit(0);
  }
  const fullText = SCENE_IDS.map((id) => texts[id]).join("\n");
  const startsOf = {};
  let cursor = 0;
  for (const id of SCENE_IDS) {
    startsOf[id] = cursor;
    cursor += texts[id].length + 1;
  }
  // 每一次重做各有一份快取：重做是為了躲開換人的那一次，不能把上一次蓋掉
  for (let take = 0; ; take++) {
    const key = voiceKey(`${fullText}|第 ${take} 次`);
    const raw = join(cacheDir, `${key}.mp3`);
    const rawTimes = join(cacheDir, `${key}.json`);
    let mp3;
    let starts;
    let ends;
    if (!opt.force && existsSync(raw) && existsSync(rawTimes)) {
      mp3 = readFileSync(raw);
      ({ starts, ends } = JSON.parse(readFileSync(rawTimes, "utf8")));
    } else {
      const whole = await synthesizeWhole(fullText, take > 0);
      synthesized += 1;
      writeFileSync(raw, whole.mp3);
      writeFileSync(rawTimes, JSON.stringify({ starts: whole.starts, ends: whole.ends }));
      mp3 = whole.mp3;
      starts = whole.starts;
      ends = whole.ends;
    }
    const wholeTmp = join(cacheDir, `whole-${process.pid}.mp3`);
    writeFileSync(wholeTmp, mp3);
    const bounds = segmentBounds(wholeTmp, starts, ends, startsOf);
    const pitches = {};
    for (const [i, id] of SCENE_IDS.entries()) {
      const wav = join(outDir, `${id}.wav`);
      cutToWav(wholeTmp, bounds[i].start, bounds[i].end, wav);
      meta[id] = `${key}:${opt.tempo}`;
      durations[id] = secondsOf(wav);
      pitches[id] = medianPitch(wav);
    }
    execFileSync("rm", ["-f", wholeTmp]);
    made = SCENE_IDS.length;
    for (const id of SCENE_IDS) console.log(`[tts] ${id} ${durations[id].toFixed(2)} 秒（基頻 ${pitchText(pitches[id])}）`);
    const strangers = SCENE_IDS.filter((id) => !inPitchRange(pitches[id]));
    if (!strangers.length) {
      console.log(`[tts] 整篇一次合成，第 ${take + 1} 次就對（${synthesized ? "新合成" : "沿用快取"}）`);
      break;
    }
    if (take >= 4) throw new Error(`整篇重做了 ${take + 1} 次還是有句子聽起來換了人：${strangers.map((id) => `${id.slice(0, 3)} ${pitchText(pitches[id])}`).join("、")}`);
    console.log(`[tts] 第 ${take + 1} 次有句子聽起來換了人（${strangers.map((id) => `${id.slice(0, 3)} ${pitchText(pitches[id])}`).join("、")}），整篇重做`);
  }
} else {
  for (const id of SCENE_IDS) {
    if (opt.only && !opt.only.some((o) => id.startsWith(o))) continue;
    const text = texts[id];
    const key = voiceKey(text);
    const digest = `${key}:${opt.tempo}`;
    const wav = join(outDir, `${id}.wav`);
    if (!opt.force && existsSync(wav) && meta[id] === digest) {
      durations[id] = secondsOf(wav);
      continue;
    }
    if (opt.dry) {
      console.log(`[tts] 會合成 ${id}：${text}`);
      continue;
    }
    const started = Date.now();
    const raw = join(cacheDir, `${key}.mp3`);
    if (opt.force || !existsSync(raw)) {
      writeFileSync(raw, await synthesize(text));
      synthesized += 1;
    }
    toWav(raw, wav);
    let pitch = medianPitch(wav);
    // 聽起來換了人就重做這一句
    for (let attempt = 1; !inPitchRange(pitch) && attempt < 6; attempt++) {
      console.log(`[tts] ${id} 聽起來換了人（基頻 ${pitchText(pitch)}，要在 ${opt.f0[0]} 到 ${opt.f0[1]}），重做第 ${attempt} 次`);
      writeFileSync(raw, await synthesize(text, true));
      synthesized += 1;
      toWav(raw, wav);
      pitch = medianPitch(wav);
    }
    if (!inPitchRange(pitch)) throw new Error(`${id} 重做 5 次還是換了人（基頻 ${pitchText(pitch)}）`);
    meta[id] = digest;
    durations[id] = secondsOf(wav);
    made += 1;
    console.log(`[tts] ${id} ${durations[id].toFixed(2)} 秒（基頻 ${pitchText(pitch)}，${((Date.now() - started) / 1000).toFixed(1)} 秒處理）`);
  }
}
if (opt.dry) process.exit(0);

const scenes = buildScenes(opt.lang, durations);
const total = totalOf(scenes);
if (!opt.only) {
  writeFileSync(metaPath, JSON.stringify(meta, null, 1));
  const timingPath = join(root, "src", `timing.${opt.lang}.json`);
  writeFileSync(timingPath, JSON.stringify(Object.fromEntries(SCENE_IDS.map((id) => [id, durations[id]])), null, 1));
  console.log(`[tts] 向合成器請求 ${synthesized} 次、做出 ${made} 段、沿用 ${SCENE_IDS.length - made} 段；旁白合計 ${SCENE_IDS.reduce((s, id) => s + durations[id], 0).toFixed(2)} 秒，影片 ${total.toFixed(2)} 秒 → ${opt.lang === "zh" ? "普通話" : "英文"}版`);
  for (const s of scenes) console.log(`     ${s.id} ${s.from.toFixed(2)}–${s.to.toFixed(2)}`);
  if (total > 59.5) {
    console.error(`[tts] 超過 60 秒上限（${total.toFixed(2)} 秒）：刪字、加快語速（--tempo），或縮短 GAP`);
    process.exit(3);
  }
} else {
  console.log(`[tts] --only 只更新了 ${made} 段的音檔；時間軸要全部跑過一次才會重排`);
}
