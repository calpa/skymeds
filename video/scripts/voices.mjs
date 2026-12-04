#!/usr/bin/env node
// 查 ElevenLabs 的聲音：內建的與聲音庫（公開分享的）都查得到，用來挑普通話（台灣腔）與英文的旁白。
// 用法（在 video/ 底下）：
//   npx tsx scripts/voices.mjs                              內建的聲音
//   npx tsx scripts/voices.mjs --library --search Taiwan    聲音庫裡名稱或說明含 Taiwan 的
//   npx tsx scripts/voices.mjs --library --language zh --gender female --rate fast
//   npx tsx scripts/voices.mjs --download <voice_id>        把試聽檔存到 output/previews/<voice_id>.mp3
// 金鑰：~/.secrets/elevenlabs-onboard.env 的 ELEVENLABS_API_KEY（或環境變數），不會印出來。
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const opt = { library: false, search: "", language: "", gender: "", accent: "", rate: "", pageSize: "25", download: "" };
for (let i = 0; i < args.length; i++) {
  const k = args[i];
  const next = () => args[++i];
  if (k === "--library") opt.library = true;
  else if (k === "--search") opt.search = next();
  else if (k === "--language") opt.language = next();
  else if (k === "--gender") opt.gender = next();
  else if (k === "--accent") opt.accent = next();
  else if (k === "--rate") opt.rate = next();
  else if (k === "--page-size") opt.pageSize = next();
  else if (k === "--download") opt.download = next();
  else throw new Error(`不認得的旗標 ${k}`);
}

function apiKey() {
  if (process.env.ELEVENLABS_API_KEY) return process.env.ELEVENLABS_API_KEY;
  const file = join(homedir(), ".secrets", "elevenlabs-onboard.env");
  if (existsSync(file)) {
    const m = readFileSync(file, "utf8").match(/^ELEVENLABS_API_KEY=(.+)$/m);
    if (m && m[1].trim().length > 10) return m[1].trim();
  }
  throw new Error("沒有 ElevenLabs 的金鑰：~/.secrets/elevenlabs-onboard.env 裡的 ELEVENLABS_API_KEY 是空的");
}
const api = async (path) => {
  const res = await fetch(`https://api.elevenlabs.io${path}`, { headers: { "xi-api-key": apiKey() } });
  if (!res.ok) throw new Error(`ElevenLabs ${res.status}：${(await res.text()).slice(0, 300)}`);
  return res.json();
};

if (opt.download) {
  // 試聽檔：內建聲音在 /v1/voices/{id}，聲音庫的在 /v1/shared-voices 的清單裡
  const mine = await api(`/v1/voices/${opt.download}`);
  const preview = mine.preview_url ?? mine.previews?.preview_v2?.base64 ?? null;
  if (!preview) throw new Error("這個聲音沒有試聽檔");
  const bin = preview.startsWith("http") ? Buffer.from(await (await fetch(preview)).arrayBuffer()) : Buffer.from(preview, "base64");
  const out = join(root, "output", "previews", `${opt.download}.mp3`);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, bin);
  console.log(`試聽檔 ${out}（${(bin.length / 1024).toFixed(0)} KB）`);
  process.exit(0);
}

const clip = (s, n) => (s ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const rows = [];
if (opt.library) {
  const q = new URLSearchParams({ page_size: opt.pageSize });
  if (opt.search) q.set("search", opt.search);
  if (opt.language) q.set("language", opt.language);
  if (opt.gender) q.set("gender", opt.gender);
  if (opt.accent) q.set("accent", opt.accent);
  if (opt.rate) q.set("speaking_rate", opt.rate);
  const data = await api(`/v1/shared-voices?${q}`);
  for (const v of data.voices ?? []) rows.push([v.voice_id, v.name, v.language ?? "", v.category ?? "", v.speaking_rate ?? "", clip(v.description, 90), Boolean(v.preview_url)]);
} else {
  const q = new URLSearchParams({ page_size: opt.pageSize });
  if (opt.search) q.set("search", opt.search);
  const data = await api(`/v2/voices?${q}`);
  for (const v of data.voices ?? []) rows.push([v.voice_id, v.name, [v.labels?.language, v.labels?.accent].filter(Boolean).join("/"), [v.labels?.gender, v.labels?.age].filter(Boolean).join(" "), clip(v.description ?? "", 90), Boolean(v.preview_url)]);
}
console.log(`共 ${rows.length} 個聲音`);
for (const [id, name, lang, cat, desc, hasPreview] of rows) console.log(`${hasPreview ? "▶" : " "} ${id}  ${name}  ｜${lang}｜${cat}｜${desc}`);
if (rows.length && !opt.download) console.log("試聽：npx tsx scripts/voices.mjs --download <voice_id>");
