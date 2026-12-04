// 影片的文字（第六版「晨光」，2026-12-04 站長：「畫面偏暗，其實這個是充滿光明的一個道路」「說故事的技巧其實不太充足」）。
// 三段：信（相信十五分鐘就送到）、望（看見省下的分鐘與驗證）、愛（三座島一年省下的時間，按時服藥少一次風險）。
// 旁白、字幕、眉標、主標與畫面上的每一句字都在這裡，同一個 composition 換 lang 就換語言。
// 畫面上的每個數字都有第一手來源（docs/video-script.md）；示範情境會標明。站長只要普通話版，英文只留著對照。
export type Lang = "zh" | "en";
export type SceneId = "s01-problem" | "s02-risk" | "s03-turn" | "s04-agent" | "s05-plans" | "s06-route" | "s07-iot" | "s08-logo";
export const SCENE_IDS: SceneId[] = ["s01-problem", "s02-risk", "s03-turn", "s04-agent", "s05-plans", "s06-route", "s07-iot", "s08-logo"];

export interface Line {
  /** 眉標（章節）；收尾卡沒有 */
  eyebrow: string;
  /** 章節的大字：信、望、愛 */
  mark?: string;
  /** 旁白 */
  vo: string;
  /** 字幕（單行，放在畫面最下面） */
  subtitle: string;
  /** 畫面主標 */
  title: string;
}

export interface Copy {
  lines: Record<SceneId, Line>;
  /** 代理的六個步驟：工具、輸出、來源 */
  pipeline: { tool: string; text: string; source: string }[];
  /** 第一屏打出來的一句話 */
  typedInput: string;
  /** 空間數據共享平台的資料集（畫面上的小標籤） */
  csdiLayers: string[];
  /** 候選據點的名稱（分鐘、公里、可不可行在 script.ts 的 HUBS，兩種語言共用） */
  hubNames: string[];
  /** 為什麼要緊：數字、說明與出處 */
  risks: { value: number; prefix: string; decimals: number; label: string; source: string }[];
  sourcePrefix: string;
  map: { ferryLong: string; direct: string; pengChau: string };
  problem: { kinetic: { big: string; small: string }[]; note: string; who: string };
  risk: { steps: string[] };
  turn: { big: string; unit: string; sub: string };
  agent: { placeholder: string; live: string; captionEyebrow: string; captions: string[] };
  plans: { noRoute: string; chosen: string; minutesKm: (minutes: string, km: string) => string; candidates: string; feasible: string; picked: string };
  route: {
    ferry: string;
    ferryNote: string;
    drone: string;
    droneNote: string;
    minutes: (value: string) => string;
    verified: string;
    kmSuffix: string;
    kmLabel: string;
    savedPrefix: string;
    savedSuffix: string;
  };
  scale: {
    islands: { name: string; elderly: number }[];
    elderlySuffix: string;
    total: number;
    totalSuffix: string;
    lead: string;
    eqIslands: string;
    eqMonth: string;
    eqMonthValue: string;
    eqTrip: string;
    eqTripValue: string;
    /** 算式最後一步的說明（分鐘換算成小時） */
    eqHours: string;
    year: string;
    hoursPrefix: string;
    hours: number;
    hoursSuffix: string;
    note: string;
  };
  end: { tagline: string; taglineSize: number; line: string; pillars: string[]; credit: string };
}

