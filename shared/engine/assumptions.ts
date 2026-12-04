// 所有假設參數集中在這裡，每一項都寫明依據。人口分布是潛在需求的代理指標，不是實際訂單；
// 這裡的時間與距離都是規劃用的估計，不是任何單位批准的飛行數據。
import type { NoFlyZone } from "../types";

export interface Assumption {
  label: string;
  note: string;
  source: string;
  /** 已經用第一手來源核對過 */
  verified: boolean;
}

export const DRONE = {
  /** 巡航速度（公里／小時） */
  cruiseKmh: 42,
  /** 起飛與降落合計的固定時間（分鐘） */
  fixedMinutes: 2,
  /** 單程最大航程（公里）：超出就不排這一條航線 */
  rangeKm: 25,
  /** 起降點周邊視為可以起降的半徑（公尺），只用在海面搜尋的起終點 */
  padRadiusM: 250,
  /** 航線（出海之後）與陸地保持的淨空（公尺） */
  clearanceM: 150,
  /** 航線搜尋的網格大小（公尺） */
  cellSizeM: 120,
  /** 爬升走廊的上限（公尺）：起降點到最近可飛海面的直線距離 */
  climbOutMaxM: 2000,
} as const;

export const DRONE_NOTES: Record<keyof typeof DRONE, Assumption> = {
  cruiseKmh: {
    label: "巡航速度",
    note: "數碼港到長洲醫院的直線距離是 11.2 公里，政府公布該次試驗用了 18 分鐘。扣掉起降的固定時間後，巡航速度取 42 公里／小時，模型算出來是 17.9 分鐘。",
    source: "運輸及物流局局長出席低空經濟「監管沙盒X」啓動禮致辭（2025-11-24，info.gov.hk）",
    verified: true,
  },
  fixedMinutes: {
    label: "起降固定時間",
    note: "起飛與降落合計 2 分鐘，是配合上面那個案例校準出來的假設。",
    source: "同上（校準用）",
    verified: false,
  },
  rangeKm: {
    label: "單程航程上限",
    note: "規劃用的保守值，實際要看機型、載重與風況。",
    source: "假設參數",
    verified: false,
  },
  padRadiusM: {
    label: "起降區半徑",
    note: "出海點所在格子的周邊 250 公尺內不計陸地淨空。",
    source: "假設參數",
    verified: false,
  },
  clearanceM: {
    label: "陸地淨空",
    note: "出海之後的航線經過海面時，與海岸線保持 150 公尺以上。",
    source: "假設參數",
    verified: false,
  },
  cellSizeM: {
    label: "搜尋網格",
    note: "航線搜尋用的網格一邊 120 公尺。",
    source: "假設參數",
    verified: false,
  },
  climbOutMaxM: {
    label: "爬升走廊上限",
    note: "起降點到最近可飛海面的直線距離最多 2,000 公尺；這一段在陸地上空爬升或下降，不計陸地淨空。醫院多半離海幾百公尺到一公里多，離海更遠的醫院就不適合當據點。",
    source: "假設參數",
    verified: false,
  },
};

export const ROAD = {
  /** 市區平均車速（公里／小時） */
  speedKmh: 25,
  /** 直線距離換算成道路距離的繞路係數 */
  detourFactor: 1.4,
} as const;

export const ROAD_NOTES: Record<keyof typeof ROAD, Assumption> = {
  speedKmh: { label: "道路平均車速", note: "同一塊陸地上的傳統配送，用直線距離乘繞路係數再除以 25 公里／小時估計，沒有算塞車與等電梯。", source: "假設參數", verified: false },
  detourFactor: { label: "道路繞路係數", note: "道路距離約為直線距離的 1.4 倍。", source: "假設參數", verified: false },
};

export interface FerryBaseline {
  from: string;
  to: string;
  /** 航程（分鐘） */
  sailingMinutes: number;
  /** 等船與兩端接駁合計（分鐘）：這一段目前是規劃假設，不是營辦商公布數字 */
  transferMinutes: number;
  source: string;
  /** 第一手來源網址（運輸署或營辦商） */
  sourceUrl?: string;
  /** 查證日期（YYYY-MM-DD） */
  checkedAt?: string;
  /** 航程已用第一手來源核對；轉乘時間仍是估計 */
  verified: boolean;
}

/** 隔海配送的傳統方式：從最近的醫院所在陸地搭渡輪過去。沒有列出的島用預設值。 */
export const FERRY_BASELINE: Record<string, FerryBaseline> = {
  長洲: {
    from: "中環",
    to: "長洲",
    sailingMinutes: 55,
    transferMinutes: 25,
    source: "運輸署服務詳情：普通渡輪約 55–60 分鐘，本原型取下限 55 分鐘；等船與兩端接駁仍是估計",
    sourceUrl: "https://www.td.gov.hk/sc/transport_in_hong_kong/public_transport/ferries/service_details/index.html",
    checkedAt: "2026-12-01",
    verified: true,
  },
  南丫島: {
    from: "中環",
    to: "榕樹灣／索罟灣",
    sailingMinutes: 30,
    transferMinutes: 25,
    source: "運輸署服務詳情：中環至榕樹灣約 27 分鐘、中環至索罟灣約 30–40 分鐘，本原型以 30 分鐘作全島規劃估計；等船與兩端接駁仍是估計",
    sourceUrl: "https://www.td.gov.hk/sc/transport_in_hong_kong/public_transport/ferries/service_details/index.html",
    checkedAt: "2026-12-01",
    verified: true,
  },
  坪洲: {
    from: "中環",
    to: "坪洲",
    sailingMinutes: 30,
    transferMinutes: 25,
    source: "運輸署服務詳情：中環至坪洲約 25–30 分鐘，本原型取上限 30 分鐘；等船與兩端接駁仍是估計",
    sourceUrl: "https://www.td.gov.hk/sc/transport_in_hong_kong/public_transport/ferries/service_details/index.html",
    checkedAt: "2026-12-01",
    verified: true,
  },
};

export const FERRY_DEFAULT: FerryBaseline = {
  from: "最近的渡輪碼頭",
  to: "島上的碼頭",
  sailingMinutes: 30,
  transferMinutes: 25,
  source: "沒有這個島的班次資料時的預設值",
  verified: false,
};

/**
 * 限制飛行區。這裡只有機場一帶的示意範圍，用民航處公布的障礙管制區概念畫成多邊形，
 * 不是正式的禁飛界線；正式航線要向民航處申請。
 */
export const NO_FLY_ZONES: NoFlyZone[] = [
  {
    id: "airport",
    name: "機場一帶（示意）",
    note: "赤鱲角機場周邊的示意範圍，不是民航處公布的正式界線。",
    ring: [
      [113.895, 22.27],
      [113.98, 22.27],
      [114.005, 22.3],
      [113.99, 22.335],
      [113.94, 22.345],
      [113.89, 22.32],
      [113.875, 22.29],
      [113.895, 22.27],
    ],
  },
];

export const HK_BOUNDS: [number, number, number, number] = [113.83, 22.14, 114.5, 22.57];

/** 一天配送量：每 1,000 位 65 歲及以上長者需要配送的件數（假設） */
export const ORDERS_PER_1000_ELDERLY_PER_DAY = 2;
