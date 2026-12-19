export type GearType = 'snowboard' | 'ski';
export type RiderMotionState = 'downhill' | 'lift' | 'stopped';
export type PisteDifficulty = 'novice' | 'easy' | 'intermediate' | 'advanced' | 'freeride' | 'lift';
export type PisteStatus = 'open' | 'planned' | 'closed' | 'unknown';
export type MapLayerMode = 'winter' | 'satellite' | 'topo';
export type PisteFilterMode = 'all' | 'open';
export type AppTab = 'map' | 'slopes' | 'friends' | 'tracks' | 'settings';

export interface TrackPoint {
  lat: number;
  lng: number;
  altitude: number | null;
  speedKmh: number;
  accuracy: number | null;
  heading: number | null;
  timestamp: number;
  state: RiderMotionState;
  pisteName: string;
  pisteDifficulty: PisteDifficulty | '';
}

export interface SkiRun {
  id: string;
  number: number;
  kind: 'downhill' | 'lift';
  startTime: number;
  endTime: number;
  maxSpeedKmh: number;
  avgSpeedKmh: number;
  distanceM: number;
  verticalDropM: number;
  verticalGainM: number;
  pisteName: string;
  pisteDifficulty: PisteDifficulty | '';
  startIndex: number;
  endIndex: number;
}

export interface SkiSession {
  id: string;
  dateIso: string;
  resortName: string;
  startedAt: number;
  endedAt: number | null;
  maxSpeedKmh: number;
  totalDistanceM: number;
  totalVerticalDropM: number;
  downhillCount: number;
  liftCount: number;
  points: TrackPoint[];
  runs: SkiRun[];
}

export interface PisteFeature {
  id: string;
  name: string;
  matchName?: string;
  altName?: string;
  resort: string;
  kind: 'piste' | 'lift';
  difficulty: PisteDifficulty;
  liftType?: string;
  lit?: boolean;
  status: PisteStatus;
  schedule?: string;
  lengthM?: number;
  officialLengthM?: number | null;
  officialDropM?: number | null;
  source?: string;
  coords: [number, number][]; // [lat, lng]
  bbox: [number, number, number, number]; // [minLat, minLng, maxLat, maxLng]
}

export interface ResortLandmark {
  id: string;
  name: string;
  ele: number;
  lat: number;
  lng: number;
  resort: string;
  kind: 'station' | 'peak';
}

export interface OfficialStatusItem {
  resort: string;
  sector?: string;
  kind: 'piste' | 'lift';
  name: string;
  difficulty?: PisteDifficulty;
  status: PisteStatus;
  schedule?: string;
  lengthM?: number | null;
  dropM?: number | null;
  source: string;
}

export interface SkiSessionSchedule {
  kind: 'morning' | 'day' | 'evening';
  label: string;
  start: string;
  end: string;
  note: string;
}

export interface ResortLiveSummary {
  id: string;
  name: string;
  subtitle: string;
  center: [number, number];
  zoom: number;
  sessions?: SkiSessionSchedule[];
  openTrails: number;
  plannedTrails: number;
  closedTrails: number;
  totalTrails: number;
  openLifts: number;
  plannedLifts: number;
  totalLifts: number;
  trails: OfficialStatusItem[];
  lifts: OfficialStatusItem[];
}

export interface KrasnayaPolyanaPayload {
  updatedAt: number;
  sources: string[];
  resorts: ResortLiveSummary[];
  mapData: {
    region: string;
    updatedAt: number;
    pistes: PisteFeature[];
    lifts: PisteFeature[];
    landmarks: ResortLandmark[];
  };
}

export interface RiderTelemetry {
  id: string;
  name: string;
  gear: GearType;
  color: string;
  lat: number | null;
  lng: number | null;
  altitude: number | null;
  speedKmh: number;
  maxSpeedKmh: number;
  heading: number;
  accuracy: number | null;
  state: RiderMotionState;
  currentPiste: string;
  currentDifficulty: string;
  statusNote: string;
  sos: boolean;
  phone?: string;
  recentTrack?: [number, number][];
  battery: number | null;
  online: boolean;
  updatedAt: number;
}

export interface RallyPoint {
  id: string;
  title: string;
  note: string;
  etaText: string;
  lat: number;
  lng: number;
  altitude: number | null;
  authorName: string;
  authorColor: string;
  createdAt: number;
}

export interface StatusPingEvent {
  id: string;
  riderId: string;
  riderName: string;
  color: string;
  text: string;
  sos: boolean;
  loud?: boolean;
  phone?: string;
  lat: number | null;
  lng: number | null;
  piste: string;
  timestamp: number;
}

export interface UserProfile {
  id: string;
  name: string;
  phone?: string;
  gear: GearType;
  color: string;
  batteryMode: 'accurate' | 'eco';
  trackingSpeedMode: 'fast' | 'slow';
  quietHoursEnabled: boolean;
  quietStartHour: number;
  sunMode: boolean;
  mapLayer: MapLayerMode;
  shareGpsWithFriends: boolean;
}

export interface ResortPreset {
  id: string;
  name: string;
  region: string;
  lat: number;
  lng: number;
  zoom: number;
  peakAlt: number;
  baseAlt: number;
}
