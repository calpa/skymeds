"""SkyMeds 一分鐘影片的 4 首候選配樂（天、地、玄、黃），用 MML Studio 的方言寫，72 BPM、16 小節加 2 拍＝55.0 秒。
第 6 小節的起點（16.67 秒）剛好是影片「15 分鐘」的轉折，最後 5 拍是收尾卡。
用法（在 mml-studio 的 node 環境之外）：python3 video/music/make_songs.py → 寫出 video/music/*.json，並用 MML Studio 的解析器驗每一軌都是 55.0 秒
"""
import json
import re
import os
import subprocess

HERE = os.path.dirname(os.path.abspath(__file__))
PARSER = os.path.expanduser("~/Github/mml-studio/src/engine/mml-parser.ts")
T = "T72 "

# 天：C 大調，音樂盒、弦樂、豎琴；明亮、輕盈，沒有低鳴
TIAN_MEL = [
    "O5 V12 L4 E. R8 G. R8", "A. R8 G4 E8 F8", "E2 R2", "D. R8 E. R8", "F8 G8 A8 B8 C4. R8",
    "E8 G8 C4. R8 D8 E8", "F8 E8 D4 C8 D8 E4", "G8 A8 B4 C4. R8", "D8 C8 B8 A8 G4 R4",
    "E8 G8 C4. R8 D8 E8", "F8 E8 D4 C8 D8 E4", "A8 B8 C2 R4", "D8 E8 D8 C8 G2",
    "E8 F8 G8 A8 B4 G4", "A8 G8 F8 E8 D4 F4", "C1& C4 R4",
]
C_HARP = "O3 C E G O4 C E G O5 C O4 G"
G_HARP = "O3 G B O4 D G D B O3 B O4 D"
AM_HARP = "O3 A O4 C E A E C E C"
F_HARP = "O3 F A O4 C F C A O3 A O4 C"
TIAN_HARP = [
    "O4 V9 L4 C E G2", "O3 A O4 C E2", "L8 " + F_HARP, G_HARP, G_HARP, C_HARP, G_HARP, AM_HARP, F_HARP,
    C_HARP, G_HARP, F_HARP, G_HARP, AM_HARP, G_HARP, "O4 L1 C1& C4 R4",
]
TIAN_STR = "O4 V8 L1 R1 R1 O3 A1 B1 B1 O4 C1 D1 C1 O3 A1 O4 C1 D1 O3 A1 B1 O4 C1 D1 C1& C4 R4"

# 地：G 大調，長笛、尼龍弦吉他、大提琴；溫暖、有人味
DI_MEL = [
    "O5 V11 L2 D R", "L4 O4 B A O5 D2", "L4 G F# E D", "L4 E F# D2", "L8 O4 D E F# G A B O5 D R",
    "L4 B8 A8 G4 B4 D4", "L4 E D O4 B2", "L8 O4 B A B O5 D E D O4 B A", "L4 O4 A G2 R4",
    "L8 O5 D8 E8 D4 B4 G4", "L4 E C E2", "L4 F# D F# A", "L4 B4. D8 G2",
    "L8 O4 B A B O5 D E F# G A", "L4 F# E D2", "L1 G1& G4 R4",
]
G_GTR = "O3 G B O4 D G D O3 B D B"
EM_GTR = "O3 E G B O4 E B O3 G B G"
C_GTR = "O2 C O3 E G O4 C O3 G E G E"
D_GTR = "O3 D F# A O4 D A O3 F# A F#"
DI_GTR = [
    "O3 V10 L8 " + G_GTR, EM_GTR, C_GTR, D_GTR, D_GTR, G_GTR, D_GTR, EM_GTR, C_GTR,
    G_GTR, C_GTR, D_GTR, G_GTR, EM_GTR, "O2 C O3 E G O4 C O3 D F# A O4 D", "O3 L1 G1& G4 R4",
]
DI_BASS = "O2 V9 L1 G E O3 C D D G D E C G C D G E C2 D2 O2 G1& G4 R4"

# 玄：D 小調收在 D 大調，顫音琴、暖色鋪底、音樂盒；稀疏、神祕，轉折之後才亮起來
DM_OST = "O4 D F A O5 D A O4 F A F"
BB_OST = "O3 B- O4 D F B- F D F D"
F_OST = "O3 F A O4 C F C A C A"
C_OST = "O3 C E O4 G C G E G E"
A_OST = "O3 A C# O4 E A E C# E C#"
XUAN_VIB = [
    "O5 V12 L2 A R", "L4 F E D2", "L2 F R", "L4 E C E2", "L4 C#2 D2",
    "L8 D8 E8 F4 A4 F4", "L4 E D C#2", "L8 F8 G8 A4 F4 D4", "L4 E F E2",
    "L8 A8 G8 F4 E4 D4", "L4 C# E A2", "L8 A8 B-8 A4 G4 F4", "L4 E C# D2",
    "L4 F8 G8 A4 F4 D4", "L4 E F# G2", "L1 F#1& F#4 R4",
]
XUAN_PAD = "O3 V7 L1 R1 R1 F O2 C O3 A D C B- C D B- C D B- C D1& D4 R4"
XUAN_OST = [
    "O4 V9 L4 D F A2", "O3 L4 B- O4 D F2", "L8 " + BB_OST, F_OST, A_OST, "O3 D F A O4 D F A O5 D A",
    C_OST, BB_OST, C_OST, DM_OST, BB_OST, C_OST, DM_OST, BB_OST, C_OST, "O3 L1 D1& D4 R4",
]

