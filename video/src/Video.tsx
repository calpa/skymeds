import { Composition } from "remotion";
import { FPS, buildScenes, totalOf } from "./script";
import { SkyMeds, type SkyMedsProps } from "./SkyMeds";

/** 影片長度跟著語言走：兩種語言的旁白一樣長時都是 55 秒，英文或普通話念得慢就自動變長（上限 60 秒，TTS 腳本會擋） */
export const SkyMedsVideo = () => (
  <Composition
    id="SkyMeds"
    component={SkyMeds}
    defaultProps={{ lang: "zh" } satisfies SkyMedsProps}
    calculateMetadata={({ props }: { props: SkyMedsProps }) => ({ durationInFrames: Math.ceil(totalOf(buildScenes(props.lang ?? "zh")) * FPS) })}
    durationInFrames={3303}
    fps={FPS}
    width={1920}
    height={1080}
  />
);
