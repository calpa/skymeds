// 背景執行緒：下載、解析與代表點的計算都在這裡做，主執行緒只負責畫面。
// （手機上這一段要花幾百毫秒，放在主執行緒會讓地圖與面板卡住。）
import { fetchWorld } from "../lib/worldLoader";

interface WorkerScope {
  postMessage(message: unknown): void;
  onmessage: ((event: MessageEvent) => void) | null;
}

const scope = self as unknown as WorkerScope;

scope.onmessage = async (event: MessageEvent) => {
  if (event.data !== "load") return;
  try {
    scope.postMessage({ ok: true, world: await fetchWorld() });
  } catch (error) {
    scope.postMessage({ ok: false, error: String(error) });
  }
};
