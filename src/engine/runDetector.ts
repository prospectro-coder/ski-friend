import { haversineMeters } from './geo';
import type { PisteDifficulty, RiderMotionState, SkiRun, TrackPoint } from '../types';

/**
 * Classifies current motion state (downhill / lift / stopped) using a sliding window
 * of recent filtered points plus optional proximity to a mapped aerialway lift.
 */
export function classifyMotionState(
  recentPoints: TrackPoint[],
  currentSpeedKmh: number,
  currentAlt: number | null,
  nearLift: boolean
): RiderMotionState {
  if (currentSpeedKmh < 2.2) {
    return 'stopped';
  }

  // Evaluate elevation delta over ~10-20s window
  const windowPts = recentPoints.slice(-8);
  let altDelta = 0;
  let hasAlt = false;

  if (currentAlt !== null && windowPts.length >= 2) {
    const firstWithAlt = windowPts.find((p) => p.altitude !== null);
    if (firstWithAlt && firstWithAlt.altitude !== null) {
      altDelta = currentAlt - firstWithAlt.altitude;
      hasAlt = true;
    }
  }

  // Lift signature: steady ascent at chairlift/gondola speed (3..27 km/h) or snapped to aerialway while climbing
  if (hasAlt && altDelta > 2.2 && currentSpeedKmh <= 27) {
    return 'lift';
  }
  if (nearLift && (!hasAlt || altDelta >= -0.8) && currentSpeedKmh >= 3.5 && currentSpeedKmh <= 24) {
    return 'lift';
  }

  // Downhill signature: clear descent or carving speed above lift velocity
  if (currentSpeedKmh > 25) {
    return 'downhill';
  }
  if (hasAlt && altDelta < -1.2 && currentSpeedKmh >= 4.5) {
    return 'downhill';
  }

  // Fallback on flat catwalks / no altitude signal: moving >= 6 km/h counts as downhill
  if (currentSpeedKmh >= 6.0) {
    return 'downhill';
  }

  // Keep previous active state for brief transitions
  const prev = recentPoints[recentPoints.length - 1];
  if (prev && prev.state !== 'stopped' && currentSpeedKmh >= 2.5) {
    return prev.state;
  }

  return 'stopped';
}

/**
 * Segments a session's track points into discrete Downhill Runs and Lift Rides,
 * filtering out brief noise blips (< 35 m distance or < 12 s duration).
 */
export function segmentTrackIntoRuns(points: TrackPoint[]): SkiRun[] {
  if (points.length < 3) return [];

  const rawSegments: { kind: 'downhill' | 'lift'; startIndex: number; endIndex: number }[] = [];
  let activeKind: 'downhill' | 'lift' | null = null;
  let startIdx = 0;

  for (let i = 0; i < points.length; i++) {
    const st = points[i].state;
    if (st === 'downhill' || st === 'lift') {
      if (activeKind === null) {
        activeKind = st;
        startIdx = i;
      } else if (activeKind !== st) {
        rawSegments.push({ kind: activeKind, startIndex: startIdx, endIndex: i - 1 });
        activeKind = st;
        startIdx = i;
      }
    } else if (activeKind !== null) {
      // Allow short pauses (< 20 sec) inside a downhill run without splitting it
      const nextActiveIdx = points.findIndex((pt, idx) => idx > i && pt.state !== 'stopped');
      const pauseDuration =
        nextActiveIdx !== -1 ? points[nextActiveIdx].timestamp - points[i].timestamp : Infinity;
      if (nextActiveIdx !== -1 && points[nextActiveIdx].state === activeKind && pauseDuration < 20000) {
        continue;
      }
      rawSegments.push({ kind: activeKind, startIndex: startIdx, endIndex: i - 1 });
      activeKind = null;
    }
  }

  if (activeKind !== null) {
    rawSegments.push({ kind: activeKind, startIndex: startIdx, endIndex: points.length - 1 });
  }

  const runs: SkiRun[] = [];
  let downhillCounter = 0;
  let liftCounter = 0;

  for (const seg of rawSegments) {
    const slice = points.slice(seg.startIndex, seg.endIndex + 1);
    if (slice.length < 2) continue;

    let distanceM = 0;
    let maxSpeedKmh = 0;
    let speedSum = 0;
    let speedSamples = 0;
    let verticalDropM = 0;
    let verticalGainM = 0;
    const pisteCounts = new Map<string, { count: number; difficulty: PisteDifficulty | '' }>();

    for (let i = 0; i < slice.length; i++) {
      const pt = slice[i];
      if (pt.speedKmh > maxSpeedKmh) maxSpeedKmh = pt.speedKmh;
      if (pt.speedKmh > 1.5) {
        speedSum += pt.speedKmh;
        speedSamples += 1;
      }
      if (pt.pisteName) {
        const entry = pisteCounts.get(pt.pisteName) || { count: 0, difficulty: pt.pisteDifficulty };
        entry.count += 1;
        pisteCounts.set(pt.pisteName, entry);
      }
      if (i > 0) {
        const prev = slice[i - 1];
        distanceM += haversineMeters(prev.lat, prev.lng, pt.lat, pt.lng);
        if (prev.altitude !== null && pt.altitude !== null) {
          const dAlt = pt.altitude - prev.altitude;
          if (dAlt < 0) verticalDropM += Math.abs(dAlt);
          else verticalGainM += dAlt;
        }
      }
    }

    const durationMs = slice[slice.length - 1].timestamp - slice[0].timestamp;
    if (distanceM < 45 && durationMs < 12000) continue;

    let dominantPiste = seg.kind === 'lift' ? 'Подъёмник' : 'Свободный спуск';
    let dominantDifficulty: PisteDifficulty | '' = seg.kind === 'lift' ? 'lift' : '';
    let topCount = 0;
    for (const [name, info] of pisteCounts.entries()) {
      if (info.count > topCount) {
        topCount = info.count;
        dominantPiste = name;
        dominantDifficulty = info.difficulty;
      }
    }

    const num = seg.kind === 'downhill' ? ++downhillCounter : ++liftCounter;

    runs.push({
      id: `${seg.kind}-${num}-${slice[0].timestamp}`,
      number: num,
      kind: seg.kind,
      startTime: slice[0].timestamp,
      endTime: slice[slice.length - 1].timestamp,
      maxSpeedKmh: Math.round(maxSpeedKmh * 10) / 10,
      avgSpeedKmh: speedSamples > 0 ? Math.round((speedSum / speedSamples) * 10) / 10 : 0,
      distanceM: Math.round(distanceM),
      verticalDropM: Math.round(verticalDropM),
      verticalGainM: Math.round(verticalGainM),
      pisteName: dominantPiste,
      pisteDifficulty: dominantDifficulty,
      startIndex: seg.startIndex,
      endIndex: seg.endIndex
    });
  }

  return runs;
}
