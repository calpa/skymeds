# SkyMeds 給 agent 的工作規則

本檔是所有 AI agent 在這個 repo 工作的最高指令。專案說明在 `README.md`。

## 這是什麼

「藥到家・跨越山海」：以長者醫療可達性為核心的 AI 空間決策原型，參加空間數據共享平台大獎 2026 組別四。Vue 3 加 MapLibre 的前端、Hono 的 Worker（Workers AI 工具呼叫）、純 TypeScript 的引擎。比賽的評分與期限在 `docs/competition.md`。

## 鐵律

1. **只用公開資料，不碰任何個人資料**。人口是統計區層級的普查數字，沒有病人、訂單或病歷。
2. **人口分布是潛在需求的代理指標**，任何地方都要這樣寫，不可以寫成實際訂單或實際需求。
3. **每一個假設都要標示，並寫明依據**：放在 `shared/engine/assumptions.ts`，附來源與「已核對／待核對」。會寫進產品或文件的數字，要用可引用的第一手來源（官方新聞公報、營辦商班次表），查不到就寫「待核對」。
4. **AI 不算帳**。模型只挑代碼；座標、距離、時間、人口數字一律由 `shared/engine` 計算。方案產生後必須經過 `validatePlan`，驗證結果要顯示給使用者看。
5. **航線不是批准的飛行航線**。介面、文件、報告都要寫明是規劃用的估計；示意禁飛區不是民航處的正式界線。
6. **測試用真實的公開資料**（`public/data/`），斷言對得上官方公布的數字（人口總數、政府案例的 18 分鐘）。
7. **回覆、註解、文件、commit 內文用繁體中文與盤古之白**；commit 標題用英文 Conventional Commits；commit 作者一律 `Calpa Liu <19569045+calpa@users.noreply.github.com>`，不加其他人的 Co-authored-by（2026-12-04 站長：這個 repo 以 calpa 的名義發表）。
8. **改動一律開分支、開 PR 給 Devin 審，合併後才部署**（2026-12-01 站長指示）：PR 加 `Devin-Review-Please` 標籤，🔴 修、🟡 修或回覆說明、🔍 回覆取捨；每一則主留言都有回覆並標記 Resolved 才合併。不直推 `main`。
9. **圖像一律 Codex 生成**（App 圖示、插畫、頭像、標記），提示詞留在 `design/prompts/`，切好的檔放 `public/brand/`；原始大圖（`design/raw/`）不入庫。介面圖示用 Lucide、動畫用 anime.js。

## 指令

```bash
npm run data      # 重新下載並整理資料（原始檔快取在 .cache/，不入庫）
npm run check     # vue-tsc --noEmit
npm test          # vitest
npm run build
npx cf deploy     # 部署到 skymeds.calpa.me（舊的 skymeds-hk.calpa.me 也綁著）與 workers.dev；本機沒有任何祕密檔。合併之後才部署
```

型別檢查、vitest、vue-tsc、cf 在 agent 內建的 shell 常常吃掉輸出：一律重導到 log 再讀檔，`|| true` 防止中途中止。

## 地雷（全部實證）

