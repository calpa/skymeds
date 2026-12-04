/** 數字的顯示格式：人口加千分位、分鐘到小數一位、公里到小數一位 */

export function fmtInt(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  return Math.round(n).toLocaleString("en-US");
}

export function fmtMin(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  return `${(Math.round(n * 10) / 10).toFixed(1)} 分`;
}

export function fmtKm(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  return `${(Math.round(n * 10) / 10).toFixed(1)} km`;
}

export function pct(share: number | null | undefined, digits = 1): string {
  if (share === null || share === undefined || !Number.isFinite(share)) return "—";
  return `${(share * 100).toFixed(digits)}%`;
}

/** 毫秒 → 人話 */
export function fmtMs(ms: number): string {
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`;
}

/** 服務點組成的短句：只寫有的類別，沒有就回空字串 */
export function fmtServiceCounts(counts: { elderlyCentres: number; careHomes: number; primaryClinics: number; specialistClinics: number; ferryPiers: number; total: number } | null | undefined): string {
  if (!counts || !counts.total) return "";
  const parts = [
    counts.elderlyCentres ? `長者中心 ${counts.elderlyCentres}` : "",
    counts.careHomes ? `安老院 ${counts.careHomes}` : "",
    counts.primaryClinics ? `家庭醫學 ${counts.primaryClinics}` : "",
    counts.specialistClinics ? `專科門診 ${counts.specialistClinics}` : "",
    counts.ferryPiers ? `渡輪碼頭 ${counts.ferryPiers}` : "",
  ].filter(Boolean);
  return parts.join("・");
}

/** 給一般人看的分鐘：整數就不帶小數（55 分鐘），否則一位小數（15.5 分鐘） */
export function fmtMinutes(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  const rounded = Math.round(n * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)} 分鐘`;
}

/** 給一般人看的公里（9.5 公里） */
export function fmtKilometers(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  return `${(Math.round(n * 10) / 10).toFixed(1)} 公里`;
}
