#!/usr/bin/env bash
# 把渲染好的影片整理成可以交件的樣子：色彩標記 bt709、yuv420p、音量拉到跟定稿一樣、AAC 192k，再抽一張縮圖。
# 用法（在 video/）：bash scripts/finish.sh output/draft-zh-sarah-v4.mp4 [增益 dB，預設 8.5]
# 渲染檔的旁白是 0.5、音樂床 0.2 的線性振幅（SkyMeds.tsx），直接交會太小聲；8.5 dB 是 2026-12-04 定稿的音量。
# 最後會印出音量的峰值：超過 -0.5 dB 就把增益調小再跑一次。
set -euo pipefail
cd "$(dirname "$0")/.."
IN="${1:?用法：bash scripts/finish.sh <渲染好的 mp4> [增益 dB]}"
GAIN="${2:-8.5}"
OUT="${IN%.mp4}-standard.mp4"

ffmpeg -v error -y -i "$IN" \
  -vf "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p" \
  -c:v libx264 -preset slow -crf 18 -pix_fmt yuv420p -colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv \
  -af "volume=${GAIN}dB" -c:a aac -b:a 192k -ar 48000 -movflags +faststart "$OUT"
# 縮圖取「信」那一段（15 分鐘撞出來之後）
ffmpeg -v error -y -ss 16.9 -i "$OUT" -frames:v 1 -vf scale=1280:-2 "${IN%.mp4}-thumb.jpg"

ffprobe -v error -show_entries format=duration,size:stream=codec_name,width,height,pix_fmt,color_space,sample_rate,channels -of default=nw=1 "$OUT" | tr '\n' ' '
echo
ffmpeg -v info -i "$OUT" -af volumedetect -vn -f null - 2>&1 | grep -E "mean_volume|max_volume"
echo "交件檔：$OUT"
