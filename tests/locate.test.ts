// 定位與地區的測試：用真實的公開資料（public/data）。十八區的數量與分組對得上民政事務總署的公布，
// 島上的長者人數對得上計畫書與影片印的數字。
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { FeatureCollection, MultiPolygon, Polygon } from "geojson";
import { askTarget, buildWorld, describeDistrict, districtAt, districtsOf, islandPlaces, landmassOf, locate, majorPlaceIn, namesHospital, placeLabel, placesOfDistrict, promptForPlace, singlePlaceIn } from "../shared/engine";
import type { District } from "../shared/types";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const json = <T>(name: string): T => JSON.parse(readFileSync(join(ROOT, "public", "data", name), "utf8"));

const world = buildWorld(json("stpug.geojson"), json("hospitals.geojson"), json("land.geojson"), json("meta.json"), json("places.geojson"), json("service-points.geojson"));
const districts: District[] = (json<FeatureCollection<Polygon | MultiPolygon, Omit<District, "geometry">>>("districts.geojson")).features.map((f) => ({ ...f.properties, geometry: f.geometry }));
const byName = (name: string): District => districts.find((d) => d.name === name)!;

describe("十八區（民政事務總署的地方行政區分界）", () => {
  it("18 區：香港島 4、九龍 5、新界 9", () => {
    expect(districts).toHaveLength(18);
    expect(districtsOf(districts, "HK")).toHaveLength(4);
    expect(districtsOf(districts, "KLN")).toHaveLength(5);
    expect(districtsOf(districts, "NT")).toHaveLength(9);
    expect(districtsOf(districts, "HK").map((d) => d.name)).toEqual(["中西區", "灣仔區", "東區", "南區"]);
  });

  it("座標落在哪一區；香港以外不算", () => {
    expect(districtAt(districts, [114.0443, 22.2859])?.name).toBe("離島區"); // 坪洲
    expect(districtAt(districts, [113.9404, 22.2871])?.name).toBe("離島區"); // 東涌
    expect(districtAt(districts, [114.1905, 22.3816])?.name).toBe("沙田區");
    expect(districtAt(districts, [114.1583, 22.2818])?.name).toBe("中西區"); // 中環
    expect(districtAt(districts, [114.0579, 22.5431])).toBeNull(); // 深圳
    expect(districtAt(districts, [113.5767, 22.2707])).toBeNull(); // 珠海
  });

  it("界線簡化後的縫裡也算給最近的區：兩區界線上的點一定找得到一區", () => {
    // 沿著沙田區的界線走一圈，每個頂點往外推一點都要落在某一區
    const shaTin = byName("沙田區");
    const rings = shaTin.geometry.type === "Polygon" ? [shaTin.geometry.coordinates[0]] : shaTin.geometry.coordinates.map((p) => p[0]);
    for (const ring of rings) {
      for (let i = 0; i < ring.length; i += 25) {
        const [lng, lat] = ring[i];
        expect(districtAt(districts, [lng + 0.00005, lat + 0.00005])).not.toBeNull();
      }
    }
  });
});

describe("定位", () => {
  it("坪洲：離島區、地名坪洲，最近的醫院要過海", () => {
    const found = locate(world, districts, [114.0443, 22.2859])!;
    expect(found.district.name).toBe("離島區");
    expect(found.place).toBe("坪洲");
    expect(found.landmass).toBe("坪洲");
    expect(found.community.nearestHospital.sameLandmass).toBe(false);
  });

  it("市區：所在地區與社區，社區有道路連到醫院", () => {
    const found = locate(world, districts, [114.1905, 22.3816])!; // 沙田市中心
    expect(found.district.name).toBe("沙田區");
    expect(found.community.roadConnected).toBe(true);
    expect(found.place).not.toBe("");
  });
});

describe("從地圖選地區", () => {
  it("離島區有四塊叫得出名字的陸地：坪洲、長洲、南丫島要過海或靠渡輪，大嶼山有道路", () => {
    const places = placesOfDistrict(world, byName("離島區"));
    expect(places.map((p) => p.landmass).sort()).toEqual(["大嶼山", "坪洲", "南丫島", "長洲"].sort());
    const byLand = Object.fromEntries(places.map((p) => [p.landmass, p]));
    expect(byLand["坪洲"]).toMatchObject({ acrossWater: 1, elderly: 1102, roadConnected: false });
    expect(byLand["南丫島"]).toMatchObject({ acrossWater: 1, elderly: 754 });
    expect(byLand["長洲"]).toMatchObject({ roadConnected: false });
    expect(byLand["大嶼山"]).toMatchObject({ roadConnected: true, acrossWater: 0 });
    expect(placesOfDistrict(world, byName("沙田區"))).toEqual([]);
  });

  it("全港靠渡輪出入的有人島，依長者人數排：長洲 4,450、坪洲 1,102、南丫島 754", () => {
    expect(islandPlaces(world).map((p) => [p.landmass, p.elderly])).toEqual([
      ["長洲", 4450],
      ["坪洲", 1102],
      ["南丫島", 754],
    ]);
  });

  it("一區的摘要：南區有瑪麗醫院、沒有隔海的社區；離島區有兩個", () => {
    const south = describeDistrict(world, byName("南區"));
    expect(south.hospitals.map((h) => h.nameTc)).toContain("瑪麗醫院");
    expect(south.acrossWater).toEqual([]);
    const islands = describeDistrict(world, byName("離島區"));
    expect(islands.acrossWater.map((c) => [c.displayName, c.elderly]).sort()).toEqual([
      ["南丫島", 754],
      ["坪洲", 1102],
    ].sort());
  });

  it("地名對應到一句需求：坪洲指明瑪麗醫院，其餘讓代理自己比較據點", () => {
    expect(promptForPlace("坪洲")).toBe("以瑪麗醫院為據點，送藥到坪洲。");
    expect(promptForPlace("南丫島")).toBe("改善南丫島長者的藥物配送服務，請分析適合的配送據點與配送方案。");
    expect(landmassOf("東涌")).toBe("大嶼山");
    expect(landmassOf("南區")).toBe("香港島");
    expect(landmassOf("火星")).toBeNull();
  });

  it("陸地的標籤：島用島名，大嶼山在後面列出三個地名", () => {
    const lantau = placesOfDistrict(world, byName("離島區")).find((p) => p.landmass === "大嶼山")!;
    expect(placeLabel(lantau)).toBe("大嶼山（梅窩・東涌・愉景灣等）");
    expect(placeLabel({ landmass: "坪洲", names: ["坪洲"], roadConnected: false, acrossWater: 1, elderly: 1102 })).toBe("坪洲");
    expect(placeLabel({ landmass: "南丫島", names: ["南丫島", "榕樹灣", "索罟灣", "模達灣"], roadConnected: false, acrossWater: 1, elderly: 754 })).toBe("南丫島");
  });
});