# 黃：C 大調，法國號、弦樂、定音鼓加一記鈸；莊重、有氣勢
HUANG_HORN = [
    "O4 V12 L2 C R", "L4 G A G2", "L2 E R", "L4 F E D2", "L8 E F G A B4 G4",
    "L8 C C C C E4 G4", "L4 G2 F8 E8 D4", "L4 E4. D8 C2", "L4 D8 E8 F4 G2",
    "L8 C C C C E4 G4", "L4 A2 G8 F8 E4", "L4 F4. E8 D2", "L4 G2 E4 C4",
    "L8 A B O5 C D E4 C4", "L8 D C O4 B4 A4 B4", "O4 L1 C1& C4 R4",
]
HUANG_STR = "O4 V9 L1 R1 R1 E D D E D C C E C O3 B O4 E E D C1& C4 R4"
HUANG_TIMP = [
    "O2 V9 L1 R1", "R1", "L4 C R C R", "C R C R", "L8 C C C C G4 G4", "V15 N49 V10 C C C C C C C",
    "L2 G C", "L4 C R C R", "L1 F", "L8 C C C C C C C C", "L1 F", "L2 G C", "L1 C", "L4 C R C R", "L2 G G", "L1 C1& C4 R4",
]

SONGS = [
    {"id": "tian", "name": "天", "mood": "明亮輕盈：音樂盒、弦樂、豎琴，C 大調", "instruments": ["music_box", "string_ensemble_1", "orchestral_harp"], "tracks": [TIAN_MEL, TIAN_STR.split(" ") and [TIAN_STR], TIAN_HARP]},
    {"id": "di", "name": "地", "mood": "溫暖有人味：長笛、尼龍弦吉他、大提琴，G 大調", "instruments": ["flute", "cello", "acoustic_guitar_nylon"], "tracks": [DI_MEL, [DI_BASS], DI_GTR]},
    {"id": "xuan", "name": "玄", "mood": "稀疏神祕、轉折後轉亮：顫音琴、暖色鋪底、音樂盒，D 小調收在 D 大調", "instruments": ["vibraphone", "pad_2_warm", "music_box"], "tracks": [XUAN_VIB, [XUAN_PAD], XUAN_OST]},
    {"id": "huang", "name": "黃", "mood": "莊重有氣勢：法國號、弦樂、定音鼓，C 大調", "instruments": ["french_horn", "string_ensemble_1", "timpani"], "tracks": [HUANG_HORN, [HUANG_STR], HUANG_TIMP]},
]

CHECK = """
import { parseMml } from %s;
const mml = process.argv[1];
const notes = parseMml(mml);
const dur = notes.reduce((s, n) => s + n.duration, 0);
console.log(JSON.stringify({ seconds: Math.round(dur * 1000) / 1000, notes: notes.filter((n) => n.type === "note").length }));
""" % json.dumps(PARSER)



DYNAMICS = [0.6, 0.6, 0.8, 0.8, 0.8] + [1.0] * 10 + [0.9]
NOTE_TOKEN = re.compile(r"^[A-GR][#+\-]?\d*\.?&?$|^N\d+\.?$")


def with_dynamics(bars: list[str]) -> str:
    """把音量指令放到每一小節的前面。旋律與琶音的軌是一串小節；全音符的軌是一個字串，每個音符就是一小節。"""
    first = bars[0].split()
    base = next(int(t[1:]) for t in first if t.startswith("V") and t[1:].isdigit())
    if len(bars) == 1:
        groups, cur = [], []
        for t in first:
            if t.startswith("V") and t[1:].isdigit():
                continue
            cur.append(t)
            if NOTE_TOKEN.match(t):
                groups.append(" ".join(cur))
                cur = []
        if cur:
            groups.append(" ".join(cur))
    else:
        groups = [" ".join(t for t in first if not (t.startswith("V") and t[1:].isdigit()))] + bars[1:]
    out = []
    for i, g in enumerate(groups):
        v = max(1, min(15, round(base * DYNAMICS[min(i, len(DYNAMICS) - 1)])))
        out.append(f"V{v} {g}")
    return " ".join(out)


def main() -> None:
    for song in SONGS:
        # 每小節的音量比例：問題段小聲，轉折（第 6 小節）之後才全開；收尾稍微收。
        # 速度寫在每一軌的開頭：解析器的 tempo 是每一軌自己的狀態，預設 120
        tracks = [T + with_dynamics(bars) for bars in song["tracks"]]
        for i, code in enumerate(tracks):
            out = subprocess.run(["node", "--no-warnings", "--input-type=module", "-e", CHECK, code], capture_output=True, text=True)
            if out.returncode != 0:
                raise SystemExit(f"{song['name']} 第 {i + 1} 軌解析失敗：{out.stderr[:300]}")
            info = json.loads(out.stdout.strip().splitlines()[-1])
            flag = "OK" if abs(info["seconds"] - 55.0) < 0.01 else "長度不對"
            print(f"{song['name']}（{song['instruments'][i]}）：{info['seconds']} 秒、{info['notes']} 個音，{flag}")
        data = {"name": f"SkyMeds 候選配樂・{song['name']}", "icon": "🎬", "category": "候選", "origin": "generated", "mood": song["mood"], "instruments": song["instruments"], "tracks": tracks}
        path = os.path.join(HERE, f"{song['id']}.json")
        with open(path, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=1)
    print("寫出：" + "、".join(f"{s['id']}.json" for s in SONGS))


if __name__ == "__main__":
    main()
