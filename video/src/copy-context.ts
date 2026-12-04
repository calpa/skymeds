// 影片的字由 SkyMeds 依 lang 放進 context，SceneView 與 cine 用 useCopy() 拿。
// 跟 content.ts 分開放：content.ts 只有資料，根目錄的型別檢查與 tests/film.test.ts 都會讀它，不該因此需要 react
// （2026-12-04 PR #34 的 CI 就是這樣紅的：根目錄沒有裝 video 的相依）。
import { createContext, useContext } from "react";
import { COPY, type Copy } from "./content";

const CopyContext = createContext<Copy>(COPY.zh);

/** 整部影片共用一份字（由 SkyMeds 依 lang 提供） */
export const CopyProvider = CopyContext.Provider;
export const useCopy = (): Copy => useContext(CopyContext);
