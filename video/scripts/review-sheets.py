"""送審用的總覽圖：影片的八個時間點與計畫書的每一頁，拼成一張全體總覽，另外輸出幾張看得清細節的分圖。
給另一個模型（或站長）一次看完所有的畫面，指出版面、太暗、太悶這類問題。
用法（在 repo 根目錄）：uv run --with pillow --with pymupdf python video/scripts/review-sheets.py [影片檔] [PDF]
輸出寫到 video/output/review/（不入庫）。
"""
import json
import os
import subprocess
import sys

import pymupdf as fitz  # PyMuPDF（fitz 是舊名）
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
VIDEO = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "..", "output", "skymeds-60s-standard.mp4")
PDF = sys.argv[2] if len(sys.argv) > 2 else os.path.join(HERE, "..", "..", "deliverables", "proposal.pdf")
OUT = os.path.join(HERE, "..", "output", "review")
# 影片的時間點（秒）：每一段快結束的時候（元素都到齊），由 scripts/scene-times.ts 依實際的旁白時間軸算，換了時間軸就跟著換
TIMES = json.loads(subprocess.check_output(["npx", "tsx", os.path.join(HERE, "scene-times.ts")], cwd=os.path.join(HERE, ".."), text=True))
FRAMES = [(item["at"], f'{item["name"]} {item["at"]:.1f}s') for item in TIMES]
# 影片的長度（秒），寫在總覽圖的標題上
DURATION = float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", VIDEO], text=True).strip())
BG = (12, 22, 34)
FG = (225, 234, 242)


def font(size: int):
    """標籤用的字型：要畫中文，Pillow 內建的點陣字沒有中文字形（會印成方塊）"""
    for path in ("/System/Library/Fonts/Hiragino Sans GB.ttc", "/System/Library/Fonts/PingFang.ttc", "/System/Library/Fonts/Supplemental/Arial Unicode.ttf", "/Library/Fonts/Arial Unicode.ttf"):
        if os.path.exists(path):
            return ImageFont.truetype(path, size)
    try:
        return ImageFont.load_default(size=size)
    except TypeError:
        return ImageFont.load_default()


def frame(seconds: float) -> Image.Image:
    """從影片抽出某一秒的畫面（1920×1080），縮到 1280×720"""
    raw = os.path.join(OUT, f"_raw-{seconds:.1f}.png")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{seconds:.2f}", "-i", VIDEO, "-frames:v", "1", raw], check=True)
    img = Image.open(raw).convert("RGB").resize((1280, 720), Image.LANCZOS)
    os.remove(raw)
    return img


def pages() -> list[Image.Image]:
    """計畫書的每一頁（150 dpi，1240×1754）"""
    doc = fitz.open(PDF)
    return [Image.frombytes("RGB", (p.get_pixmap(dpi=150).width, p.get_pixmap(dpi=150).height), p.get_pixmap(dpi=150).samples) for p in doc]


def labelled(img: Image.Image, text: str, bar: int = 44) -> Image.Image:
    """上面加一條標籤列"""
    out = Image.new("RGB", (img.width, img.height + bar), BG)
    out.paste(img, (0, bar))
    ImageDraw.Draw(out).text((12, 8), text, fill=FG, font=font(24))
    return out


def sheet(tiles: list[Image.Image], cols: int, width: int, height: int, path: str) -> None:
    """把幾張圖排成網格（每格 width×height，等比縮小置中）"""
    rows = -(-len(tiles) // cols)
    out = Image.new("RGB", (cols * width, rows * height), BG)
    for i, tile in enumerate(tiles):
        t = tile.copy()
        t.thumbnail((width - 12, height - 12), Image.LANCZOS)
        x = (i % cols) * width + (width - t.width) // 2
        y = (i // cols) * height + (height - t.height) // 2
        out.paste(t, (x, y))
    out.save(path)


def main() -> None:
    os.makedirs(OUT, exist_ok=True)
    shots = [labelled(frame(s), name) for s, name in FRAMES]
    book = [labelled(p, f"計畫書 第 {i + 1} 頁") for i, p in enumerate(pages())]

    # 全體總覽：上面是影片八格（4×2），下面是計畫書七頁排一列
    top_w, top_h = 960, 564 + 44
    bot_w, bot_h = 540, 764 + 44
    overview = Image.new("RGB", (3840, 2 * top_h + bot_h), BG)
    draw = ImageDraw.Draw(overview)
    draw.text((16, 10), f"SkyMeds 一分鐘影片（{DURATION:.0f} 秒，60 fps）", fill=FG, font=font(30))
    for i, s in enumerate(shots):
        t = s.copy()
        t.thumbnail((top_w - 12, top_h - 12), Image.LANCZOS)
        overview.paste(t, ((i % 4) * top_w + (top_w - t.width) // 2, (i // 4) * top_h + (top_h - t.height) // 2 + 50))
    y = 2 * top_h + 50
    draw.text((16, y - 40), "SkyMeds 計畫書（7 頁）", fill=FG, font=font(30))
    for i, p in enumerate(book):
        t = p.copy()
        t.thumbnail((bot_w - 12, bot_h - 12), Image.LANCZOS)
        overview.paste(t, (i * bot_w + (bot_w - t.width) // 2, y + (bot_h - t.height) // 2))
    overview.save(os.path.join(OUT, "00-overview.jpg"), quality=88)

    sheet(shots[:4], 2, 1280, 764, os.path.join(OUT, "01-video-a.jpg"))
    sheet(shots[4:], 2, 1280, 764, os.path.join(OUT, "02-video-b.jpg"))
    sheet(book[:4], 2, 1240, 1798, os.path.join(OUT, "03-proposal-a.jpg"))
    sheet(book[4:], 2, 1240, 1798, os.path.join(OUT, "04-proposal-b.jpg"))
    print("寫出：" + "、".join(sorted(os.listdir(OUT))))


if __name__ == "__main__":
    main()
