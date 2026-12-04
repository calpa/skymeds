/** 「看代理示範」與輸入框的預設需求：坪洲沒有醫院，藥在港島的瑪麗醫院。
 *  指明據點是為了跟傳統方式的對照一致：FERRY_BASELINE 的對照組是「中環搭渡輪」，醫院在港島才成立；
 *  不指名時引擎會挑最近的長洲醫院，坪洲到長洲坐船只要十幾分鐘，對照就站不住。原因寫在引擎的 promptForPlace。 */
import { promptForPlace } from "../../../shared/engine";

export const DEMO_PROMPT = promptForPlace("坪洲");

/** 讓代理自己比較據點的需求（比較頁的預設） */
export const ANALYZE_PROMPT = "改善坪洲長者的藥物配送服務，請分析適合的配送據點與配送方案。";

/** 代理頁的範例需求：一按就帶入輸入框 */
export const EXAMPLES: { label: string; text: string }[] = [
  { label: "瑪麗醫院 → 坪洲", text: DEMO_PROMPT },
  { label: "坪洲：哪個據點最好", text: ANALYZE_PROMPT },
  { label: "坪洲＋南丫島", text: "坪洲與南丫島的長者取藥不便，請規劃配送。" },
  { label: "離島：最值得先做", text: "離島的長者都需要，請找出最值得先做的社區。" },
  { label: "長洲", text: "改善長洲長者的藥物配送服務，請分析適合的配送據點與配送方案。" },
];
