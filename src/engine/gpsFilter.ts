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
 * Lightweight 1D Kalman Filter tailored for ski/snowboard GPS telemetry.
 * Smooths mountain multipath reflections and noisy GPS altitude readings.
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

export class SkiGpsFilter {
  private latFilter = new ScalarKalman(1.8e-9, 1.5e-8);
  private lngFilter = new ScalarKalman(1.8e-9, 1.5e-8);
  private altFilter = new ScalarKalman(0.45, 9.0);
  private speedEma = 0;
  private lastFix: FilteredGpsFix | null = null;

  reset(): void {
    this.latFilter.reset();
    this.lngFilter.reset();
    this.altFilter.reset();
    this.speedEma = 0;
    this.lastFix = null;
  }

  process(raw: RawGpsFix): FilteredGpsFix | null {
    // Reject gross mountain multipath fixes
    if (raw.accuracy !== null && raw.accuracy > 65) {
      return null;
    }

    const acc = raw.accuracy ?? 12;
    const degVariance = Math.pow(Math.max(acc, 3) / 111000, 2);

    const smoothLat = this.latFilter.update(raw.lat, degVariance * 1.4);
    const smoothLng = this.lngFilter.update(raw.lng, degVariance * 1.8);
    const smoothAlt =
      raw.altitude !== null && Number.isFinite(raw.altitude)
        ? this.altFilter.update(raw.altitude, Math.max(4, acc * 0.8))
        : this.lastFix?.altitude ?? null;

    let distM = 0;
    let derivedSpeedKmh = 0;
    let heading = raw.heading !== null && Number.isFinite(raw.heading) ? raw.heading : this.lastFix?.heading ?? 0;

    if (this.lastFix) {
      const dtSec = Math.max(0.25, (raw.timestamp - this.lastFix.timestamp) / 1000);
      distM = haversineMeters(this.lastFix.lat, this.lastFix.lng, smoothLat, smoothLng);

      // Ignore micro-jitter while standing in lift queue
      if (distM < Math.min(2.2, acc * 0.25) && (raw.speedMs === null || raw.speedMs < 0.7)) {
        distM = 0;
      }

      derivedSpeedKmh = (distM / dtSec) * 3.6;

      // Reject impossible GPS teleport spikes (> 165 km/h)
      if (derivedSpeedKmh > 165 && dtSec < 12) {
        return null;
      }

      if (distM >= 2.5) {
        heading = bearingDegrees(this.lastFix.lat, this.lastFix.lng, smoothLat, smoothLng);
      }
    }

    // Fuse hardware Doppler speed (accurate on iPhone GNSS) with derived speed
    const hwSpeedKmh =
      raw.speedMs !== null && Number.isFinite(raw.speedMs) && raw.speedMs >= 0
        ? raw.speedMs * 3.6
        : null;

    let instantSpeed = hwSpeedKmh !== null ? hwSpeedKmh * 0.72 + derivedSpeedKmh * 0.28 : derivedSpeedKmh;
    if (instantSpeed < 1.3) instantSpeed = 0;
    instantSpeed = Math.min(155, instantSpeed);

    // Responsive exponential smoothing (faster ramp-up on descents, quick settle on stops)
    const alpha = instantSpeed === 0 ? 0.5 : 0.42;
    this.speedEma = this.lastFix ? this.speedEma * (1 - alpha) + instantSpeed * alpha : instantSpeed;
    if (this.speedEma < 1.0) this.speedEma = 0;

    const result: FilteredGpsFix = {
      lat: smoothLat,
      lng: smoothLng,
      altitude: smoothAlt !== null ? Math.round(smoothAlt * 10) / 10 : null,
      speedKmh: Math.round(this.speedEma * 10) / 10,
      accuracy: raw.accuracy,
      heading: Math.round(heading),
      timestamp: raw.timestamp,
      distanceFromPrevM: distM
    };

    this.lastFix = result;
    return result;
  }
}
