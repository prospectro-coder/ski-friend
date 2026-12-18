import type { PisteDifficulty, SkiSession } from '../types';

const EARTH_RADIUS_M = 6371000;

export function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function toDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

export function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function bearingDegrees(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const phi1 = toRad(lat1);
  const phi2 = toRad(lat2);
  const lam = toRad(lng2 - lng1);
  const y = Math.sin(lam) * Math.cos(phi2);
  const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(lam);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

export function compassDirectionRu(deg: number): string {
  const dirs = ['С', 'СВ', 'В', 'ЮВ', 'Ю', 'ЮЗ', 'З', 'СЗ'];
  return dirs[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
}

/**
 * Fast planar-projected point-to-segment distance in meters (accurate at resort scales).
 */
export function pointToSegmentMeters(
  pLat: number,
  pLng: number,
  aLat: number,
  aLng: number,
  bLat: number,
  bLng: number
): number {
  const cosLat = Math.cos(toRad(pLat));
  const mPerDegLat = 111132.92;
  const mPerDegLng = 111412.84 * cosLat;

  const px = (pLng - aLng) * mPerDegLng;
  const py = (pLat - aLat) * mPerDegLat;
  const bx = (bLng - aLng) * mPerDegLng;
  const by = (bLat - aLat) * mPerDegLat;

  const lenSq = bx * bx + by * by;
  if (lenSq < 1e-6) {
    return Math.hypot(px, py);
  }
  const t = Math.max(0, Math.min(1, (px * bx + py * by) / lenSq));
  const projX = t * bx;
  const projY = t * by;
  return Math.hypot(px - projX, py - projY);
}

export function pointToPolylineMeters(lat: number, lng: number, coords: [number, number][]): number {
  let minD = Infinity;
  for (let i = 0; i < coords.length - 1; i++) {
    const d = pointToSegmentMeters(
      lat,
      lng,
      coords[i][0],
      coords[i][1],
      coords[i + 1][0],
      coords[i + 1][1]
    );
    if (d < minD) minD = d;
  }
  return minD;
}

export function speedToColor(speedKmh: number, state?: string): string {
  if (state === 'lift') return '#94a3b8';
  if (speedKmh < 18) return '#22c55e'; // green cruising
  if (speedKmh < 38) return '#38bdf8'; // glacier cyan
  if (speedKmh < 58) return '#f59e0b'; // fast carve amber
  if (speedKmh < 75) return '#f97316'; // alpine orange
  return '#f43f5e'; // racing crimson
}

export function difficultyColor(diff: PisteDifficulty | string): string {
  switch (diff) {
    case 'novice':
      return '#22c55e';
    case 'easy':
      return '#2563eb';
    case 'intermediate':
      return '#ef4444';
    case 'advanced':
      return '#111827';
    case 'freeride':
      return '#f59e0b';
    case 'lift':
      return '#a855f7';
    default:
      return '#38bdf8';
  }
}

export function difficultyLabelRu(diff: PisteDifficulty | string): string {
  switch (diff) {
    case 'novice':
      return 'Зелёная';
    case 'easy':
      return 'Синяя';
    case 'intermediate':
      return 'Красная';
    case 'advanced':
      return 'Чёрная';
    case 'freeride':
      return 'Фрирайд';
    case 'lift':
      return 'Подъёмник';
    default:
      return 'Трасса';
  }
}

export function formatDistanceRu(meters: number): string {
  if (!Number.isFinite(meters) || meters < 0) return '0 м';
  if (meters < 1000) return `${Math.round(meters)} м`;
  return `${(meters / 1000).toFixed(2)} км`;
}

export function formatDurationRu(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}ч ${String(m).padStart(2, '0')}м`;
  if (m > 0) return `${m}м ${String(s).padStart(2, '0')}с`;
  return `${s}с`;
}

export function formatRelativeTimeRu(ts: number, now = Date.now()): string {
  const diffSec = Math.max(0, Math.floor((now - ts) / 1000));
  if (diffSec < 12) return 'сейчас';
  if (diffSec < 60) return `${diffSec} сек назад`;
  const min = Math.floor(diffSec / 60);
  if (min < 60) return `${min} мин назад`;
  const hr = Math.floor(min / 60);
  return `${hr} ч назад`;
}

export function buildGpxXml(session: SkiSession): string {
  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const trkpts = session.points
    .map((p) => {
      const ele = p.altitude !== null ? `<ele>${p.altitude.toFixed(1)}</ele>` : '';
      const time = new Date(p.timestamp).toISOString();
      const speedMs = (p.speedKmh / 3.6).toFixed(2);
      return `      <trkpt lat="${p.lat.toFixed(6)}" lon="${p.lng.toFixed(6)}">${ele}<time>${time}</time><extensions><speed>${speedMs}</speed><state>${esc(p.state)}</state></extensions></trkpt>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Ski Friend PWA" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata>
    <name>${esc(session.resortName)} — ${esc(session.dateIso)}</name>
    <time>${new Date(session.startedAt).toISOString()}</time>
  </metadata>
  <trk>
    <name>${esc(session.resortName)} (${session.downhillCount} спусков, макс ${Math.round(session.maxSpeedKmh)} км/ч)</name>
    <trkseg>
${trkpts}
    </trkseg>
  </trk>
</gpx>
`;
}
