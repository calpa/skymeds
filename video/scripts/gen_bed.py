"""影片的背景音樂與音床（58 秒，跟著普通話版的時間軸）：小調的和絃鋪底、稀疏的琶音、前段的心跳；
「15 分鐘」（信）的轉折處一記低擊，和絃同時轉成 D 大調，之後琶音進來。
純程式合成（加法合成），沒有版權問題。需要 numpy：
用法（在 repo 根目錄）：uv run --with numpy python video/scripts/gen_bed.py → 寫出 video/public/audio/bed.wav（不入庫，可隨時重生）
"""
import json
import math
import os
import wave

import numpy as np

SR = 48000
DUR = 58.0
# 跟著普通話版的旁白排（src/timing.zh.json）：「信」（s03）的起點就是轉折；一小節的長度取「起點 ÷ 5 秒」，第 6 小節剛好落在「信」上
with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "src", "timing.zh.json"), encoding="utf-8") as _f:
    _T = json.load(_f)
TURN = round(_T["s01-problem"] + _T["s02-risk"], 2)  # 「15 分鐘」（信）的起點（秒）
HEART_UNTIL = TURN - 0.36
PEAK_DB = -6.0  # 正規化後的峰值；旁白平均在 −24 dB，音樂壓在下面
BPM = round(1200.0 / TURN, 2)  # 一小節 4 拍：TURN ÷ 5 秒（第七版是 2.92 秒、82.2 BPM；換了旁白的長度會跟著變）
BEAT = 60.0 / BPM
BAR = 4 * BEAT
PI2 = 2 * math.pi

# 二十小節的和絃：問題與為什麼要緊是小調（只有鋪底與心跳），「信」那一記落在 D 大調（由暗轉亮），琶音跟著進來，收尾停在 D 大調
PROGRESSION = [
    "Dm", "Dm", "Dm",  # 問題（0 到 8.6 秒）
    "Gm", "A",  # 為什麼要緊（8.6 到 14.6 秒；張力往上）
    "D",  # 信（14.6 秒那一記落在 D 大調上）
    "A", "D", "C", "D",  # 怎麼做到（18.0 到 28.0 秒）
    "F", "C",  # 空間數據共享平台（28.0 到 35.2 秒）
    "Gm", "A",  # 望（35.2 到 41.7 秒；張力再往上）
    "D", "Bb", "F",  # 愛（41.7 到 50.2 秒）
    "C", "D", "D",  # 收尾（50.2 秒到尾），停在 D 大調
]
NOTE = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "Bb": 10}
# 和絃的組成音（相對根音的半音數）：根音、三音、五音、高八度的根音
TONES = {"Dm": [0, 3, 7, 12], "Gm": [0, 3, 7, 12], "Bb": [0, 4, 7, 12], "F": [0, 4, 7, 12], "C": [0, 4, 7, 12], "A": [0, 4, 7, 12], "D": [0, 4, 7, 12]}
# 琶音的次序（和絃組成音的索引）：根音、五音、三音、高八度，一小節四個音
ARP = [0, 2, 1, 3]


def hz(name: str, octave: int) -> float:
    """音名加八度（A4 = 440 Hz）換成頻率"""
    return 440.0 * 2 ** ((NOTE[name] + 12 * (octave - 4) + 9) / 12.0)


def fade(n: int, attack: float, release: float) -> np.ndarray:
    """長度 n 的淡入淡出：attack 秒進、release 秒出"""
    e = np.ones(n)
    a, r = min(n, int(attack * SR)), min(n, int(release * SR))
    if a:
        e[:a] = np.linspace(0, 1, a) ** 1.5
    if r:
        e[-r:] *= np.linspace(1, 0, r) ** 1.2
    return e


def chord_pad(chord: str, start: float, end: float, level: float, out: np.ndarray) -> None:
    """和絃鋪底：根音在低音部，其餘的音在中音部；每個音三個泛音、左右各微微失諧，聽起來寬而不刺"""
    i0, i1 = int(start * SR), min(len(out), int(end * SR))
    t = np.arange(i1 - i0) / SR
    env = fade(i1 - i0, 1.4, 1.8)
    sig = np.zeros(i1 - i0)
    for k, semis in enumerate(TONES[chord]):
        f = hz(chord.rstrip("m"), 2 if k == 0 else 3) * 2 ** (semis / 12.0)
        for detune in (0.9975, 1.0025):
            fd = f * detune
            sig += 0.5 * np.sin(PI2 * fd * t) + 0.22 * np.sin(PI2 * 2 * fd * t) + 0.08 * np.sin(PI2 * 3 * fd * t)
    out[i0:i1] += level * env * sig