const zh: Copy = {
  lines: {
    "s01-problem": {
      eyebrow: "問題",
      vo: "七種藥，一天都不能停。坪洲的婆婆取一次藥，來回兩小時；一停航，藥就斷。",
      subtitle: "每天 7 種藥，一天都不能停｜坪洲的婆婆：取藥來回 2 小時，一停航就斷",
      title: "取一次藥，來回兩小時",
    },
    "s02-risk": {
      eyebrow: "為什麼要緊",
      vo: "斷藥，血壓失控的機率超過兩倍，這是中風的風險。",
      subtitle: "不依從降血壓藥，血壓失控的機率 2.15 倍｜這是中風和入院的風險",
      title: "斷藥，不是等下一次",
    },
    "s03-turn": {
      eyebrow: "相信明天會更好",
      mark: "信",
      vo: "如果，十五分鐘就送到呢？",
      subtitle: "如果，15 分鐘就送到呢？",
      title: "15 分鐘",
    },
    "s04-agent": {
      eyebrow: "怎麼做到",
      vo: "你說一句話，人工智能代理查人口、比醫院、規劃航線，每個數字由空間引擎重算。",
      subtitle: "一句話 → AI 代理的 6 個步驟 → 空間引擎重算每一個數字",
      title: "你說一句話，代理逐步規劃",
    },
    "s05-plans": {
      eyebrow: "空間數據共享平台",
      vo: "資料來自空間數據共享平台。六個候選，五個可行，選瑪麗醫院。",
      subtitle: "CSDI 8 個資料集｜6 個候選據點・5 個可行・選瑪麗醫院",
      title: "六個候選，五個可行",
    },
    "s06-route": {
      eyebrow: "看見省下的時間",
      mark: "望",
      vo: "直飛坪洲，十五分半，快三十九分半。十一項驗證，全部通過。",
      subtitle: "瑪麗醫院 → 坪洲：9.5 公里・15.5 分鐘｜比渡輪快 39.5 分鐘・11 項驗證通過",
      title: "瑪麗醫院 → 坪洲，15.5 分鐘",
    },
    "s07-iot": {
      eyebrow: "按時服藥，少一次風險",
      mark: "愛",
      vo: "三座島，六千三百零六位長者。每人每月取一次藥，一年省下近五萬小時。",
      subtitle: "坪洲・長洲・南丫島共 6,306 位長者｜每人每月取一次藥：一年省下近 50,000 小時（示範情境）",
      title: "省下的時間，留給家人",
    },
    "s08-logo": {
      eyebrow: "",
      vo: "藥，準時到；人，安心在家。藥到家，跨越山海。",
      subtitle: "",
      title: "藥到家・跨越山海",
    },
  },
  pipeline: [
    { tool: "讀懂需求", text: "辨識到：坪洲（小合併組 976）", source: "AI" },
    { tool: "查人口分布", text: "65 歲及以上合計 1,102 人", source: "CSDI" },
    { tool: "查社區服務點", text: "3 個服務點：長者中心、家庭醫學、渡輪碼頭", source: "CSDI" },
    { tool: "比較配送據點", text: "6 間候選醫院，逐一找航線", source: "CSDI" },
    { tool: "規劃航線", text: "海岸線疊置・A* 避開陸地・9.5 公里", source: "空間引擎" },
    { tool: "輸出驗證", text: "11 項檢查，0 項不通過", source: "空間引擎" },
  ],
  typedInput: "我在坪洲，藥可以怎樣送到我手上？",
  csdiLayers: ["人口普查・211 個小合併組", "醫管局機構・44", "長者鄰舍中心・216", "安老院・831", "基層醫療・88", "專科門診・49", "渡輪碼頭・72", "地方行政區分界・18 區"],
  hubNames: ["長洲醫院", "瑪麗醫院", "北大嶼山醫院", "贊育醫院", "東華醫院", "瑪嘉烈醫院"],
  risks: [{ value: 2.15, prefix: "×", decimals: 2, label: "不依從降血壓藥，血壓失控的機率", source: "統合分析，2,700 萬名病人（2022）；數值為勝算比" }],
  sourcePrefix: "來源：",
  map: { ferryLong: "取藥，來回 2 小時", direct: "避開陸地・跨海直飛", pengChau: "坪洲・島上沒有醫院" },
  problem: { kinetic: [{ big: "7 種藥", small: "一天都不能停" }, { big: "2 小時", small: "坪洲的婆婆・取一次藥，來回" }, { big: "一停航", small: "藥就斷" }], note: "示範情境・人物與用藥數為虛構", who: "坪洲・78 歲的婆婆" },
  risk: { steps: ["斷藥", "血壓失控", "中風・入院"] },
  turn: { big: "15", unit: "分鐘", sub: "藥，就送到婆婆手上" },
  agent: { placeholder: "我在離島，藥可以怎樣送到我手上？", live: "正式站・同一輪的結果", captionEyebrow: "AI 代理・正式站的實際紀錄", captions: ["查人口分布", "比醫院、規劃航線", "每個數字由空間引擎重算"] },
  plans: { noRoute: "找不到航線・剔除", chosen: "選它", minutesKm: (minutes, km) => `${minutes} 分鐘・${km} 公里`, candidates: "個候選據點", feasible: "個找到航線", picked: "選瑪麗醫院" },
  route: {
    ferry: "渡輪加轉乘",
    ferryNote: "單程估計",
    drone: "無人機直飛",
    droneNote: "瑪麗醫院 → 坪洲・規劃估計",
    minutes: (value) => `${value} 分鐘`,
    verified: "11 項輸出驗證・全部通過",
    kmSuffix: " 公里",
    kmLabel: "航線長度",
    savedPrefix: "快 ",
    savedSuffix: " 分鐘",
  },
  scale: {
    islands: [
      { name: "坪洲", elderly: 1102 },
      { name: "長洲", elderly: 4450 },
      { name: "南丫島", elderly: 754 },
    ],
    elderlySuffix: " 位長者",
    total: 6306,
    totalSuffix: " 位長者",
    lead: "藥準時到，人就少一次風險。",
    eqIslands: "三座島的長者",
    eqMonth: "每人每月取一次藥",
    eqMonthValue: "每月 1 次",
    eqTrip: "每次省下的分鐘",
    eqTripValue: "39.5 分鐘",
    eqHours: "換算成小時",
    year: "一年省下",
    hoursPrefix: "近",
    hours: 49817,
    hoursSuffix: " 小時",
    note: "示範情境：每人每月取一次藥，以單程省下的分鐘計・人口是 2021 年人口普查",
  },
  end: {
    tagline: "藥到家・跨越山海",
    taglineSize: 88,
    line: "藥，準時到；人，安心在家。",
    pillars: ["空間數據共享平台", "AI 代理・工具呼叫", "無人機跨海配送"],
    credit: "空間數據共享平台大獎 2026・組別四｜團隊 SkyMeds・Calpa Liu",
  },
};

