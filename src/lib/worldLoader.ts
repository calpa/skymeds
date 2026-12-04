// 下載公開的空間數據並整理成引擎用的世界資料。主執行緒與背景執行緒共用這一段。
import { buildWorld } from "../../shared/engine";
import type { GeoWorld } from "../../shared/engine";
import type { DataMeta } from "../../shared/types";
import type { FeatureCollection, MultiPolygon, Point, Polygon } from "geojson";

export async function fetchWorld(): Promise<GeoWorld> {
  const get = async <T>(name: string): Promise<T> => {
    const res = await fetch(`/data/${name}`);
    if (!res.ok) throw new Error(`/data/${name} 回 ${res.status}`);
    return (await res.json()) as T;
  };
  const [stpug, hospitals, land, meta, places, servicePoints] = await Promise.all([
    get<FeatureCollection<Polygon | MultiPolygon, Record<string, number | string>>>("stpug.geojson"),
    get<FeatureCollection<{ type: "Point"; coordinates: [number, number] }, Record<string, string | number>>>("hospitals.geojson"),
    get<FeatureCollection<Polygon, Record<string, unknown>>>("land.geojson"),
    get<DataMeta>("meta.json"),
    get<FeatureCollection<Point, Record<string, string | number>>>("places.geojson"),
    get<FeatureCollection<Point, Record<string, string | number>>>("service-points.geojson"),
  ]);
  return buildWorld(stpug, hospitals, land, meta, places, servicePoints);
}