def pluck(freq: float, start: float, level: float, out: np.ndarray, decay: float = 0.8) -> None:
    """琶音的一個音：像音樂盒，泛音很快消失"""
    n = int(min(decay * 5, DUR - start) * SR)
    if n <= 0:
        return
    t = np.arange(n) / SR
    env = np.exp(-t / decay) * np.minimum(1.0, t / 0.004)
    # 2026-12-04 站長的朋友說琶音的叮鈴聲存在感太強：上面的泛音收小（原本是 0.45、0.2、0.08）
    sig = np.sin(PI2 * freq * t) + 0.28 * np.sin(PI2 * 2 * freq * t) + 0.07 * np.sin(PI2 * 3 * freq * t) + 0.02 * np.sin(PI2 * 4.01 * freq * t)
    i0 = int(start * SR)
    out[i0:i0 + n] += level * env * sig


def heart(out: np.ndarray) -> None:
    """心跳：0.9 秒一拍（咚、咚），只在問題與後果那一段"""
    t = np.arange(int(HEART_UNTIL * SR)) / SR
    p = t % 0.9
    q = (t - 0.24) % 0.9
    env = np.minimum(1.0, t / 1.5) * np.maximum(0.0, (HEART_UNTIL - t) / 1.5)
    thump = np.exp(-20 * p) * np.sin(PI2 * 50 * p) + 0.6 * np.exp(-20 * q) * np.sin(PI2 * 44 * q)
    out[: len(t)] += 0.16 * env * thump


def impact(out: np.ndarray) -> None:
    """轉折處的一記低擊"""
    n = int(min(3.0, DUR - TURN) * SR)
    u = np.arange(n) / SR
    i0 = int(TURN * SR)
    out[i0:i0 + n] += 0.32 * np.exp(-5 * u) * np.sin(PI2 * 38 * u)


def db(x: float) -> float:
    return 20 * math.log10(max(x, 1e-9))


def main() -> None:
    out_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public", "audio", "bed.wav")
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    n = int(SR * DUR)
    pad = np.zeros(n)
    lead = np.zeros(n)
    drums = np.zeros(n)

    # 1. 鋪底：問題段很輕，轉折之後厚一點，收尾再厚一些
    for i, chord in enumerate(PROGRESSION):
        level = 0.030 if i < 5 else 0.044 if i < 14 else 0.050
        chord_pad(chord, i * BAR, (i + 1) * BAR + 1.8, level, pad)

    # 2. 琶音：第 6 小節（轉折）開始到第 13 小節，答案那一段稍微大聲
    for i, chord in enumerate(PROGRESSION):
        if i < 5 or i >= 14:
            continue
        level = 0.019 if i < 9 else 0.024
        for j, beat in enumerate([0.0, 1.5, 2.0, 3.0]):
            f = hz(chord.rstrip("m"), 5) * 2 ** (TONES[chord][ARP[j]] / 12.0)
            pluck(f, i * BAR + beat * BEAT, level, lead)

    # 3. 心跳與低擊
    heart(drums)
    impact(drums)

    # 三個音點的平均移動把泛音收柔，整體淡入淡出，再正規化到指定的峰值
    mix = pad + lead + drums
    mix = (mix + np.roll(mix, 1) + np.roll(mix, 2)) / 3
    mix = (mix + np.roll(mix, 1) + np.roll(mix, 2)) / 3  # 再收一次，叮鈴聲更柔
    mix[: int(1.5 * SR)] *= np.linspace(0, 1, int(1.5 * SR))
    mix[-int(3.0 * SR):] *= np.linspace(1, 0, int(3.0 * SR))
    top = float(np.max(np.abs(mix))) or 1.0
    gain = 10 ** (PEAK_DB / 20) / top
    final = mix * gain
    print(f"峰值 {db(float(np.max(np.abs(final)))):.1f} dBFS｜平均 {db(float(np.sqrt(np.mean(final ** 2)))):.1f} dBFS｜"
          f"只有音樂的段落（20 秒起）{db(float(np.sqrt(np.mean(final[20 * SR:33 * SR] ** 2)))):.1f} dBFS｜"
          f"心跳段（0 到 14 秒）{db(float(np.sqrt(np.mean(final[:14 * SR] ** 2)))):.1f} dBFS｜正規化前的峰值 {db(top):.1f}")
    with wave.open(out_path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((np.clip(final, -1, 1) * 32767).astype("<i2").tobytes())
    print(f"寫出 {out_path}（{DUR:.0f} 秒）")


if __name__ == "__main__":
    main()