const en: Copy = {
  lines: {
    "s01-problem": {
      eyebrow: "THE PROBLEM",
      vo: "Seven pills a day, and not one can wait. On Peng Chau, one refill is a two-hour round trip; when the ferries stop, the medicine stops.",
      subtitle: "7 pills a day, not one can wait | On Peng Chau: a 2-hour round trip; no ferry, no medicine",
      title: "A two-hour round trip for one refill",
    },
    "s02-risk": {
      eyebrow: "WHY IT MATTERS",
      vo: "Missed doses more than double the odds of uncontrolled blood pressure. That is the risk of stroke.",
      subtitle: "Missed doses: 2.15x the odds of uncontrolled blood pressure | Stroke and admission",
      title: "A missed dose cannot wait",
    },
    "s03-turn": {
      eyebrow: "FAITH",
      mark: "信",
      vo: "What if it arrived in fifteen minutes?",
      subtitle: "What if it arrived in 15 minutes?",
      title: "15 minutes",
    },
    "s04-agent": {
      eyebrow: "HOW",
      vo: "You write one sentence. The AI agent checks population, compares hospitals and plans the route; the spatial engine recomputes every number.",
      subtitle: "One sentence → the AI agent's 6 steps → spatial engine recomputes every number",
      title: "One sentence, the agent plans step by step",
    },
    "s05-plans": {
      eyebrow: "CSDI",
      vo: "Data from CSDI. Six candidates, five feasible. It picks Queen Mary Hospital.",
      subtitle: "CSDI, 8 datasets | 6 candidate hubs, 5 feasible: Queen Mary Hospital",
      title: "Six candidates, five feasible",
    },
    "s06-route": {
      eyebrow: "HOPE",
      mark: "望",
      vo: "Direct to Peng Chau, fifteen and a half minutes, thirty-nine and a half faster. Eleven checks, all passed.",
      subtitle: "Queen Mary → Peng Chau: 9.5 km, 15.5 min | 39.5 min faster than the ferry; 11 checks passed",
      title: "Queen Mary → Peng Chau in 15.5 minutes",
    },
    "s07-iot": {
      eyebrow: "LOVE",
      mark: "愛",
      vo: "Three islands, six thousand three hundred and six elderly residents. One refill a month each: nearly fifty thousand hours saved a year.",
      subtitle: "Peng Chau, Cheung Chau, Lamma: 6,306 elderly residents | One refill a month each: nearly 50,000 hours saved a year (illustrative)",
      title: "Time saved, for family",
    },
    "s08-logo": {
      eyebrow: "",
      vo: "Medicine on time, at home. Medicine home, across sea and mountains.",
      subtitle: "",
      title: "Medicine home, across sea and mountains",
    },
  },
  pipeline: [
    { tool: "Read the need", text: "Recognised: Peng Chau (group 976)", source: "AI" },
    { tool: "Population", text: "1,102 residents aged 65 or above", source: "CSDI" },
    { tool: "Service points", text: "3 points: elderly centre, family medicine, ferry pier", source: "CSDI" },
    { tool: "Compare hubs", text: "6 candidate hospitals, a route for each", source: "CSDI" },
    { tool: "Plan the route", text: "Coastline overlay, A* around land, 9.5 km", source: "Engine" },
    { tool: "Output checks", text: "11 checks, 0 failed", source: "Engine" },
  ],
  typedInput: "I am on Peng Chau. How can my medicine reach me?",
  csdiLayers: ["Census, 211 groups", "HA facilities, 44", "Elderly centres, 216", "Care homes, 831", "Primary care, 88", "Specialist clinics, 49", "Ferry piers, 72", "District boundaries, 18"],
  hubNames: ["St John Hospital", "Queen Mary Hospital", "North Lantau Hospital", "Tsan Yuk Hospital", "Tung Wah Hospital", "Princess Margaret Hospital"],
  risks: [{ value: 2.15, prefix: "×", decimals: 2, label: "Odds of uncontrolled blood pressure when pills are missed", source: "Meta-analysis of 27 million patients (2022); odds ratio" }],
  sourcePrefix: "Source: ",
  map: { ferryLong: "Medicine run: 2 hours", direct: "Skirts land, over open sea", pengChau: "Peng Chau: no hospital" },
  problem: { kinetic: [{ big: "7 pills", small: "not one can wait" }, { big: "2 hours", small: "one refill, round trip, from Peng Chau" }, { big: "No ferry", small: "no medicine" }], note: "Illustrative scenario: the person and the pill count are fictional", who: "Peng Chau, aged 78" },
  risk: { steps: ["Missed dose", "Uncontrolled BP", "Stroke, admission"] },
  turn: { big: "15", unit: "minutes", sub: "and the medicine is in her hands" },
  agent: { placeholder: "I am on the islands. How can my medicine reach me?", live: "Live site, same run", captionEyebrow: "AI agent · recorded on the live site", captions: ["Population", "Compare hospitals, plan the route", "Every number recomputed by the engine"] },
  plans: { noRoute: "No route: ruled out", chosen: "Chosen", minutesKm: (minutes, km) => `${minutes} min · ${km} km`, candidates: "candidate hubs", feasible: "with a route", picked: "Picks Queen Mary" },
  route: {
    ferry: "Ferry and connection",
    ferryNote: "One-way estimate",
    drone: "Direct drone flight",
    droneNote: "Queen Mary → Peng Chau, planned estimate",
    minutes: (value) => `${value} min`,
    verified: "11 output checks: all passed",
    kmSuffix: " km",
    kmLabel: "Route length",
    savedPrefix: "",
    savedSuffix: " min faster",
  },
  scale: {
    islands: [
      { name: "Peng Chau", elderly: 1102 },
      { name: "Cheung Chau", elderly: 4450 },
      { name: "Lamma", elderly: 754 },
    ],
    elderlySuffix: " aged 65+",
    total: 6306,
    totalSuffix: " elderly residents",
    lead: "Medicine on time, one less risk.",
    eqIslands: "Elderly residents on three islands",
    eqMonth: "One refill a month each",
    eqMonthValue: "1 a month",
    eqTrip: "Minutes saved each time",
    eqTripValue: "39.5 min",
    eqHours: "converted to hours",
    year: "Saved a year",
    hoursPrefix: "nearly ",
    hours: 49817,
    hoursSuffix: " hours",
    note: "Illustrative: one refill a month each, one-way minutes saved; population from the 2021 census",
  },
  end: {
    tagline: "Medicine home, across sea and mountains",
    taglineSize: 48,
    line: "Medicine on time, at home.",
    pillars: ["CSDI spatial data", "AI agent calling tools", "Drones across the sea"],
    credit: "CSDI Awards 2026, Category 4 | Team SkyMeds: Calpa Liu",
  },
};

export const COPY: Record<Lang, Copy> = { zh, en };

/**
 * 只給合成器的改寫：畫面與字幕用原文。換成只有一種讀法的同音字，合成器就沒有讀錯的空間。
 * 坪洲的「坪」：ElevenLabs 內建的聲音七個都唸成 qing（2026-12-04 站長聽過），改寫成「平州」才唸 píng zhōu。
 * 重算：重新是很常見的詞，重一定讀 chóng；「重算」少見，會被讀成 zhòng suàn（站長的朋友指出的）。
 * 中風（zhòng fēng）不要動：Sarah 本來就唸對，回聽寫成「重風」是同音的字，不是唸錯。
 */
export const SPOKEN: Record<Lang, [string, string][]> = {
  zh: [
    ["坪洲", "平州"],
    ["重算", "重新算"],
  ],
  en: [],
};
export const speak = (lang: Lang, text: string): string => SPOKEN[lang].reduce((s, [from, to]) => s.replaceAll(from, to), text);
