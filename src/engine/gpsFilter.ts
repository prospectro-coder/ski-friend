import { bearingDegrees, haversineMeters } from './geo';

export interface RawGpsFix {
  lat: number;
  lng: number;
  altitude: number | null;
  speedMs: number | null;
  accuracy: number | null;
  heading: number | null;
  timestamp: number;
}

export interface FilteredGpsFix {
  lat: number;
  lng: number;
  altitude: number | null;
  speedKmh: number;
  accuracy: number | null;
  heading: number;
  timestamp: number;
  distanceFromPrevM: number;
}

/**
 * Lightweight 1D Kalman Filter for map trail smoothing & altitude noise reduction.
 * Position smoothing is kept separate from speed calculation so speed never lags behind.
 */
class ScalarKalman {
  private x: number | null = null;
  private p = 1;
  private readonly q: number;
  private readonly r: number;

  constructor(processNoise: number, measurementNoise: number) {
    this.q = processNoise;
    this.r = measurementNoise;
  }

  reset(): void {
    this.x = null;
    this.p = 1;
  }

  update(measurement: number, dynamicR?: number): number {
    if (this.x === null) {
      this.x = measurement;
      this.p = dynamicR ?? this.r;
      return measurement;
    }
    const r = dynamicR ?? this.r;
    this.p += this.q;
    const k = this.p / (this.p + r);
    this.x = this.x + k * (measurement - this.x);
    this.p = (1 - k) * this.p;
    return this.x;
  }
}

/**
 * Alpine Ski/Snowboard Speed & Track Filter (Slopes / Ski Tracks best practices):
 * 1. Trusts iPhone hardware Doppler GPS speed (`coords.speed`) first when accuracy <= 30m
 *    without dragging it down with Kalman-lagged coordinates.
 * 2. Computes true 3D slope speed (`sqrt(vHoriz^2 + vVert^2)`) on steep runs.
 * 3. Falls back to raw-coordinate 3D velocity (not lagged Kalman) when Doppler speed is unavailable.
 * 4. Rejects GPS teleport spikes & applies a clean zero-speed deadband (< 1.8 km/h -> 0).
 */
export class SkiGpsFilter {
  private latFilter = new ScalarKalman(4.5e-9, 1.2e-8);
  private lngFilter = new ScalarKalman(4.5e-9, 1.2e-8);
  private altFilter = new ScalarKalman(0.6, 6.0);
  private speedEma = 0;
  private lastFix: FilteredGpsFix | null = null;
  private lastRaw: { lat: number; lng: number; alt: number | null; ts: number } | null = null;

  reset(): void {
    this.latFilter.reset();
    this.lngFilter.reset();
    this.altFilter.reset();
    this.speedEma = 0;
    this.lastFix = null;
    this.lastRaw = null;
  }

