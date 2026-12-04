#!/usr/bin/env bash
# 渲染的守衛：這台 Mac mini 只有 8 GB，2026-12-02 20:27 影片渲染把記憶體榨乾，
# 看門狗 90 秒沒回報，整台機器 panic 重開機。之後一律用這支腳本渲染。
#   npm run render                       渲染 output/skymeds-60s.mp4
#   npm run render -- output/test.mp4    指定輸出檔（後面可以接 remotion 的其他旗標）
set -uo pipefail
cd "$(dirname "$0")/.."
OUT="${1:-output/skymeds-60s.mp4}"
shift $(( $# > 0 ? 1 : 0 ))
LOG="output/render-guard.log"
mkdir -p output
log() { echo "[$(date '+%F %H:%M:%S')] $*" | tee -a "$LOG"; }

# 1. 已經有渲染或 Remotion 的 headless Chrome 在跑，就不要再開第二個
if pgrep -f "remotion render" > /dev/null || pgrep -f "\.remotion/.*chrome-headless-shell" > /dev/null; then
  log "已經有渲染在跑，不可以再開一個。先確認：ps -A | grep -E 'remotion render|chrome-headless-shell'"
  exit 2
fi

# 2. 可用記憶體（free 加 inactive 加 speculative）至少 1 GB，壓縮器不超過 3 GB。
#    只看 free 會太嚴：macOS 把釋放出來的記憶體留在 inactive 當快取，需要時馬上收回（2026-12-03 實證 free 只剩 114 MB、系統仍回報 62% 可用）
read -r free_mb comp_mb <<< "$(vm_stat | awk '/Pages free/ {f=$3} /Pages inactive/ {i=$3} /Pages speculative/ {s=$3} /Pages occupied by compressor/ {c=$NF} END {printf "%d %d", (f+i+s)*16384/1048576, c*16384/1048576}')"
if [ "$free_mb" -lt 1024 ] || [ "$comp_mb" -gt 3072 ]; then
  log "記憶體太緊，不渲染：可用 ${free_mb} MB、壓縮器 ${comp_mb} MB。關掉別的程式或等一下再試。"
  exit 3
fi

# 3. 並行度固定 1（8 GB 只能開一個瀏覽器）；--crf=23 讓 60 秒的影片留在 Telegram 上限內
log "開始渲染 ${OUT}：可用 ${free_mb} MB、壓縮器 ${comp_mb} MB、並行度 1"
/usr/bin/time -l npx remotion render SkyMeds "$OUT" --crf=23 --concurrency=1 "$@" > output/render-stdout.log 2>&1
rc=$?
grep -E "Rendered|Encoded|[Ee]rror|maximum resident|real " output/render-stdout.log | tail -6 | tee -a "$LOG"

# 4. 清掉 Remotion 留下的 headless Chrome
pkill -f "\.remotion/.*chrome-headless-shell" 2>/dev/null || true
read -r free_mb comp_mb <<< "$(vm_stat | awk '/Pages free/ {f=$3} /Pages inactive/ {i=$3} /Pages speculative/ {s=$3} /Pages occupied by compressor/ {c=$NF} END {printf "%d %d", (f+i+s)*16384/1048576, c*16384/1048576}')"
if [ "$rc" -eq 0 ] && [ -s "$OUT" ]; then
  log "完成：${OUT} $(awk '{printf "%.1f MB", $5/1048576}' <(ls -la "$OUT"))；結束時可用 ${free_mb} MB、壓縮器 ${comp_mb} MB"
else
  log "失敗 rc=${rc}，看 output/render-stdout.log 與 ${LOG}"
fi
exit "$rc"
