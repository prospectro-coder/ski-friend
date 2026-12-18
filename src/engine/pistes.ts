import { apiUrl } from './apiOrigin';
import { haversineMeters, pointToPolylineMeters } from './geo';
import {
  loadCachedPistes,
  loadKrasnayaPolyanaBundle,
  saveCachedPistes,
  saveKrasnayaPolyanaBundle
} from './storage';
import type { KrasnayaPolyanaPayload, MapLayerMode, PisteFeature, ResortPreset } from '../types';

export const RESORT_PRESETS: ResortPreset[] = [
  {
    id: 'krasnaya-polyana',
    name: 'Курорт Красная Поляна',
    region: 'Эсто-Садок · Поляна 960 / 1460 / 2200',
    lat: 43.6575,
    lng: 40.2585,
    zoom: 14,
    peakAlt: 2375,
    baseAlt: 540
  },
  {
    id: 'roza-khutor',
    name: 'Роза Хутор',
    region: 'Эсто-Садок · Плато 1170 / Пик 2320',
    lat: 43.647,
    lng: 40.315,
    zoom: 14,
    peakAlt: 2320,
    baseAlt: 560
  },
  {
    id: 'gazprom-laura',
    name: 'Газпром Лаура',
    region: 'Эсто-Садок · Псехако 1440 / Пихтовый 1660',
    lat: 43.695,
    lng: 40.324,
    zoom: 14,
    peakAlt: 1660,
    baseAlt: 550
  },
  {
    id: 'gazprom-alpika',
    name: 'Газпром Альпика',
    region: 'Эсто-Садок · Альпика 550 / Приют Ветров 2256',
    lat: 43.655,
    lng: 40.289,
    zoom: 14,
    peakAlt: 2256,
    baseAlt: 550
  },
  {
    id: 'sheregesh',
    name: 'Шерегеш',
    region: 'Гора Зелёная, Кузбасс',
    lat: 52.948,
    lng: 87.951,
    zoom: 14,
    peakAlt: 1270,
    baseAlt: 670
  },
  {
    id: 'arkhyz',
    name: 'Архыз',
    region: 'Романтик / Северный склон',
    lat: 43.5445,
    lng: 41.1825,
    zoom: 14,
    peakAlt: 2840,
    baseAlt: 1650
  },
  {
    id: 'elbrus',
    name: 'Эльбрус',
    region: 'Азау — Гарабаши',
    lat: 43.2855,
    lng: 42.4685,
    zoom: 14,
    peakAlt: 3847,
    baseAlt: 2350
  },
  {
    id: 'zermatt',
    name: 'Церматт',
    region: 'Маттерхорн, Швейцария',
    lat: 46.0005,
    lng: 7.734,
    zoom: 13,
    peakAlt: 3883,
    baseAlt: 1620
  }
];

export function isInsideKrasnayaPolyanaCluster(lat: number, lng: number): boolean {
  return lat >= 43.58 && lat <= 43.75 && lng >= 40.18 && lng <= 40.39;
}

export function detectNearestResort(lat: number, lng: number): string {
  let closest: ResortPreset | null = null;
  let minD = Infinity;
  for (const r of RESORT_PRESETS) {
    const d = haversineMeters(lat, lng, r.lat, r.lng);
    if (d < minD) {
      minD = d;
      closest = r;
    }
  }
  if (closest && minD < 25000) {
    return closest.name;
  }
  return 'Горнолыжный склон';
}

export function detectNearestPiste(
  lat: number,
  lng: number,
  pistes: PisteFeature[],
  maxDistanceM = 85
): { feature: PisteFeature; distanceM: number } | null {
  let best: PisteFeature | null = null;
  let bestDist = maxDistanceM;

  const pad = 0.0014;
  for (const f of pistes) {
    if (
      lat < f.bbox[0] - pad ||
      lat > f.bbox[2] + pad ||
      lng < f.bbox[1] - pad * 1.6 ||
      lng > f.bbox[3] + pad * 1.6
    ) {
      continue;
    }
    const d = pointToPolylineMeters(lat, lng, f.coords);
    if (d < bestDist) {
      bestDist = d;
      best = f;
    }
  }

  return best ? { feature: best, distanceM: Math.round(bestDist) } : null;
}

/**
 * Loads complete Krasnaya Polyana / Esto-Sadok vector map + real-time official open/closed trail status
 * directly from our server API, with IndexedDB offline fallback.
 */
export async function fetchKrasnayaPolyanaLive(forceRefresh = false): Promise<KrasnayaPolyanaPayload | null> {
  try {
    const url = forceRefresh
      ? apiUrl('/api/resorts/krasnaya-polyana?refresh=1')
      : apiUrl('/api/resorts/krasnaya-polyana');
    const res = await fetch(url);
    if (res.ok) {
      const data = (await res.json()) as KrasnayaPolyanaPayload;
      if (data?.mapData?.pistes) {
        await saveKrasnayaPolyanaBundle(data);
        return data;
      }
    }
  } catch {
    // offline fallback below
  }
  return loadKrasnayaPolyanaBundle();
}

/**
 * Loads pistes & lifts for any ski resort outside Krasnaya Polyana via our backend Overpass proxy + IndexedDB cache.
 */
export async function loadExternalPistesAround(lat: number, lng: number): Promise<PisteFeature[]> {
  if (isInsideKrasnayaPolyanaCluster(lat, lng)) return [];

  const cellKey = `${lat.toFixed(2)},${lng.toFixed(2)}`;
  const cached = await loadCachedPistes(cellKey);
  if (cached && cached.length > 0) return cached;

  try {
    const res = await fetch(
      apiUrl(`/api/pistes-nearby?lat=${encodeURIComponent(lat.toFixed(4))}&lng=${encodeURIComponent(lng.toFixed(4))}`)
    );
    if (res.ok) {
      const json = (await res.json()) as { features?: PisteFeature[] };
      if (Array.isArray(json.features) && json.features.length > 0) {
        await saveCachedPistes(cellKey, json.features);
        return json.features;
      }
    }
  } catch {
    // ignore offline error
  }
  return [];
}

export function buildResortTileUrls(lat: number, lng: number, layer: MapLayerMode): string[] {
  const urls: string[] = [];
  const zooms = [13, 14, 15];
  for (const z of zooms) {
    const n = 2 ** z;
    const cx = Math.floor(((lng + 180) / 360) * n);
    const latRad = (lat * Math.PI) / 180;
    const cy = Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n);
    const span = z === 15 ? 2 : 1;
    for (let dx = -span; dx <= span; dx++) {
      for (let dy = -span; dy <= span; dy++) {
        const x = cx + dx;
        const y = cy + dy;
        if (layer === 'satellite') {
          urls.push(
            `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`
          );
        } else if (layer === 'topo') {
          urls.push(
            `https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/${z}/${y}/${x}`
          );
        } else {
          urls.push(
            `https://server.arcgisonline.com/ArcGIS/rest/services/Elevation/World_Hillshade/MapServer/tile/${z}/${y}/${x}`
          );
        }
      }
    }
  }
  return urls;
}