  process(raw: RawGpsFix): FilteredGpsFix | null {
    // Reject gross mountain multipath fixes
    if (raw.accuracy !== null && raw.accuracy > 65) {
      return null;
    }

    const acc = raw.accuracy ?? 10;
    const degVariance = Math.pow(Math.max(acc, 3) / 111000, 2);

    const smoothLat = this.latFilter.update(raw.lat, degVariance * 1.1);
    const smoothLng = this.lngFilter.update(raw.lng, degVariance * 1.4);
    const smoothAlt =
      raw.altitude !== null && Number.isFinite(raw.altitude)
        ? this.altFilter.update(raw.altitude, Math.max(3, acc * 0.6))
        : this.lastFix?.altitude ?? null;

    let dist2D = 0;
    let rawDist3D = 0;
    let vVertMs = 0;
    let derivedSpeedKmh = 0;
    let heading =
      raw.heading !== null && Number.isFinite(raw.heading) && raw.heading >= 0
        ? raw.heading
        : this.lastFix?.heading ?? 0;

    if (this.lastFix && this.lastRaw) {
      const dtSec = (raw.timestamp - this.lastRaw.ts) / 1000;
      if (dtSec <= 0.05) {
        return null; // duplicate timestamp
      }

      const safeDt = Math.max(0.25, dtSec);
      const rawDist2D = haversineMeters(this.lastRaw.lat, this.lastRaw.lng, raw.lat, raw.lng);
      dist2D = haversineMeters(this.lastFix.lat, this.lastFix.lng, smoothLat, smoothLng);

      // Vertical velocity component for 3D alpine slope speed
      let dAlt = 0;
      if (smoothAlt !== null && this.lastFix.altitude !== null) {
        dAlt = smoothAlt - this.lastFix.altitude;
        // Clamp noisy vertical jumps (> 25 m/s vertical is impossible on skis)
        if (Math.abs(dAlt / safeDt) <= 25) {
          vVertMs = dAlt / safeDt;
        } else {
          dAlt = 0;
        }
      }

      rawDist3D = Math.sqrt(rawDist2D * rawDist2D + dAlt * dAlt);

      // Ignore micro-jitter while standing in lift queue
      const jitterThreshold = Math.min(2.0, acc * 0.2);
      if (rawDist2D < jitterThreshold && (raw.speedMs === null || raw.speedMs < 0.6)) {
        dist2D = 0;
        rawDist3D = 0;
      }

      derivedSpeedKmh = (rawDist3D / safeDt) * 3.6;

      // Reject impossible GPS teleport spikes (> 150 km/h)
      if (derivedSpeedKmh > 150 && safeDt < 15) {
        return null;
      }

      if (rawDist2D >= 2.2) {
        heading = bearingDegrees(this.lastRaw.lat, this.lastRaw.lng, raw.lat, raw.lng);
      }
    }

    // 1. Hardware Doppler speed from iPhone GNSS (most accurate, ±0.5 km/h)
    const hasReliableDoppler =
      raw.speedMs !== null && Number.isFinite(raw.speedMs) && raw.speedMs >= 0 && acc <= 30;

    let instantSpeedKmh: number;
    if (hasReliableDoppler) {
      // Combine horizontal Doppler speed with 3D vertical slope component
      const vHorizMs = raw.speedMs as number;
      const v3dMs = vHorizMs > 0.5 ? Math.sqrt(vHorizMs * vHorizMs + vVertMs * vVertMs) : vHorizMs;
      instantSpeedKmh = v3dMs * 3.6;
    } else {
      // Fallback: 3D speed derived from raw (non-lagged) GPS coordinates
      instantSpeedKmh = derivedSpeedKmh;
    }

    // Zero-speed deadband & physical ski ceiling
    if (instantSpeedKmh < 1.8) instantSpeedKmh = 0;
    instantSpeedKmh = Math.min(145, instantSpeedKmh);

    // Crisp smoothing: responsive on steep pitches (alpha=0.72 Doppler, 0.55 derived)
    const alpha = instantSpeedKmh === 0 ? 0.65 : hasReliableDoppler ? 0.72 : 0.55;
    this.speedEma = this.lastFix
      ? this.speedEma * (1 - alpha) + instantSpeedKmh * alpha
      : instantSpeedKmh;
    if (this.speedEma < 1.2) this.speedEma = 0;

    const result: FilteredGpsFix = {
      lat: smoothLat,
      lng: smoothLng,
      altitude: smoothAlt !== null ? Math.round(smoothAlt * 10) / 10 : null,
      speedKmh: Math.round(this.speedEma * 10) / 10,
      accuracy: raw.accuracy,
      heading: Math.round(heading),
      timestamp: raw.timestamp,
      distanceFromPrevM: Math.max(dist2D, rawDist3D)
    };

    this.lastFix = result;
    this.lastRaw = { lat: raw.lat, lng: raw.lng, alt: smoothAlt, ts: raw.timestamp };
    return result;
  }
}