1. **CSDI 的下載端點**：`https://portal.csdi.gov.hk/csdi-webpage/file-api?dataset_id=<id>&format=geojson&layer_name=<圖層名>`；ISO 設定檔在 `…/csdi-webpage/metadata/<id>`（XML，裡面有 ArcGIS、WFS、GML、GeoJSON 的網址）。人口普查的小合併組（SSUG）只有總人口，年齡結構在「小規劃統計區小合併組」（STPUG）那一份。
2. **Overpass**：overpass-api.de 對這裡的請求回 406、kumi 連不上，`https://maps.mail.ru/osm/tools/overpass/api/interpreter` 可用。`out geom` 的節點是 `{ lat, lon }` 物件，範圍外的節點沒有座標，要在斷點處切開。
3. **小合併組的界線連海面和附近的島一起畫**（南丫島跟蒲台同一組、坪洲是一個多部件多邊形）。面心會掉到海上或小島上，代表點要取「落在陸地上、離海岸最遠的網格點」（`representativePoint`）。
4. **「隔海」要看道路，不是看島**：青衣、鴨脷洲、馬灣、大嶼山、赤鱲角都有橋或隧道與主要陸地相連（`road` 屬性），這些社區取藥不用過海。配送據點不可以挑在目標所在的島上。
5. **GeoJSON 的環要頭尾相接**。去掉重複的結尾點會讓面心與地點判定整個出錯。
6. **地標座標不要憑記憶**。用 Nominatim 查（`search?format=jsonv2&q=<地名> 香港`），坪洲就曾經記錯緯度半度。
7. **A* 的搜尋範圍**：繞遠路時第一輪的範圍可能不夠，試失敗要把範圍放大一倍再試。鯉魚門窄，150 公尺淨空加膨脹後是封死的。
8. **hashline 的 PUT 遇到沒顯示過的行會整筆退回**，照原樣重送一次就會成功；一次批次的行號要先用 read 看過。
9. **Vite 開發伺服器的 MapLibre worker 在 WebKit（Safari 引擎）載不起來**（`Worker failed to load`，整張地圖只剩海面色），Chromium 卻正常。站長用的是 iPhone Safari，所以 UI 驗收一律看正式建置：`npm run build` 之後把 `.cloudflare/output/v1/workers/default/assets/` 用 `python3 -m http.server` 送出來，在 WebKit 分頁截圖。
10. **`maxBounds` 會把可視範圍鎖在邊界內**：手機直向要看到全港，必須能縮到第 8.5 級，邊界與資料範圍都要夠大（所以有 `land-far.geojson` 與北邊一整條土色）。`fitBounds` 的留白要等底部面板量好高度再算：地圖 `load` 之後呼叫 `fitAll()`，不要靠建構時的 `bounds`。
11. **agent 內建 shell 的 `CI=true`**：不要用 `process.env.CI` 決定開發行為（AI 綁定會連不到正式服務）。vitest 不載入 Cloudflare 外掛（`vite.config.ts` 用 `process.env.VITEST` 判斷），CI 本來就不需要憑證。
12. **背景分頁的 `requestAnimationFrame` 不跑**：截圖前 `page.bringToFront()`，否則地圖畫面停在舊的一格，看起來像相機沒動。
13. **幾萬個座標點的資料放進 Vue 的 `reactive()` 會慢一百倍**：引擎的 `GeoWorld` 用 `markRaw` 存。
14. **hashline 的 PUT 範圍要剛好蓋住要換掉的行**：多包一行會吃掉下一行的開頭，少包一行會留下舊的尾巴。行號只看緊接前一次 read 的顯示，不要用 grep 的結果推算。
15. **MapLibre 6 的 `Marker` 要先 `setLngLat` 再 `addTo`**：還沒有位置就加進地圖，元素會掛進畫面、`addTo` 在內部出錯（`Cannot read properties of undefined (reading 'lng')`），變數沒有接到物件、永遠移不掉。更麻煩的是它掛著的 `move` 監聽會在每一次鏡頭移動時丟例外，把 `fitBounds`、`flyTo` 整個打斷，看起來像「鏡頭不動」，很容易查錯方向（2026-12-01 我就把它錯記成 `fitBounds` 疊在飛行動畫上）。
16. **面板全開時鏡頭的留白比畫面還高，`fitBounds` 會出錯、鏡頭原地不動**：留白要夾到至少留 160 像素給地圖（`MapCanvas.vue` 的 `padding()`）。同一輪連續兩間據點的鏡頭要求另外用 `setTimeout` 收在一起、飛之前 `map.stop()`，那是預防，不是這個錯誤的原因。
17. **`line-gradient` 要在 GeoJSON 來源上開 `lineMetrics: true`**（`addSource("plan", { type: "geojson", data, lineMetrics: true })`），MapLibre 6 才會算每一條線畫到哪裡；layout 已經沒有 `line-metrics` 這個鍵。
18. **`cloudflare.config.ts` 的自訂網域寫在 `worker.domains`**（`domains: ["skymeds.calpa.me", "skymeds-hk.calpa.me"]`）。`routes` 與 `custom_domain` 是舊的 Wrangler 設定，在這裡會回 `Unrecognized key`。
19. **工具寫檔之後 Vite 的模組快取不會更新**：開發伺服器可能一直跑舊的元件（加的 log 完全沒出現、行為跟程式碼對不上）。重開 `npm run dev -- --force`。
20. **`@cloudflare/workers-types` 會跟 DOM 的型別打架**：`toLocaleDateString` 的 `month` 只接受 `"numeric"`（不收 `"long"`）、`Element.append()` 的多參數版本會被 Workers 的 `append` 蓋掉（用 `appendChild`）。這類衝突出現時改用 DOM 與 Workers 都有的寫法。
21. **面板裡的 `v-model` 初值要在元件的 setup 給**：`app.draftPrompt` 沒有預先帶範例時，「開始規劃」會是反白的，第一次打開的人不知道要打什麼。
22. **Codex 被 macOS 的 Gatekeeper 擋住**（`codex --version` 連字都不出、kernel log 有 `ASP: Security policy would not allow process`）：把 `/opt/homebrew/Caskroom/codex/<版本>/bin/codex` 複製成同目錄的 `codex.real`，原名換成指向它的 symlink；codex 升級之後要重做。
23. **影片渲染只能用 `npm run render`（`video/scripts/render-guard.sh`）**：這台機器只有 8 GB，2026-12-02 20:27 渲染把記憶體榨乾（壓縮器 5.5 GB、swap 見底），看門狗 90 秒沒回報，整台機器 panic 重開機。守衛會先確認沒有別的渲染在跑、可用記憶體至少 1 GB，再用並行度 1 渲染，結束時清掉 headless Chrome；`remotion.config.ts` 也把並行度固定為 1。渲染期間不要同時跑 `npm install`、`vitest` 或第二個渲染。
24. **影片有兩種語言，每一句字都從 `video/src/content.ts` 來**（2026-12-04）：旁白、字幕、眉標、主標、畫面上的標籤分成 `zh`（普通話）與 `en`（英文），`SceneView` 與 `cine` 用 `useCopy()` 拿字，不可以再把中文字寫死在元件裡（`grep -n "[一-鿿]" video/src/SceneView.tsx` 只准出現在註解）。場景的長度依該語言實際的旁白排（`buildScenes(lang)` 讀 `src/timing.<lang>.json`，再留 `GAP`、至少 `MIN` 秒給畫面演完），不要在 `script.ts` 寫死 from、to。旁白：`npm run tts -- --lang <zh|en> [--provider elevenlabs --voice <id>]`（沒有金鑰用 `--provider edge` 出草稿），音檔在 `public/voice/<lang>/`，總長超過 59.5 秒會擋下來；挑聲音用 `npx tsx scripts/voices.mjs`。渲染：`npm run render -- output/x.mp4 --props='{"lang":"en"}'`。英文比中文長：主標超過 16 個字元用 52px、超過 40 用 48px，地圖標籤太長會撞到隔壁的標籤（`length > 12` 時挪位置），每改一次文字都要抽英文版的定格看過（`npx remotion still SkyMeds out.jpg --frame=N --props='{"lang":"en"}'`）。Kokoro 的普通話（`zf_xiaoxiao`）有中國腔、多音字唸錯（長者、中風、重算），2026-12-04 站長的朋友聽出來之後換成 ElevenLabs，`scripts/modal_tts.py` 已刪。
25. **旁白的三個實證（2026-12-04 定案：普通話 Sarah、英文 Matilda）**：(1) 站長的 ElevenLabs 是 Free 方案，API 不能用聲音庫的聲音（`/v1/text-to-speech/<聲音庫的 id>` 回 402 `paid_plan_required`），40 多個台灣腔的聲音一個都用不了，只能用工作區的內建聲音；CLI 的 OAuth 憑證也不能替他開金鑰（`service-accounts create` 回 403），金鑰由他在儀表板開、自己寫進 `~/.secrets/elevenlabs-onboard.env`。(2) 多音字用 `video/src/content.ts` 的 `SPOKEN` 換成只有一種讀法的同音字，只改送給合成器的字：內建聲音七個都把「坪洲」唸成 qing zhou（站長聽出來的），寫成「平州」；「重算」寫成「重新算」。`<phoneme alphabet="yaqin-pinyin">` 會讓那個字直接消失，不要用。回聽（whisper）抓得到唸錯的字，但分不出同音的字：「中風」zhòng fēng 被寫成「重風」其實是唸對了，我以為唸錯、改成「鐘風」反而變成 zhōng fēng（2026-12-04 站長的朋友聽出來），已改回原文；回聽也聽不出聲調，同一句拆短了結果還會變，最後是站長的耳朵算數。(3) ElevenLabs 沒有語速參數，內建聲音比 edge 的草稿慢：`npm run tts -- --tempo 1.17` 用 `atempo` 加快（不變調），原始 mp3 快取在 `video/output/tts-cache/`，換語速不重新合成。一句一句合成會換人（八句裡兩句變成別人，站長一聽就發現）：`--whole` 整篇一次合成，用每個字的時間戳切回八段，切點取兩句之間最安靜的 40 毫秒（照時間戳往前 0.06 秒切會切掉半個字），`--f0 200:300` 檢查每一段的音高。定案：普通話 Sarah 不加快（56.47 秒），英文版取消（站長只要普通話）。音樂床 0.2、旁白 0.5（站長的朋友說叮鈴聲存在感太強、整體可以減半），琶音的泛音收小。edge-tts 的草稿站長說不行，不要再送。
26. **一打開先給一個大的輸入框，不要先給地圖**（2026-12-04 站長，兩次：「載入地圖，對用戶來說真的看不懂」「大家真的覺得需要輸入一些文字才可以，沒有文字輸入的話，大家就理解不了什麼是 AI」）：`AskScreen`（`src/features/ask/`）像 ChatGPT：一個大輸入框、三條一按就問的建議問題、提示詞的範例（按一下帶進輸入框）；「使用我現在的位置」與「選擇地區」（香港島／九龍／新界 → 十八區）留著，收成次要入口。一句話只提到一個地方（`singlePlaceIn()`：島、區名與簡稱、九龍這種整片陸地；`majorPlaceIn()`：中環這種主要地名）就當作選了那個地方，答案卡（`AnswerHero`）才講得出「你在哪裡」；其餘整句交給代理。新的問題會打斷還在跑的上一輪（`runToken`、`AbortController`），晚到的結果一律丟掉：2026-12-04 還沒打斷的時候，上一輪的結果會蓋到下一個畫面上。選好才進 `PlanView`（`src/features/plan/`），答案卡先講、地圖在旁邊。`PlanView` 與 `MapCanvas` 都用 `defineAsyncComponent`，進到有地圖的畫面才下載 MapLibre。狀態在 `stores/app.ts`：`app.where`（你在哪裡）、`app.module`（ask 之後才有 plan），網址跟著走（`?place=`、`?q=`、`?view=`，影片擷取與分享連結都靠它）。坪洲以外的島（長洲）也直接規劃：出入靠渡輪的地方，專科藥物一樣要過海。
27. **定位的座標只留在本機**：`useMyLocation()` 把座標換成地區、陸地與地名（`shared/engine/locate.ts` 的 `locate()`）才放進 `app.where`，送給代理的只有 `promptForPlace()` 組出的一句話；座標不寫進網址、不送出去。界線簡化之後兩區之間有一條幾十公尺的縫，`districtAt()` 會把縫裡的點算給 1 公里內最近的區，站在區界上的人才不會被說成「不在香港」。
28. **小合併組的界線跟區界不重合，不要拿它合計各區的人口**：2026-12-04 試過依代表點、也試過依面積把小合併組歸區，荃灣、葵青、灣仔、離島都差一到三成（小合併組會橫跨兩區）。區的摘要（`describeDistrict()`）只列位置落在區界內的服務點與醫院；要各區的人口就另抓「區議會分區統計數字」那一份資料。
29. **CSDI 的圖層名在 metadata XML 裡**：民政事務總署的地方行政區分界 `had_rcd_1634523272907_75218` 的 `layer_name` 是 `DCD`，屬性是 `AREA_CODE`、`NAME_TC`、`NAME_EN`、`REGION`（HK、KLN、NT），依 `AREA_ID` 排就是政府的慣用順序。`npx tsx scripts/data/build.ts --only=districts` 只重建這一份：完整跑一次要好幾分鐘，而且上游資料變了會動到已經印進計畫書的數字。
30. **hashline 的 tag 只能複製 read 的輸出，範圍要對著 read 的行號逐行數**：2026-12-04 我憑記憶填了兩次 tag（整筆退回），三次把範圍旁邊的行一起吃掉（`defineProps` 的 `}>();`、`MapCanvas` 的 engine import、`buildStpug` 的尾），全部到型別檢查或建置才報。多檔編輯任一檔失敗會整筆退回，改完要逐檔確認真的改到。
31. **開發伺服器加測試瀏覽器會讓可用記憶體掉到 70 MB**（2026-12-04 13:00 守衛警告：壓縮器 3.1 GB、swap 2.8 GB）：驗完一個畫面就 `o2ctl services stop <名稱>`、`browser.close`，不要讓開發伺服器開著去做別的事；開建置、擷取或渲染之前先看 `vm_stat` 的 `Pages free`（一頁 16384 bytes）。
32. **一句話怎麼走由引擎決定（`shared/engine/locate.ts` 的 `askTarget()`），整片的區域名與醫院名要先處理**（2026-12-04 上線後的審查抓到兩個）：(1) `majorPlaceIn()` 沒有排除整片的區域名，`world.places` 裡第 0 級的「香港」（座標在中環）會把「香港的長者取藥不便，請規劃配送。」「香港哪個島最需要送藥？」攔走，畫面變成「你在香港・中西區，這裡取藥不用過海」。現在 `REGION_NAMES`（香港、九龍、香港島、港島、新界、離島、大嶼山）與第 0 級不算；一句話提到兩個以上的地方（坪洲與南丫島、中環和北角）也交給代理。(2) 句子裡指名據點（「以長洲醫院為據點，送藥到坪洲」）仍套 `promptForPlace("坪洲")` 的示範句（瑪麗醫院）：現在句子裡有醫院名（`namesHospital()`）就照原句規劃（`goWhere(where, prompt)`）。認地名前先把醫院名遮掉（`maskHospitals()`：長洲醫院裡有「長洲」，不遮會被當成多提到一座島）。store 的 `whereFromPlace()` 只是引擎那一個的薄包裝，判斷一律寫在引擎、用 `tests/locate.test.ts` 測。
33. **影片要亮、每一幕都要有會動的元素，畫面上的數字由測試守**（2026-12-04 站長：「畫面偏暗，其實這個是充滿光明的一個道路」「說故事的技巧其實不太充足」「一支影片每 3 到 5 秒截一張圖，全部看過」）：第六版「晨光」拿掉寬銀幕黑邊、調色與暗角（`video/src/cine.tsx` 的 `LightCanvas`、`PhotoCanvas`；字用深墨綠，重點用醫療綠、朝陽金、珊瑚紅），故事照站長的信、望、愛走三段，結尾從「下一步接上物聯網」換成算出三座島一年省下的時間（6,306 × 12 × 39.5 ÷ 60 ≈ 49,817 小時；「每人每月取一次藥」是示範情境的假設，畫面與字幕都標明）。審片用 `cd video && npx tsx scripts/stills.ts --at 0,7.5,13.7`（一次 bundle 出多張定格，沒給 `--at` 就每一段挑三個時間點），一張一張看過再渲染；`tests/film.test.ts` 守畫面上的每個數字（三座島的長者人數對 `islandPlaces()`、省下的小時、候選據點、8 個資料集的筆數對 `public/data/`、總長不超過 59.5 秒）。音樂床跟著時間軸：`gen_bed.py` 的 `BPM`、`TURN`、`PROGRESSION` 是照 `timing.zh.json` 排的（一小節 3.03 秒，「信」的 15.16 秒那一記落在 D 大調），換了旁白的長度就要重生 `bed.wav`（58 秒；舊的只有 55 秒，最後 3 秒沒有音樂）。版面的四個實證：(1) 大數字帶單位放不進卡片（「1,102 位長者」在 360 寬的卡片裡滿出來，把卡片中間的「＋」蓋掉），數字與單位分兩行或用 flex 對齊基線；(2) 絕對定位的兩個 `Stat` 的高度是數字加色線加說明（96px 的數字約 156 高），間距要比它大；(3) 插畫上壓字要墊一片奶油白（`Title` 的 `halo`），小字的眉標壓在白色建築上看不到；整張淡回奶油白（`SoftFloor`）會把插畫的主體一起淡掉；(4) 插畫自帶紅色的虛線航線（醫院 → 無人機 → 島），再畫一條同色的虛線會被看成同一條：問題段改用一個走兩圈的時鐘表示「來回 2 小時」。
34. **影片一次只有一個變動點，鏡頭在 4K 的插畫上移動，正式站的實際操作用錄影加截圖**（2026-12-04 站長看過第六版：「一個畫面同時非常多的變動，比較分散注意力」「期待左邊出來有東西，右邊已經跑出來」「數字跟卡片之間沒有 margin」「輸入可以用線上環境真的做錄像，而不是模擬」「結果還沒跑出來，右邊已經找好了路線」「一張圖片很大，將局部聚焦，在不同的地方畫來畫去」「影片第一個字坪洲，從地點出發比較生硬」）。第七版的做法與實證：(1) 每一幕照說話的順序，一次只讓一個東西動：`Title` 有 `still`（畫面上已經有東西在動，標題不做進場）與 `at`（等別的動完了才輪到它）；鏡頭在動的時候不出現新的字。(2) 文字疊在文字上不會互相遮住（說明卡的三句話曾經疊成一行沒人看得懂的字），前一句要自己淡出。(3) 鏡頭是 `cine.tsx` 的 `Camera`（關鍵格：第幾格、圖上的焦點、倍率，緩入緩出、不露出圖外）；來源圖要 3840×2160（codex 在提示詞寫 3840x2160 就給 4K；1920 的圖推近就糊），推近要朝著旁白在講的東西，先給人物的臉、再順著視線搖過去。(4) 正式站的錄影：omp 瀏覽工具的 `recordStart` 錄下來的是視窗的 CSS 像素（1920×1080），`emulate` 的 `scale: 2` 只影響截圖、不影響錄影，所以寬的畫面用錄影（`public/rec/run.mp4`，`<OffthreadVideo>` 的 `startFrom` 是秒數乘上 composition 的 fps），停著推近的畫面用 3840×2160 的截圖；`page.focus` 加 `keyboard.type` 打字，Enter 之後約 18 秒答案才出現，影片在答案出現之前不給看結果。(5) 插畫的質感：手繪可以，油畫的厚塗與顆粒不要（提示詞寫明「不要油畫厚塗、筆觸、畫布紋、紙張顆粒、雜訊」），同一個故事用同一位婆婆，提示詞在 `design/prompts/film-illustrations-2026-12-04.txt`。(6) `codex exec` 會讀標準輸入：放在 `while read` 迴圈裡要加 `< /dev/null`，不然它把工作清單的下一行吃掉，只產出第一張；4K 的圖第一次寫檔會撞到 `Argument list too long`，codex 自己會改成分段寫入（一張約 4 分鐘）。(7) 開場不要從地點開始：查過的說法是從行動的中間開始（in medias res），第一句改成「七種藥，一天都不能停。」，字數一樣、總長不變；換了旁白就整篇重錄（`--whole`），`gen_bed.py` 的 `TURN`、`BPM` 現在從 `timing.zh.json` 算。(8) `scripts/stills.ts` 開頭有跟 `render-guard.sh` 同樣的兩個檢查（已經有渲染在跑、可用記憶體不到 1 GB 就退出）；`magick montage -tile 3x3` 把定格拼成九宮格，一次看九張。