describe("一句話裡的地方（第一屏的輸入框）", () => {
  it("只提到一個地方：島、區名與簡稱、整片陸地", () => {
    expect(singlePlaceIn("我在坪洲，藥可以怎樣送到我手上？", districts)).toEqual({ place: "坪洲", landmass: "坪洲" });
    expect(singlePlaceIn("我在南丫島，哪間醫院當據點最好？", districts)).toEqual({ place: "南丫島", landmass: "南丫島" });
    expect(singlePlaceIn("以瑪麗醫院為據點，送藥到坪洲。", districts)).toEqual({ place: "坪洲", landmass: "坪洲" });
    expect(singlePlaceIn("我在東涌", districts)).toEqual({ place: "東涌", landmass: "大嶼山" });
    expect(singlePlaceIn("我在大埔，媽媽要長期食藥", districts)).toEqual({ place: "大埔區", landmass: "" });
    expect(singlePlaceIn("我在南區", districts)).toEqual({ place: "南區", landmass: "" });
    expect(singlePlaceIn("我在九龍，藥怎麼送？", districts)).toEqual({ place: "九龍", landmass: "" });
    // 「長沙」是大嶼山的海灘，「長沙灣」在深水埗：不能認成大嶼山
    expect(singlePlaceIn("我在長沙灣", districts)).toBeNull();
  });

  it("提到好幾個地方、或講的是整體的需求：交給代理", () => {
    expect(singlePlaceIn("坪洲與南丫島的長者取藥不便，請規劃配送。", districts)).toBeNull();
    expect(singlePlaceIn("離島的長者，哪個社區最值得先做？", districts)).toBeNull();
    expect(singlePlaceIn("我在離島，藥可以怎樣送到我手上？", districts)).toBeNull();
    expect(singlePlaceIn("今天天氣很好", districts)).toBeNull();
  });

  it("市區的主要地名：中環在中西區，有道路連到醫院", () => {
    const central = majorPlaceIn("我在中環，想知附近邊度有長者中心", world, districts)!;
    expect(central.place).toBe("中環");
    expect(central.district.name).toBe("中西區");
    expect(central.landmass).toBe("香港島");
    expect(majorPlaceIn("今天天氣很好", world, districts)).toBeNull();
  });

  it("整片的區域名不算選了地方：「香港的長者」「香港哪個島」都交給代理", () => {
    expect(majorPlaceIn("香港的長者取藥不便，請規劃配送。", world, districts)).toBeNull();
    expect(askTarget("香港的長者取藥不便，請規劃配送。", world, districts)).toEqual({ kind: "prompt" });
    expect(askTarget("香港哪個島最需要送藥？", world, districts)).toEqual({ kind: "prompt" });
  });

  it("一句話該怎麼走：一個地方就當作選了那裡，好幾個地方或整體的需求交給代理", () => {
    expect(askTarget("我在坪洲，藥可以怎樣送到我手上？", world, districts)).toEqual({ kind: "place", place: "坪洲", landmass: "坪洲", district: "離島區" });
    expect(askTarget("我在大埔，媽媽要長期食藥", world, districts)).toEqual({ kind: "place", place: "大埔區", landmass: "", district: "大埔區" });
    expect(askTarget("坪洲與南丫島的長者取藥不便，請規劃配送。", world, districts)).toEqual({ kind: "prompt" });
    expect(askTarget("中環和北角，哪裡有長者中心？", world, districts)).toEqual({ kind: "prompt" });
    expect(askTarget("今天天氣很好", world, districts)).toEqual({ kind: "prompt" });
  });

  it("句子裡寫了醫院：照使用者寫的規劃，不套示範句", () => {
    expect(namesHospital("以長洲醫院為據點，送藥到坪洲。", world)).toBe(true);
    expect(namesHospital("我在坪洲，藥可以怎樣送到我手上？", world)).toBe(false);
    expect(askTarget("以長洲醫院為據點，送藥到坪洲。", world, districts)).toMatchObject({ kind: "place", place: "坪洲" });
  });
});
