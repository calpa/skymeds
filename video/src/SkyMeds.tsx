// 主時間軸：八個場景依序進場，每個場景的旁白用 <Audio> 對齊開始時間；背景音床（scripts/gen_bed.py）從頭鋪到尾。
// lang 決定語言：普通話（zh，預設）或英文（en）。旁白的音檔在 public/voice/<lang>/。
import type { FC } from "react";
import { AbsoluteFill, Audio, Series, staticFile } from "remotion";
import { COPY, type Lang } from "./content";
import { CopyProvider } from "./copy-context";
import { SceneView } from "./SceneView";
import { FPS, buildScenes } from "./script";

export type SkyMedsProps = { lang?: Lang };

export const SkyMeds: FC<SkyMedsProps> = ({ lang = "zh" }) => {
  const scenes = buildScenes(lang);
  return (
    <CopyProvider value={COPY[lang]}>
      <AbsoluteFill style={{ background: "#FFF8EE" }}>
        {/* 音量（2026-12-04 站長的朋友：背景的叮鈴聲存在感太強、整體可以再減半）：音樂床 0.2、旁白 0.5（線性振幅） */}
        <Audio src={staticFile("audio/bed.wav")} volume={0.2} />
        <Series>
          {scenes.map((scene) => (
            <Series.Sequence key={scene.id} durationInFrames={Math.round(scene.to * FPS) - Math.round(scene.from * FPS)}>
              <Audio src={staticFile(`voice/${lang}/${scene.id}.wav`)} volume={0.5} />
              <SceneView scene={scene} />
            </Series.Sequence>
          ))}
        </Series>
      </AbsoluteFill>
    </CopyProvider>
  );
};
