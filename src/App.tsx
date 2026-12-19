import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Compass,
  Flag,
  Layers,
  LocateFixed,
  Lock,
  Map as MapIcon,
  Maximize2,
  Minus,
  Moon,
  Mountain,
  Play,
  Plus,
  Settings,
  Smartphone,
  Square,
  Sun,
  Users,
  X
} from 'lucide-react';
import { SkiMap } from './components/SkiMap';
import { SlopesView } from './components/SlopesView';
import { FriendsView } from './components/FriendsView';
import { TracksView } from './components/TracksView';
import { SettingsView } from './components/SettingsView';
import { InstallSheet, JoinGroupSheet, RallySheet } from './components/InstallSheet';
import { PocketModeOverlay } from './components/PocketModeOverlay';
import { IncomingAlertModal } from './components/IncomingAlertModal';
import {
  installAudioAutoUnlock,
  startLoudAlertSiren,
  stopLoudAlertSiren
} from './engine/alertSound';
import { apiUrl, isDesktopAdminBrowser } from './engine/apiOrigin';
import {
  drainNativeBackgroundBuffer,
  hasNativeBackgroundGps,
  startNativeBackgroundGps,
  stopNativeBackgroundGps,
  updateNativeBackgroundConfig
} from './engine/nativeGps';
import {
  bearingDegrees,
  compassDirectionRu,
  difficultyColor,
  formatDistanceRu,
  haversineMeters
} from './engine/geo';
import { SkiGpsFilter, type RawGpsFix } from './engine/gpsFilter';
import { classifyMotionState, segmentTrackIntoRuns } from './engine/runDetector';
import {
  buildResortTileUrls,
  detectNearestPiste,
  detectNearestResort,
  fetchKrasnayaPolyanaLive,
  isInsideKrasnayaPolyanaCluster,
  loadExternalPistesAround
} from './engine/pistes';
import {
  deleteSessionFromDb,
  loadAllSessionsFromDb,
  loadSavedRoomCode,
  loadUserProfile,
  saveRoomCode,
  saveSessionToDb,
  saveUserProfile
} from './engine/storage';
import { FriendSyncClient, type SyncStatus } from './engine/syncClient';
import type {
  AppTab,
  GearType,
  KrasnayaPolyanaPayload,
  MapLayerMode,
  PisteDifficulty,
  PisteFeature,
  PisteFilterMode,
  RallyPoint,
  ResortLandmark,
  ResortPreset,
  RiderMotionState,
  RiderTelemetry,
  SkiSession,
  StatusPingEvent,
  TrackPoint,
  UserProfile
} from './types';

interface WakeLockSentinelLike {
  release: () => Promise<void>;
}

const LAYER_ORDER: MapLayerMode[] = ['winter', 'satellite', 'topo'];
const LAYER_LABELS: Record<MapLayerMode, string> = {
  winter: 'Зимняя схема + рельеф',
  satellite: 'Спутник + трассы',
  topo: 'Топокарта + высоты'
};

function makeNewSession(resortName: string): SkiSession {
  const now = Date.now();
  const d = new Date(now);
  const dateIso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
  return {
    id: `sess_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    dateIso,
    resortName,
    startedAt: now,
    endedAt: null,
    maxSpeedKmh: 0,
    totalDistanceM: 0,
    totalVerticalDropM: 0,
    downhillCount: 0,
    liftCount: 0,
    points: [],
    runs: []
  };
}

function normalizeMatch(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[«»"'`.,\-–—/()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const App: React.FC = () => {
  const [tab, setTab] = useState<AppTab>('map');
  const [profile, setProfile] = useState<UserProfile>(() => loadUserProfile());
  const [roomCode, setRoomCode] = useState<string>(() => loadSavedRoomCode());
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('disconnected');
  const [lastServerAckAt, setLastServerAckAt] = useState<number | null>(null);

  // Default map centered on Kurort Krasnaya Polyana (Esto-Sadok)
  const [mapCenter, setMapCenter] = useState<[number, number]>([43.6575, 40.2585]);
  const [followUser, setFollowUser] = useState<boolean>(false);
  const [flyToRequest, setFlyToRequest] = useState<{
    lat: number;
    lng: number;
    zoom?: number;
    seq: number;
  } | null>(null);
  const [fitBoundsRequest, setFitBoundsRequest] = useState<{
    points: [number, number][];
    seq: number;
  } | null>(null);
  const [zoomRequest, setZoomRequest] = useState<{ delta: number; seq: number } | null>(null);

  // Krasnaya Polyana / Esto-Sadok live resort bundle + external pistes
  const [kpBundle, setKpBundle] = useState<KrasnayaPolyanaPayload | null>(null);
  const [kpLoading, setKpLoading] = useState<boolean>(true);
  const [externalPistes, setExternalPistes] = useState<PisteFeature[]>([]);
  const [pisteFilter, setPisteFilter] = useState<PisteFilterMode>('all');
  const [activeResortFilter, setActiveResortFilter] = useState<string>('all');
  const [highlightedPisteId, setHighlightedPisteId] = useState<string | null>(null);
  const [resortName, setResortName] = useState<string>('Курорт Красная Поляна');

  // Always-Live GPS Radar (independent from Track Recording!)
  const [gpsActive, setGpsActive] = useState<boolean>(false);
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [gpsError, setGpsError] = useState<string>('');
  const [livePos, setLivePos] = useState<{
    lat: number;
    lng: number;
    altitude: number | null;
    speedKmh: number;
    heading: number;
    accuracy: number | null;
    state: RiderMotionState;
    pisteName: string;
    pisteDifficulty: PisteDifficulty | '';
  } | null>(null);

  const [currentSession, setCurrentSession] = useState<SkiSession | null>(null);
  const [savedSessions, setSavedSessions] = useState<SkiSession[]>([]);
  const [viewingSessionId, setViewingSessionId] = useState<string | null>(null);

  // Live friends & rally points (100% real WebSocket peers)
  const [friends, setFriends] = useState<RiderTelemetry[]>([]);
  const [rallyPoints, setRallyPoints] = useState<RallyPoint[]>([]);
  const [selectedFriendId, setSelectedFriendId] = useState<string | null>(null);

  // Modals & UI feedback
  const [dropRallyMode, setDropRallyMode] = useState<boolean>(false);
  const [pendingRallyCoords, setPendingRallyCoords] = useState<{ lat: number; lng: number } | null>(
    null
  );
  const [pendingInviteCode, setPendingInviteCode] = useState<string>('');
  const [showInstallGuide, setShowInstallGuide] = useState<boolean>(false);
  const [pocketMode, setPocketMode] = useState<boolean>(false);
  const [sosAlertMode, setSosAlertMode] = useState<boolean>(false);
  const [mySosActive, setMySosActive] = useState<boolean>(false);
  const [alertStatusText, setAlertStatusText] = useState<string>('АЛЕРТ · ГЛУБОКИЙ СОН');
  const [sirenOn, setSirenOn] = useState<boolean>(false);
  const [incomingAlert, setIncomingAlert] = useState<StatusPingEvent | null>(null);
  const lowBatteryNotifiedRef = useRef<boolean>(false);
  const alertLastPosRef = useRef<{ lat: number; lng: number; movedAt: number } | null>(null);
  const [toast, setToast] = useState<{ text: string; sos?: boolean } | null>(null);
  const [offlineCacheProgress, setOfflineCacheProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const [wakeLockActive, setWakeLockActive] = useState<boolean>(false);
  const [batteryLevel, setBatteryLevel] = useState<number | null>(null);

  // Refs for fresh closures in GPS / WS callbacks
  const profileRef = useRef(profile);
  profileRef.current = profile;
  const roomCodeRef = useRef(roomCode);
  roomCodeRef.current = roomCode;
  const isRecordingRef = useRef(isRecording);
  isRecordingRef.current = isRecording;
  const sessionRef = useRef<SkiSession | null>(currentSession);
  sessionRef.current = currentSession;
  const livePosRef = useRef(livePos);
  livePosRef.current = livePos;
  const gpsFilterRef = useRef(new SkiGpsFilter());
  const watchIdRef = useRef<number | null>(null);
  const nativeCleanupRef = useRef<(() => void) | null>(null);
  const syncClientRef = useRef<FriendSyncClient | null>(null);
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);
  const lastSyncSentAtRef = useRef<number>(0);
  const recentTrailRef = useRef<[number, number][]>([]);
  const lastExternalLoadCoordRef = useRef<[number, number] | null>(null);
  const statusNoteRef = useRef<string>('');
  const sosRef = useRef<boolean>(false);
  const batteryRef = useRef<number | null>(null);
  batteryRef.current = batteryLevel;

  // Merged pistes, lifts & landmarks for map rendering + nearest-trail matching
  const allPistes = useMemo<PisteFeature[]>(() => {
    const base = kpBundle?.mapData?.pistes || [];
    const ext = externalPistes.filter((f) => f.kind === 'piste');
    return ext.length ? [...base, ...ext] : base;
  }, [kpBundle, externalPistes]);

  const allLifts = useMemo<PisteFeature[]>(() => {
    const base = kpBundle?.mapData?.lifts || [];
    const ext = externalPistes.filter((f) => f.kind === 'lift');
    return ext.length ? [...base, ...ext] : base;
  }, [kpBundle, externalPistes]);

  const allNavigableFeatures = useMemo<PisteFeature[]>(
    () => [...allPistes, ...allLifts],
    [allPistes, allLifts]
  );
  const navFeaturesRef = useRef<PisteFeature[]>(allNavigableFeatures);
  navFeaturesRef.current = allNavigableFeatures;

  const landmarks = useMemo<ResortLandmark[]>(
    () => kpBundle?.mapData?.landmarks || [],
    [kpBundle]
  );

  const isAdminStealth = useMemo(() => isDesktopAdminBrowser(), []);

  const isStandalone = useMemo(() => {
    if (typeof window === 'undefined') return false;
    const nav = window.navigator as Navigator & { standalone?: boolean };
    return window.matchMedia('(display-mode: standalone)').matches || Boolean(nav.standalone);
  }, []);

  const wakeLockSupported = useMemo(
    () => typeof navigator !== 'undefined' && 'wakeLock' in navigator,
    []
  );

  const showToast = useCallback((text: string, sos = false) => {
    setToast({ text, sos });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), toast.sos ? 7500 : 3400);
    return () => clearTimeout(t);
  }, [toast]);

  // Load live Krasnaya Polyana / Esto-Sadok vector map + official open/closed trail statuses
  const refreshKpData = useCallback(
    async (force = false) => {
      setKpLoading(true);
      const data = await fetchKrasnayaPolyanaLive(force);
      if (data) {
        setKpBundle(data);
        if (force) {
          const kp = data.resorts.find((r) => r.id === 'krasnaya-polyana');
          showToast(
            `Статусы обновлены: Красная Поляна — ${kp?.openTrails ?? 0} открытых трасс`
          );
        }
      }
      setKpLoading(false);
    },
    [showToast]
  );

  useEffect(() => {
    refreshKpData(false);
  }, [refreshKpData]);

  // Helper to broadcast current user telemetry to friends immediately
  const pushMyTelemetryNow = useCallback((overridePos?: typeof livePosRef.current) => {
    if (isAdminStealth) return;
    const client = syncClientRef.current;
    const prof = profileRef.current;
    if (!client || !roomCodeRef.current) return;

    const currentHour = new Date().getHours();
    const inQuietHours = prof.quietHoursEnabled && currentHour >= prof.quietStartHour;
    if (!prof.shareGpsWithFriends || inQuietHours) return;

    const pos = overridePos ?? livePosRef.current;
    const telemetry: RiderTelemetry = {
      id: prof.id,
      name: prof.name || 'Райдер',
      gear: prof.gear,
      color: prof.color,
      lat: pos?.lat ?? null,
      lng: pos?.lng ?? null,
      altitude: pos?.altitude ?? null,
      speedKmh: pos?.speedKmh ?? 0,
      maxSpeedKmh: sessionRef.current?.maxSpeedKmh ?? pos?.speedKmh ?? 0,
      heading: pos?.heading ?? 0,
      accuracy: pos?.accuracy ?? null,
      state: pos?.state ?? 'stopped',
      currentPiste: pos?.pisteName ?? '',
      currentDifficulty: pos?.pisteDifficulty ?? '',
      statusNote: statusNoteRef.current,
      sos: sosRef.current,
      phone: prof.phone || '',
      recentTrack: recentTrailRef.current,
      battery: batteryRef.current,
      online: true,
      updatedAt: Date.now()
    };
    lastSyncSentAtRef.current = Date.now();
    client.sendTelemetry(telemetry);
  }, []);

  // Load external pistes if user travels outside Krasnaya Polyana
  const ensureExternalPistes = useCallback(async (lat: number, lng: number) => {
    if (isInsideKrasnayaPolyanaCluster(lat, lng)) return;
    const prev = lastExternalLoadCoordRef.current;
    if (prev && haversineMeters(prev[0], prev[1], lat, lng) < 3500) return;
    lastExternalLoadCoordRef.current = [lat, lng];
    const ext = await loadExternalPistesAround(lat, lng);
    if (ext.length > 0) setExternalPistes(ext);
  }, []);

  // Core GPS Fix Pipeline (powers BOTH live friend radar AND track recording)
  const ingestRawFix = useCallback(
    (raw: RawGpsFix) => {
      const filtered = gpsFilterRef.current.process(raw);
      if (!filtered) return;

      const nearest = detectNearestPiste(filtered.lat, filtered.lng, navFeaturesRef.current, 90);
      const nearLift = nearest?.feature.kind === 'lift';

      const prevPoints = sessionRef.current?.points || [];
      const motionState = classifyMotionState(
        prevPoints,
        filtered.speedKmh,
        filtered.altitude,
        Boolean(nearLift)
      );

      const pisteName = nearest?.feature.name || '';
      const pisteDifficulty: PisteDifficulty | '' = nearest?.feature.difficulty || '';

      const nextLive = {
        lat: filtered.lat,
        lng: filtered.lng,
        altitude: filtered.altitude,
        speedKmh: filtered.speedKmh,
        heading: filtered.heading,
        accuracy: filtered.accuracy,
        state: motionState,
        pisteName,
        pisteDifficulty
      };
      setLivePos(nextLive);
      livePosRef.current = nextLive;

      // Maintain compact recent trail ring buffer (last 40 points, >= 6m apart) for batched friend sync
      const trail = recentTrailRef.current;
      const lastPt = trail[trail.length - 1];
      if (!lastPt || haversineMeters(lastPt[0], lastPt[1], filtered.lat, filtered.lng) >= 6) {
        trail.push([Number(filtered.lat.toFixed(5)), Number(filtered.lng.toFixed(5))]);
        if (trail.length > 40) trail.shift();
      }

      const detectedResort = detectNearestResort(filtered.lat, filtered.lng);
      setResortName(detectedResort);
      ensureExternalPistes(filtered.lat, filtered.lng);

      // Record into active ski session if recording is ON
      if (isRecordingRef.current) {
        const pt: TrackPoint = {
          lat: filtered.lat,
          lng: filtered.lng,
          altitude: filtered.altitude,
          speedKmh: filtered.speedKmh,
          accuracy: filtered.accuracy,
          heading: filtered.heading,
          timestamp: filtered.timestamp,
          state: motionState,
          pisteName,
          pisteDifficulty
        };

        setCurrentSession((prev) => {
          const base = prev || makeNewSession(detectedResort);
          const nextPoints = [...base.points, pt];
          const prevPt = base.points[base.points.length - 1];
          const segDist = prevPt
            ? haversineMeters(prevPt.lat, prevPt.lng, pt.lat, pt.lng)
            : 0;
          const dropDelta =
            prevPt && prevPt.altitude !== null && pt.altitude !== null && pt.altitude < prevPt.altitude
              ? prevPt.altitude - pt.altitude
              : 0;

          const runs = segmentTrackIntoRuns(nextPoints);
          const updated: SkiSession = {
            ...base,
            resortName: detectedResort,
            maxSpeedKmh: Math.max(base.maxSpeedKmh, pt.speedKmh),
            totalDistanceM: base.totalDistanceM + segDist,
            totalVerticalDropM: base.totalVerticalDropM + dropDelta,
            downhillCount: runs.filter((r) => r.kind === 'downhill').length,
            liftCount: runs.filter((r) => r.kind === 'lift').length,
            points: nextPoints,
            runs
          };

          sessionRef.current = updated;
          if (nextPoints.length % 5 === 0 || nextPoints.length === 1) {
            saveSessionToDb(updated);
          }
          return updated;
        });
      }

      // Layer 2 (Network Sync): batched server sync interval separated from smooth local GPS
      const minIntervalMs = sosRef.current
        ? 20000
        : profileRef.current.trackingSpeedMode === 'slow'
          ? 15000
          : 5000;
      if (Date.now() - lastSyncSentAtRef.current >= minIntervalMs) {
        pushMyTelemetryNow(nextLive);
      }
    },
    [ensureExternalPistes, pushMyTelemetryNow]
  );

  // Start Continuous Real GPS Watch (uses native CoreLocation in Capacitor iOS app, Web Geolocation in Safari PWA)
  const startGpsWatch = useCallback(
    (centerAfterLock = true) => {
      if (hasNativeBackgroundGps()) {
        setGpsError('');
        setGpsActive(true);
        const prof = profileRef.current;
        const cfg = {
          roomCode: roomCodeRef.current,
          riderId: prof.id,
          riderName: prof.name || 'Райдер',
          gear: prof.gear,
          color: prof.color,
          shareEnabled: prof.shareGpsWithFriends,
          ecoMode: prof.batteryMode === 'eco'
        };
        if (nativeCleanupRef.current) {
          updateNativeBackgroundConfig(cfg);
          if (centerAfterLock && livePosRef.current) {
            setFollowUser(true);
            setFlyToRequest({
              lat: livePosRef.current.lat,
              lng: livePosRef.current.lng,
              zoom: 15,
              seq: Date.now()
            });
          }
          return;
        }
        let lockedOnce = false;
        startNativeBackgroundGps(
          cfg,
          (fix) => {
            setGpsError('');
            ingestRawFix(fix);
            if (!lockedOnce && centerAfterLock) {
              lockedOnce = true;
              setFollowUser(true);
              setFlyToRequest({ lat: fix.lat, lng: fix.lng, zoom: 15, seq: Date.now() });
            }
          },
          (errMsg) => setGpsError(errMsg)
        )
          .then((cleanup) => {
            nativeCleanupRef.current = cleanup;
          })
          .catch(() => {
            setGpsError('Не удалось запустить нативный GPS');
          });
        return;
      }

      if (!('geolocation' in navigator)) {
        setGpsError('Геолокация недоступна в этом браузере.');
        showToast('Геолокация недоступна в этом браузере');
        return;
      }

      if (watchIdRef.current !== null) {
        setGpsActive(true);
        if (centerAfterLock && livePosRef.current) {
          setFollowUser(true);
          setFlyToRequest({
            lat: livePosRef.current.lat,
            lng: livePosRef.current.lng,
            zoom: 15,
            seq: Date.now()
          });
        }
        return;
      }

      setGpsError('');
      setGpsActive(true);
      let lockedOnce = false;

      watchIdRef.current = navigator.geolocation.watchPosition(
        (pos) => {
          setGpsError('');
          ingestRawFix({
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            altitude: pos.coords.altitude,
            speedMs: pos.coords.speed,
            accuracy: pos.coords.accuracy,
            heading: pos.coords.heading,
            timestamp: pos.timestamp || Date.now()
          });
          if (!lockedOnce && centerAfterLock) {
            lockedOnce = true;
            // Auto-center only if user requested it or is near the slope
            setFollowUser(true);
            setFlyToRequest({
              lat: pos.coords.latitude,
              lng: pos.coords.longitude,
              zoom: 15,
              seq: Date.now()
            });
          }
        },
        (err) => {
          if (err.code === err.PERMISSION_DENIED) {
            setGpsActive(false);
            if (watchIdRef.current !== null) {
              navigator.geolocation.clearWatch(watchIdRef.current);
              watchIdRef.current = null;
            }
            setGpsError(
              'Доступ к геолокации запрещён. Открой Настройки iPhone → Конфиденциальность → Службы геолокации → Safari.'
            );
            showToast('Включи Геолокацию для Safari в настройках iPhone');
          } else {
            setGpsError('Поиск спутников GPS… выйди ближе к открытому небу');
          }
        },
        {
          enableHighAccuracy: true,
          maximumAge: 1000,
          timeout: 15000
        }
      );
    },
    [ingestRawFix, showToast]
  );

  // Forced one-tap precise GPS request (guarantees iOS Safari shows native location prompt & fresh GNSS fix)
  const forceRequestPreciseGps = useCallback(() => {
    if (hasNativeBackgroundGps()) {
      startGpsWatch(true);
      showToast('Нативный фоновый GPS активен');
      return;
    }

    if (!('geolocation' in navigator)) {
      setGpsError('Геолокация недоступна в этом браузере.');
      showToast('Геолокация недоступна');
      return;
    }

    setGpsError('');
    setGpsActive(true);
    showToast('Запрашиваю точный GPS…');

    // Clear old watch so iOS CoreLocation re-acquires fresh high-accuracy lock
    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsError('');
        ingestRawFix({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          altitude: pos.coords.altitude,
          speedMs: pos.coords.speed,
          accuracy: pos.coords.accuracy,
          heading: pos.coords.heading,
          timestamp: pos.timestamp || Date.now()
        });
        const acc = Math.round(pos.coords.accuracy || 0);
        if (acc > 120) {
          showToast(`GPS получен (±${acc} м) — включи «Точная геопозиция» в Настройках iPhone`);
        } else {
          showToast(`Точный GPS активен (±${acc} м)`);
        }
        startGpsWatch(true);
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          setGpsActive(false);
          setGpsError(
            'Доступ к GPS запрещён. На iPhone открой: Настройки → Конфиденциальность → Службы геолокации → Веб-сайты Safari → «При использовании» + «Точная геопозиция».'
          );
          showToast('Нет доступа к GPS — проверь Настройки iPhone → Safari');
        } else {
          setGpsError('Спутники GPS пока не пойманы — попробуй ближе к окну или на улице.');
          startGpsWatch(true);
        }
      },
      {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: 15000
      }
    );
  }, [ingestRawFix, startGpsWatch, showToast]);

  // Initial boot: load saved sessions, check ?join= invite link, auto-start GPS if already granted
  useEffect(() => {
    loadAllSessionsFromDb().then((list) => setSavedSessions(list));

    const params = new URLSearchParams(window.location.search);
    const joinParam = params.get('join');
    if (joinParam) {
      const clean = joinParam.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 12);
      if (clean) {
        setPendingInviteCode(clean);
      }
      window.history.replaceState({}, '', window.location.pathname);
    }

    // Auto-start GPS watch seamlessly if browser already granted permission
    if ('permissions' in navigator && navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'geolocation' as PermissionName })
        .then((perm) => {
          if (perm.state === 'granted') {
            startGpsWatch(false);
          }
        })
        .catch(() => undefined);
    }

    // Read battery level if available
    const nav = navigator as Navigator & {
      getBattery?: () => Promise<{ level: number; addEventListener: (ev: string, fn: () => void) => void }>;
    };
    if (nav.getBattery) {
      nav
        .getBattery()
        .then((b) => {
          setBatteryLevel(Math.round(b.level * 100));
          b.addEventListener('levelchange', () => setBatteryLevel(Math.round(b.level * 100)));
        })
        .catch(() => undefined);
    }

    if ('serviceWorker' in navigator) {
      const handler = (event: MessageEvent) => {
        if (event.data?.type === 'PRECACHE_PROGRESS') {
          const { done, total } = event.data;
          if (done >= total) {
            setOfflineCacheProgress(null);
            showToast(`Офлайн-кэш готов: ${total} тайлов и трассы сохранены`);
          } else {
            setOfflineCacheProgress({ done, total });
          }
        }
      };
      navigator.serviceWorker.addEventListener('message', handler);
      return () => navigator.serviceWorker.removeEventListener('message', handler);
    }
  }, [startGpsWatch, showToast]);

  // Wake Lock manager whenever GPS tracking or recording is active
  const requestWakeLock = useCallback(async () => {
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> };
    };
    if (!nav.wakeLock) return;
    try {
      wakeLockRef.current = await nav.wakeLock.request('screen');
      setWakeLockActive(true);
    } catch {
      setWakeLockActive(false);
    }
  }, []);

  const releaseWakeLock = useCallback(async () => {
    if (wakeLockRef.current) {
      try {
        await wakeLockRef.current.release();
      } catch {
        // ignore
      }
      wakeLockRef.current = null;
    }
    setWakeLockActive(false);
  }, []);

  useEffect(() => {
    if (!isRecording && !(gpsActive && roomCode) && !pocketMode) {
      releaseWakeLock();
      return;
    }
    requestWakeLock();
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        if (isRecording || (gpsActive && roomCode) || pocketMode) {
          requestWakeLock();
        }
        if (hasNativeBackgroundGps()) {
          drainNativeBackgroundBuffer((fix) => ingestRawFix(fix));
        }
        pushMyTelemetryNow();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      releaseWakeLock();
    };
  }, [isRecording, gpsActive, roomCode, pocketMode, requestWakeLock, releaseWakeLock, pushMyTelemetryNow, ingestRawFix]);

  // Keep native Swift background GPS config synchronized with roomCode & profile changes
  useEffect(() => {
    if (!hasNativeBackgroundGps() || !gpsActive) return;
    updateNativeBackgroundConfig({
      roomCode,
      riderId: profile.id,
      riderName: profile.name || 'Райдер',
      gear: profile.gear,
      color: profile.color,
      shareEnabled: profile.shareGpsWithFriends,
      ecoMode: profile.batteryMode === 'eco'
    });
  }, [gpsActive, roomCode, profile]);

  // Setup WebSocket Friend Sync client
  useEffect(() => {
    const client = new FriendSyncClient({
      onStatusChange: (st) => {
        setSyncStatus(st);
        if (st === 'connected') {
          setTimeout(() => pushMyTelemetryNow(), 150);
        }
      },
      onAck: (serverTime) => setLastServerAckAt(serverTime),
      onRoomState: (riders, rps) => {
        setFriends(riders.filter((r) => r.id !== profileRef.current.id));
        setRallyPoints(rps);
      },
      onRiderUpdate: (rider) => {
        if (rider.id === profileRef.current.id) return;
        setFriends((prev) => {
          const idx = prev.findIndex((r) => r.id === rider.id);
          if (idx === -1) return [...prev, rider];
          const next = [...prev];
          next[idx] = rider;
          return next;
        });
      },
      onRallyUpdate: (rps, latest) => {
        setRallyPoints(rps);
        if (latest && latest.authorName !== profileRef.current.name) {
          showToast(`📍 ${latest.authorName}: ${latest.title}`);
        }
      },
      onStatusPing: (ping: StatusPingEvent) => {
        if (ping.riderId === profileRef.current.id) return;
        if (ping.loud || ping.sos) {
          startLoudAlertSiren(15000);
          setIncomingAlert(ping);
        }
        showToast(`${ping.sos ? '🆘 ' : ping.loud ? '🔔 ' : ''}${ping.riderName}: ${ping.text}`, ping.sos || ping.loud);
      },
      onKicked: (targetRiderId, byName) => {
        if (targetRiderId === profileRef.current.id) {
          syncClientRef.current?.disconnect(false);
          setRoomCode('');
          saveRoomCode('');
          setFriends([]);
          setRallyPoints([]);
          setSosAlertMode(false);
          showToast(`Тебя исключили из группы (${byName})`, true);
        } else {
          setFriends((prev) => prev.filter((f) => f.id !== targetRiderId));
        }
      }
    });
    syncClientRef.current = client;
    return () => {
      client.disconnect(true);
      syncClientRef.current = null;
    };
  }, [showToast, pushMyTelemetryNow]);

  // Connect / disconnect room when roomCode changes
  useEffect(() => {
    if (!syncClientRef.current) return;
    if (roomCode) {
      syncClientRef.current.connect(roomCode, isAdminStealth);
    } else {
      syncClientRef.current.disconnect(false);
      setFriends([]);
      setRallyPoints([]);
      setLastServerAckAt(null);
    }
  }, [roomCode, isAdminStealth]);

  // Cleanup GPS watch on unmount
  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null && 'geolocation' in navigator) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
      if (nativeCleanupRef.current) {
        nativeCleanupRef.current();
        nativeCleanupRef.current = null;
        stopNativeBackgroundGps();
      }
    };
  }, []);

  // Track Recording Start / Stop
  const startRecording = useCallback(() => {
    gpsFilterRef.current.reset();
    const fresh = makeNewSession(resortName);
    setCurrentSession(fresh);
    sessionRef.current = fresh;
    setViewingSessionId(null);
    setIsRecording(true);
    isRecordingRef.current = true;
    startGpsWatch(true);
    showToast('Запись трека и живой GPS запущены');
  }, [resortName, startGpsWatch, showToast]);

  const stopRecording = useCallback(async () => {
    setIsRecording(false);
    isRecordingRef.current = false;
    if (sessionRef.current && sessionRef.current.points.length > 0) {
      const finished: SkiSession = { ...sessionRef.current, endedAt: Date.now() };
      await saveSessionToDb(finished);
      setSavedSessions(await loadAllSessionsFromDb());
      setCurrentSession(null);
      sessionRef.current = null;
      setViewingSessionId(finished.id);
      showToast(
        `Заезд сохранён: макс ${Math.round(finished.maxSpeedKmh)} км/ч · ▼ ${Math.round(
          finished.totalVerticalDropM
        )} м`
      );
    } else {
      setCurrentSession(null);
      sessionRef.current = null;
    }
  }, [showToast]);

  const displayedTrackPoints = useMemo(() => {
    if (viewingSessionId) {
      const found =
        currentSession?.id === viewingSessionId
          ? currentSession
          : savedSessions.find((s) => s.id === viewingSessionId);
      if (found) return found.points;
    }
    return currentSession?.points || [];
  }, [currentSession, savedSessions, viewingSessionId]);

  const handleUpdateProfile = useCallback(
    (patch: Partial<UserProfile>) => {
      setProfile((prev) => {
        const next = { ...prev, ...patch };
        saveUserProfile(next);
        profileRef.current = next;
        return next;
      });
      setTimeout(() => pushMyTelemetryNow(), 80);
    },
    [pushMyTelemetryNow]
  );

  const handleCreateRoom = useCallback(async () => {
    startGpsWatch(false);
    try {
      const res = await fetch(apiUrl('/api/rooms'), { method: 'POST' });
      if (res.ok) {
        const data = await res.json();
        if (data.code) {
          setRoomCode(data.code);
          saveRoomCode(data.code);
          showToast(`Группа ${data.code} создана! Поделись ссылкой с друзьями`);
          return;
        }
      }
    } catch {
      // fallback
    }
    const fallback = `KP-${Math.floor(100 + Math.random() * 900)}`;
    setRoomCode(fallback);
    saveRoomCode(fallback);
    showToast(`Группа ${fallback} создана`);
  }, [startGpsWatch, showToast]);

  const handleJoinRoom = useCallback(
    (code: string) => {
      const clean = code.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 12);
      if (!clean) return;
      startGpsWatch(false);
      setRoomCode(clean);
      saveRoomCode(clean);
      showToast(`Подключаемся к группе ${clean}…`);
    },
    [startGpsWatch, showToast]
  );

  const handleConfirmInviteJoin = useCallback(
    (name: string, gear: GearType, color: string) => {
      handleUpdateProfile({ name, gear, color, shareGpsWithFriends: true });
      const code = pendingInviteCode;
      setPendingInviteCode('');
      startGpsWatch(true);
      setRoomCode(code);
      saveRoomCode(code);
      setTab('map');
      showToast(`Ты в группе ${code}! GPS включён — друзья видят тебя на карте`);
    },
    [pendingInviteCode, handleUpdateProfile, startGpsWatch, showToast]
  );

  const handleLeaveRoom = useCallback(() => {
    syncClientRef.current?.leaveRoom();
    setRoomCode('');
    saveRoomCode('');
    setFriends([]);
    setRallyPoints([]);
    showToast('Вы вышли из группы');
  }, [showToast]);

  const handleKickFriend = useCallback(
    (friend: RiderTelemetry) => {
      syncClientRef.current?.kickRider(friend.id, profile.name || 'Участник');
      setFriends((prev) => prev.filter((f) => f.id !== friend.id));
      if (selectedFriendId === friend.id) setSelectedFriendId(null);
      showToast(`${friend.name} исключён из группы`);
    },
    [profile.name, selectedFriendId, showToast]
  );

  // 2-Layer Lite / OLED Pocket Mode Engine:
  // - Layer 1 (Local GPS & smooth track): FAST = every 2s, SLOW = every 5s while moving (sleeps when stationary)
  // - Layer 2 (Batched Network Sync with recentTrack tail): FAST = every 5s, SLOW = every 15s moving / 3m stationary
  useEffect(() => {
    if (!pocketMode || sosAlertMode) return;

    if (watchIdRef.current !== null && 'geolocation' in navigator) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }

    let cancelled = false;
    let timer: number | null = null;
    let lastMotionAt = livePosRef.current && livePosRef.current.speedKmh >= 3 ? Date.now() : 0;
    let isMoving = lastMotionAt > 0;

    const getLocalGpsDelayMs = () => {
      if (profileRef.current.trackingSpeedMode === 'fast') return 2000; // smooth 2s local track
      if (!isMoving) return 180000; // SLOW stationary: 3 minutes
      return 5000; // SLOW moving: smooth 5s local track
    };

    const getNetworkSyncIntervalMs = () => {
      if (profileRef.current.trackingSpeedMode === 'fast') return 5000; // FAST network batch: 5s
      if (!isMoving) return 180000; // SLOW stationary: 3 minutes
      return 15000; // SLOW moving network batch: 15s (uploads accumulated recentTrack)
    };

    const scheduleNext = (ms: number) => {
      if (cancelled) return;
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(runLiteTick, ms);
    };

    const maybeSyncBatch = () => {
      const now = Date.now();
      if (now - lastSyncSentAtRef.current >= getNetworkSyncIntervalMs()) {
        pushMyTelemetryNow();
      }
    };

    const runLiteTick = () => {
      if (cancelled) return;
      const now = Date.now();
      if (isMoving && now - lastMotionAt >= 30000) {
        isMoving = false;
      }

      if (hasNativeBackgroundGps() || !('geolocation' in navigator)) {
        maybeSyncBatch();
        scheduleNext(getLocalGpsDelayMs());
        return;
      }

      const slowMode = profileRef.current.trackingSpeedMode === 'slow';
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (cancelled) return;
          ingestRawFix({
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            altitude: pos.coords.altitude,
            speedMs: pos.coords.speed,
            accuracy: pos.coords.accuracy,
            heading: pos.coords.heading,
            timestamp: pos.timestamp || Date.now()
          });
          const spd = Math.max(livePosRef.current?.speedKmh ?? 0, (pos.coords.speed ?? 0) * 3.6);
          if (spd >= 3) {
            isMoving = true;
            lastMotionAt = Date.now();
          }
          maybeSyncBatch();
          scheduleNext(getLocalGpsDelayMs());
        },
        () => {
          if (cancelled) return;
          maybeSyncBatch();
          scheduleNext(getLocalGpsDelayMs());
        },
        { enableHighAccuracy: !slowMode, maximumAge: slowMode ? 4000 : 0, timeout: 10000 }
      );
    };

    const handleMotion = (ev: DeviceMotionEvent) => {
      if (cancelled) return;
      const a = ev.accelerationIncludingGravity;
      if (!a || a.x === null || a.y === null || a.z === null) return;
      const mag = Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
      if (Math.abs(mag - 9.81) > 1.75) {
        const wasIdle = !isMoving;
        isMoving = true;
        lastMotionAt = Date.now();
        if (wasIdle && profileRef.current.trackingSpeedMode === 'slow') {
          scheduleNext(1500);
        }
      }
    };

    window.addEventListener('devicemotion', handleMotion, { passive: true });
    scheduleNext(getLocalGpsDelayMs());

    return () => {
      cancelled = true;
      if (timer !== null) window.clearTimeout(timer);
      window.removeEventListener('devicemotion', handleMotion);
      if (gpsActive && !sosAlertMode && !hasNativeBackgroundGps()) {
        startGpsWatch(false);
      }
    };
  }, [pocketMode, sosAlertMode, profile.trackingSpeedMode, gpsActive, ingestRawFix, pushMyTelemetryNow, startGpsWatch]);

  // Auto-unlock iOS Safari AudioContext on first touch so incoming loud alerts sound immediately
  useEffect(() => installAudioAutoUnlock(), []);

  // Ultra-Deep-Sleep Adaptive Burst Engine during Alert (SOS) mode:
  // 1. Puts persistent WebSocket (15s ping) to sleep -> LTE modem enters RRC Idle; uses tiny HTTP POST bursts.
  // 2. Hardware accelerometer (devicemotion) keeps GPS 100% OFF while stationary (HTTP repeat every 5 min),
  //    and wakes GPS immediately on motion: 15s cycle (or 60s + eco-GPS if battery < 20%).
  // 3. Smart dead-zone backoff: skips radio when offline, backs off 2.5m -> 5m -> 10m on errors, flushes on 'online'.
  // 4. Auto-sends final critical coordinates once if battery <= 15%.
  useEffect(() => {
    if (!sosAlertMode) {
      lowBatteryNotifiedRef.current = false;
      alertLastPosRef.current = null;
      syncClientRef.current?.setSleepMode(false);
      return;
    }

    // Stop continuous browser GPS watch & sleep WebSocket keepalive to maximize LTE modem idle
    if (watchIdRef.current !== null && 'geolocation' in navigator) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    syncClientRef.current?.setSleepMode(true);

    let cancelled = false;
    let burstTimer: number | null = null;
    let consecutiveFailures = 0;
    let lastMotionAt = livePosRef.current && livePosRef.current.speedKmh >= 3 ? Date.now() : 0;
    let isMoving = lastMotionAt > 0;

    if (livePosRef.current) {
      alertLastPosRef.current = {
        lat: livePosRef.current.lat,
        lng: livePosRef.current.lng,
        movedAt: lastMotionAt || Date.now() - 35000
      };
    }

    const getLowBattery = () => batteryRef.current !== null && batteryRef.current < 0.2;

    const updateStatusLabel = (offline = false) => {
      if (offline) {
        setAlertStatusText('АЛЕРТ · ОФЛАЙН (ЖДУ СЕТЬ)');
        return;
      }
      if (consecutiveFailures > 0) {
        const mins = consecutiveFailures === 1 ? '2.5' : consecutiveFailures === 2 ? '5' : '10';
        setAlertStatusText(`АЛЕРТ · СЛАБАЯ СЕТЬ (${mins} МИН)`);
        return;
      }
      if (isMoving) {
        setAlertStatusText(
          getLowBattery() ? 'АЛЕРТ · ЭКО <20% (GPS 60 С)' : 'АЛЕРТ · ДВИЖЕНИЕ (GPS 15 С)'
        );
      } else {
        setAlertStatusText('АЛЕРТ · НЕПОДВИЖЕН (GPS СПИТ · 5 МИН)');
      }
    };

    const scheduleNext = (delayMs: number) => {
      if (cancelled) return;
      if (burstTimer !== null) window.clearTimeout(burstTimer);
      burstTimer = window.setTimeout(runBurst, delayMs);
    };

    const computeNextDelay = (): number => {
      if (consecutiveFailures > 0) {
        // Smart dead-zone backoff: 2.5m -> 5m -> 10m max
        const steps = [150000, 300000, 600000];
        return steps[Math.min(consecutiveFailures - 1, steps.length - 1)];
      }
      if (!isMoving) return 300000; // Stationary: 5 min HTTP heartbeat, GPS stays asleep
      return getLowBattery() ? 60000 : 15000; // Moving: 60s if <20% battery, else 15s
    };

    const sendHttpTelemetryBurst = async (noteOverride?: string): Promise<boolean> => {
      const code = roomCodeRef.current;
      if (!code) return true;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        updateStatusLabel(true);
        return false;
      }

      const prof = profileRef.current;
      const pos = livePosRef.current;
      const payload = {
        id: prof.id,
        name: prof.name || 'Райдер',
        gear: prof.gear,
        color: prof.color,
        phone: prof.phone || '',
        lat: pos?.lat ?? null,
        lng: pos?.lng ?? null,
        altitude: pos?.altitude ?? null,
        speedKmh: pos?.speedKmh ?? 0,
        maxSpeedKmh: sessionRef.current?.maxSpeedKmh ?? pos?.speedKmh ?? 0,
        heading: pos?.heading ?? 0,
        accuracy: pos?.accuracy ?? null,
        state: isMoving ? pos?.state || 'downhill' : 'stopped',
        currentPiste: pos?.pisteName ?? '',
        currentDifficulty: pos?.pisteDifficulty ?? '',
        statusNote: noteOverride || statusNoteRef.current || 'Режим Алерт (эко-маяк) 🆘',
        sos: true,
        battery: batteryRef.current !== null ? Math.round(batteryRef.current * 100) : null
      };

      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 8000);
      try {
        const resp = await fetch(apiUrl(`/api/rooms/${encodeURIComponent(code)}/telemetry`), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: controller.signal
        });
        window.clearTimeout(timeoutId);
        if (resp.ok) {
          consecutiveFailures = 0;
          setLastServerAckAt(Date.now());
          updateStatusLabel(false);
          return true;
        }
        consecutiveFailures = Math.min(3, consecutiveFailures + 1);
        updateStatusLabel(false);
        return false;
      } catch {
        window.clearTimeout(timeoutId);
        consecutiveFailures = Math.min(3, consecutiveFailures + 1);
        updateStatusLabel(typeof navigator !== 'undefined' && navigator.onLine === false);
        return false;
      }
    };

    const checkCriticalBattery = async () => {
      const bat = batteryRef.current;
      const pos = livePosRef.current;
      if (bat !== null && bat <= 0.15 && !lowBatteryNotifiedRef.current && pos) {
        lowBatteryNotifiedRef.current = true;
        const pct = Math.round(bat * 100);
        const altStr = pos.altitude !== null ? `, ${Math.round(pos.altitude)}м` : '';
        const trailStr = pos.pisteName ? `, ${pos.pisteName}` : '';
        const critMsg = `⚠️ Батарея ${pct}%! Последняя точка: ${pos.lat.toFixed(5)}, ${pos.lng.toFixed(5)}${altStr}${trailStr}`;
        statusNoteRef.current = critMsg;
        await sendHttpTelemetryBurst(critMsg);
      }
    };

    const runBurst = async () => {
      if (cancelled) return;
      const now = Date.now();
      if (isMoving && now - lastMotionAt >= 30000) {
        isMoving = false;
      }
      updateStatusLabel(typeof navigator !== 'undefined' && navigator.onLine === false);

      // Stationary optimization: DO NOT wake GPS chip if we already have a fix; repeat last coords via HTTP
      if (!isMoving && livePosRef.current) {
        await checkCriticalBattery();
        await sendHttpTelemetryBurst();
        scheduleNext(computeNextDelay());
        return;
      }

      // Moving (or no fix yet): wake GPS for 1 burst fix (eco-GPS if battery < 20%)
      if (hasNativeBackgroundGps() || !('geolocation' in navigator)) {
        await checkCriticalBattery();
        await sendHttpTelemetryBurst();
        scheduleNext(computeNextDelay());
        return;
      }

      const useHighAccuracy = !getLowBattery();
      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          if (cancelled) return;
          ingestRawFix({
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            altitude: pos.coords.altitude,
            speedMs: pos.coords.speed,
            accuracy: pos.coords.accuracy,
            heading: pos.coords.heading,
            timestamp: pos.timestamp || Date.now()
          });
          const prev = alertLastPosRef.current;
          const movedM = prev
            ? haversineMeters(prev.lat, prev.lng, pos.coords.latitude, pos.coords.longitude)
            : 0;
          const spd = Math.max(livePosRef.current?.speedKmh ?? 0, (pos.coords.speed ?? 0) * 3.6);
          if (spd >= 3 || movedM >= 15) {
            isMoving = true;
            lastMotionAt = Date.now();
            alertLastPosRef.current = {
              lat: pos.coords.latitude,
              lng: pos.coords.longitude,
              movedAt: lastMotionAt
            };
          } else if (!prev) {
            alertLastPosRef.current = {
              lat: pos.coords.latitude,
              lng: pos.coords.longitude,
              movedAt: Date.now()
            };
          }
          await checkCriticalBattery();
          await sendHttpTelemetryBurst();
          scheduleNext(computeNextDelay());
        },
        async () => {
          if (cancelled) return;
          await sendHttpTelemetryBurst();
          scheduleNext(computeNextDelay());
        },
        { enableHighAccuracy: useHighAccuracy, maximumAge: useHighAccuracy ? 0 : 15000, timeout: 10000 }
      );
    };

    // Hardware accelerometer listener (< 0.002 W): instantly wakes GPS when user starts moving
    const handleDeviceMotion = (ev: DeviceMotionEvent) => {
      if (cancelled) return;
      const a = ev.accelerationIncludingGravity;
      if (!a || a.x === null || a.y === null || a.z === null) return;
      const mag = Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
      if (Math.abs(mag - 9.81) > 1.75) {
        const wasStationary = !isMoving;
        isMoving = true;
        lastMotionAt = Date.now();
        if (wasStationary) {
          updateStatusLabel(false);
          // Cancel 5-minute deep sleep and wake GPS immediately
          scheduleNext(1500);
        }
      }
    };

    // Instant flush the moment cellular network returns after a dead zone
    const handleBackOnline = () => {
      if (cancelled) return;
      consecutiveFailures = 0;
      updateStatusLabel(false);
      scheduleNext(500);
    };

    window.addEventListener('devicemotion', handleDeviceMotion, { passive: true });
    window.addEventListener('online', handleBackOnline);

    updateStatusLabel(typeof navigator !== 'undefined' && navigator.onLine === false);
    scheduleNext(isMoving ? (getLowBattery() ? 60000 : 15000) : 8000);

    return () => {
      cancelled = true;
      if (burstTimer !== null) window.clearTimeout(burstTimer);
      window.removeEventListener('devicemotion', handleDeviceMotion);
      window.removeEventListener('online', handleBackOnline);
      stopLoudAlertSiren();
      setSirenOn(false);
      syncClientRef.current?.setSleepMode(false);
      if (gpsActive && !hasNativeBackgroundGps()) {
        startGpsWatch(false);
      }
    };
  }, [sosAlertMode, gpsActive, ingestRawFix, startGpsWatch]);

  const handleSendPing = useCallback(
    (text: string, sos = false, loud = false) => {
      statusNoteRef.current = text;
      sosRef.current = sos;
      syncClientRef.current?.sendStatusPing(
        profile.id,
        profile.name,
        profile.color,
        text,
        sos,
        loud || sos,
        profile.phone || ''
      );
      // Only push telemetry if GPS is active (prevents ghost rider creation on alert pings)
      if (livePosRef.current) {
        pushMyTelemetryNow();
      }
      if (sos) {
        setMySosActive(true);
        setSosAlertMode(true);
        if (hasNativeBackgroundGps()) {
          updateNativeBackgroundConfig({
            roomCode: roomCodeRef.current,
            riderId: profile.id,
            riderName: profile.name || 'Райдер',
            gear: profile.gear,
            color: profile.color,
            shareEnabled: true,
            ecoMode: true
          });
        }
      }
      showToast(
        sos
          ? '🆘 Режим Алерт включён: адаптивный маяк + макс. экономия батареи'
          : loud
            ? '🔔 Громкое оповещение (звук + вибро) отправлено всей группе!'
            : `Статус отправлен: ${text}`,
        sos || loud
      );
    },
    [profile, pushMyTelemetryNow, showToast]
  );

  const handleCancelSosAlert = useCallback(() => {
    setMySosActive(false);
    setSosAlertMode(false);
    sosRef.current = false;
    stopLoudAlertSiren();
    setSirenOn(false);
    statusNoteRef.current = 'SOS отключён ✅';
    // Wake WebSocket immediately AND send guaranteed HTTP clear-sos so it never gets dropped while WS is sleeping
    syncClientRef.current?.setSleepMode(false);
    syncClientRef.current?.clearSos(profile.id);
    fetch(apiUrl(`/api/rooms/${encodeURIComponent(roomCodeRef.current || 'SKI-ALL')}/clear-sos`), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetRiderId: profile.id })
    }).catch(() => undefined);
    if (hasNativeBackgroundGps()) {
      updateNativeBackgroundConfig({
        roomCode: roomCodeRef.current,
        riderId: profile.id,
        riderName: profile.name || 'Райдер',
        gear: profile.gear,
        color: profile.color,
        shareEnabled: profile.shareGpsWithFriends,
        ecoMode: profile.batteryMode === 'eco'
      });
    }
    showToast('Режим SOS отключён ✅');
  }, [profile, showToast]);

  const handleClearFriendSos = useCallback(
    (riderId: string, riderName?: string) => {
      syncClientRef.current?.clearSos(riderId);
      fetch(apiUrl(`/api/rooms/${encodeURIComponent(roomCodeRef.current || 'SKI-ALL')}/clear-sos`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetRiderId: riderId })
      }).catch(() => undefined);
      setFriends((prev) =>
        prev.map((f) => (f.id === riderId ? { ...f, sos: false, statusNote: 'SOS отключён ✅' } : f))
      );
      stopLoudAlertSiren();
      showToast(riderName ? `SOS снят (${riderName})` : 'SOS отключён');
    },
    [showToast]
  );

  const handleCenterOnMe = useCallback(() => {
    if (livePos) {
      setFollowUser(true);
      setFlyToRequest({ lat: livePos.lat, lng: livePos.lng, zoom: 15, seq: Date.now() });
      return;
    }
    startGpsWatch(true);
  }, [livePos, startGpsWatch]);

  const handleFitAllFriends = useCallback(() => {
    const pts: [number, number][] = [];
    if (livePos) pts.push([livePos.lat, livePos.lng]);
    for (const f of friends) {
      if (f.lat !== null && f.lng !== null) pts.push([f.lat, f.lng]);
    }
    if (pts.length === 0) {
      showToast('Включи GPS или дождись подключения друзей');
      return;
    }
    setFollowUser(false);
    setTab('map');
    setFitBoundsRequest({ points: pts, seq: Date.now() });
  }, [livePos, friends, showToast]);

  const handleCycleLayer = useCallback(() => {
    const idx = LAYER_ORDER.indexOf(profile.mapLayer);
    const next = LAYER_ORDER[(idx + 1) % LAYER_ORDER.length];
    handleUpdateProfile({ mapLayer: next });
    showToast(`Слой карты: ${LAYER_LABELS[next]}`);
  }, [profile.mapLayer, handleUpdateProfile, showToast]);

  const handleLocateFriend = useCallback((friend: RiderTelemetry) => {
    if (friend.lat === null || friend.lng === null) return;
    setSelectedFriendId(friend.id);
    setFollowUser(false);
    setTab('map');
    setFlyToRequest({ lat: friend.lat, lng: friend.lng, zoom: 16, seq: Date.now() });
  }, []);

  const handleConfirmRally = useCallback(
    (title: string, note: string, etaText: string) => {
      if (!pendingRallyCoords) return;
      const rallyBase = {
        title,
        note,
        etaText,
        lat: pendingRallyCoords.lat,
        lng: pendingRallyCoords.lng,
        altitude: livePos?.altitude ?? null,
        authorName: profile.name || 'Райдер',
        authorColor: profile.color
      };

      if (roomCode && syncClientRef.current) {
        syncClientRef.current.setRallyPoint(rallyBase);
      }
      const localRp: RallyPoint = {
        ...rallyBase,
        id: `rp-${Date.now().toString(36)}`,
        createdAt: Date.now()
      };
      setRallyPoints((prev) => [localRp, ...prev]);
      setPendingRallyCoords(null);
      setDropRallyMode(false);
      showToast(`📍 Точка сбора «${title}» поставлена`);
    },
    [pendingRallyCoords, livePos, profile, roomCode, showToast]
  );

  const handleDeleteRally = useCallback(
    (id: string) => {
      setRallyPoints((prev) => prev.filter((r) => r.id !== id));
      if (roomCode) syncClientRef.current?.clearRallyPoint(id);
    },
    [roomCode]
  );

  const handleSelectResortPreset = useCallback(
    (resort: ResortPreset) => {
      setResortName(resort.name);
      setMapCenter([resort.lat, resort.lng]);
      setFollowUser(false);
      setTab('map');
      if (['krasnaya-polyana', 'roza-khutor', 'gazprom-laura', 'gazprom-alpika'].includes(resort.id)) {
        setActiveResortFilter(resort.id);
      } else {
        setActiveResortFilter('all');
        ensureExternalPistes(resort.lat, resort.lng);
      }
      setFlyToRequest({ lat: resort.lat, lng: resort.lng, zoom: resort.zoom, seq: Date.now() });
      showToast(`Курорт: ${resort.name}`);
    },
    [ensureExternalPistes, showToast]
  );

  const handleShowOfficialItemOnMap = useCallback(
    (resortId: string, itemName: string, kind: 'piste' | 'lift') => {
      const targetNorm = normalizeMatch(itemName);
      const pool = kind === 'lift' ? allLifts : allPistes;
      const match =
        pool.find((f) => f.resort === resortId && normalizeMatch(f.matchName || f.name) === targetNorm) ||
        pool.find(
          (f) =>
            f.resort === resortId &&
            (normalizeMatch(f.name).includes(targetNorm) || targetNorm.includes(normalizeMatch(f.name)))
        );

      setActiveResortFilter(resortId);
      setFollowUser(false);
      setTab('map');

      if (match && match.coords.length > 0) {
        if (match.status === 'closed') setPisteFilter('all');
        setHighlightedPisteId(match.id);
        const mid = match.coords[Math.floor(match.coords.length / 2)];
        setFlyToRequest({ lat: mid[0], lng: mid[1], zoom: 15, seq: Date.now() });
        showToast(`${kind === 'lift' ? '🚡' : '⛷'} ${match.name}`);
      } else {
        const summary = kpBundle?.resorts.find((r) => r.id === resortId);
        if (summary) {
          setFlyToRequest({
            lat: summary.center[0],
            lng: summary.center[1],
            zoom: summary.zoom,
            seq: Date.now()
          });
        }
        showToast(`${itemName} — показан сектор курорта`);
      }
    },
    [allPistes, allLifts, kpBundle, showToast]
  );

  const handlePrecacheOffline = useCallback(async () => {
    const centerLat = livePos?.lat ?? mapCenter[0];
    const centerLng = livePos?.lng ?? mapCenter[1];
    await refreshKpData(false);
    await ensureExternalPistes(centerLat, centerLng);
    const urls = buildResortTileUrls(centerLat, centerLng, profile.mapLayer);
    if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
      setOfflineCacheProgress({ done: 0, total: urls.length });
      navigator.serviceWorker.controller.postMessage({ type: 'PRECACHE_TILES', urls });
      showToast(`Сохраняю ${urls.length} тайлов курорта офлайн…`);
    } else {
      showToast('База трасс сохранена в IndexedDB');
    }
  }, [livePos, mapCenter, profile.mapLayer, refreshKpData, ensureExternalPistes, showToast]);

  const selectedFriend = useMemo(
    () => friends.find((f) => f.id === selectedFriendId) || null,
    [friends, selectedFriendId]
  );

  const selectedFriendMetrics = useMemo(() => {
    if (!selectedFriend || !livePos || selectedFriend.lat === null || selectedFriend.lng === null) {
      return null;
    }
    const dist = haversineMeters(livePos.lat, livePos.lng, selectedFriend.lat, selectedFriend.lng);
    const bearing = bearingDegrees(livePos.lat, livePos.lng, selectedFriend.lat, selectedFriend.lng);
    const altDiff =
      livePos.altitude !== null && selectedFriend.altitude !== null
        ? Math.round(selectedFriend.altitude - livePos.altitude)
        : null;
    return { dist, bearing, altDiff };
  }, [selectedFriend, livePos]);

  const anySosFriend = useMemo(() => friends.find((f) => f.sos) || null, [friends]);

  const totalOpenKpTrails = useMemo(() => {
    if (!kpBundle) return 0;
    return kpBundle.resorts.reduce((acc, r) => acc + r.openTrails + r.plannedTrails, 0);
  }, [kpBundle]);

  const jumpResortOnRibbon = (id: string, center: [number, number], zoom: number, label: string) => {
    setActiveResortFilter(id);
    setResortName(label);
    setFollowUser(false);
    setHighlightedPisteId(null);
    setFlyToRequest({ lat: center[0], lng: center[1], zoom, seq: Date.now() });
  };

  return (
    <div className={`app-shell ${profile.sunMode ? 'theme-sun' : ''}`}>
      {/* Toast Notification */}
      {toast && (
        <div className={`toast-banner ${toast.sos ? 'sos' : ''}`}>
          <span>{toast.text}</span>
          <button
            onClick={() => setToast(null)}
            style={{ border: 'none', background: 'transparent', color: '#fff', cursor: 'pointer', padding: 4 }}
          >
            <X size={16} />
          </button>
        </div>
      )}

      <div className="main-stage">
        {/* Persistent Winter Alpine Map Stage (unmounted during OLED Lite / Alert mode to save battery) */}
        <div className="map-stage">
          {!sosAlertMode && !pocketMode && (
          <SkiMap
            center={mapCenter}
            zoom={14}
            layerMode={profile.mapLayer}
            pisteFilter={pisteFilter}
            activeResortFilter={activeResortFilter}
            userPos={
              livePos
                ? {
                    lat: livePos.lat,
                    lng: livePos.lng,
                    heading: livePos.heading,
                    accuracy: livePos.accuracy
                  }
                : null
            }
            followUser={followUser}
            onUserDragMap={() => setFollowUser(false)}
            trackPoints={displayedTrackPoints}
            pistes={allPistes}
            lifts={allLifts}
            landmarks={landmarks}
            highlightedPisteId={highlightedPisteId}
            friends={friends}
            rallyPoints={rallyPoints}
            selectedFriendId={selectedFriendId}
            onSelectFriend={setSelectedFriendId}
            dropRallyMode={dropRallyMode}
            onMapTapForRally={(lat, lng) => setPendingRallyCoords({ lat, lng })}
            flyToRequest={flyToRequest}
            fitBoundsRequest={fitBoundsRequest}
            zoomRequest={zoomRequest}
          />
          )}

          {/* Map Overlays */}
          {tab === 'map' && (
            <>
              <div className="map-top-hud">
                {/* Status / Trail / Friends / Install Pill Row */}
                <div className="hud-pill-row">
                  <button
                    className="glass-pill accent"
                    onClick={() => setTab('slopes')}
                    style={{ maxWidth: '64%', overflow: 'hidden' }}
                  >
                    <span
                      className={`status-dot ${
                        gpsActive && livePos ? 'live' : gpsActive ? 'warn' : 'off'
                      }`}
                    />
                    {livePos?.pisteName ? (
                      <>
                        <span
                          className="diff-dot"
                          style={{ background: difficultyColor(livePos.pisteDifficulty) }}
                        />
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {livePos.pisteName}
                        </span>
                      </>
                    ) : (
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        🏔 {resortName}
                      </span>
                    )}
                  </button>

                  <div style={{ display: 'flex', gap: 6 }}>
                    {mySosActive ? (
                      <button
                        className="glass-pill"
                        style={{
                          background: 'rgba(34,197,94,0.22)',
                          borderColor: 'rgba(34,197,94,0.6)',
                          color: '#4ade80',
                          fontWeight: 800
                        }}
                        onClick={handleCancelSosAlert}
                      >
                        ✅ Выкл SOS
                      </button>
                    ) : anySosFriend ? (
                      <div style={{ display: 'flex', gap: 4 }}>
                        <button
                          className="glass-pill sos-pill"
                          onClick={() => handleLocateFriend(anySosFriend)}
                        >
                          🆘 {anySosFriend.name}
                        </button>
                        <button
                          className="glass-pill"
                          style={{ padding: '0 10px', color: '#fca5a5', fontWeight: 800 }}
                          onClick={() => handleClearFriendSos(anySosFriend.id, anySosFriend.name)}
                          title="Выключить SOS"
                        >
                          ✕ SOS
                        </button>
                      </div>
                    ) : (
                      <button className="glass-pill" onClick={() => setTab('friends')}>
                        <Users size={15} color="var(--accent)" />
                        <span className="tabular">
                          {friends.filter((f) => f.lat !== null && f.lng !== null).length}
                        </span>
                      </button>
                    )}

                    {!isStandalone && (
                      <button
                        className="glass-pill"
                        onClick={() => setShowInstallGuide(true)}
                        title="Установить на iPhone"
                        aria-label="Установить на iPhone"
                      >
                        <Smartphone size={15} color="var(--accent)" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Drop Rally Mode Prompt */}
                {dropRallyMode && (
                  <div
                    className="glass-pill orange"
                    style={{ justifyContent: 'space-between', width: '100%' }}
                    onClick={() => setDropRallyMode(false)}
                  >
                    <span>📍 Нажми на любую точку на склоне для сбора</span>
                    <X size={16} />
                  </div>
                )}

                {/* Glanceable Telemetry HUD */}
                <div className="telemetry-hud tabular">
                  <div className="hud-speed-block">
                    <div
                      className="hud-speed-val"
                      style={{
                        color:
                          (livePos?.speedKmh ?? 0) >= 55
                            ? 'var(--orange)'
                            : (livePos?.speedKmh ?? 0) >= 25
                              ? 'var(--accent)'
                              : 'var(--text)'
                      }}
                    >
                      {Math.round(livePos?.speedKmh ?? 0)}
                    </div>
                    <div className="hud-speed-unit">
                      км/ч ·{' '}
                      {!gpsActive
                        ? 'gps выкл'
                        : livePos?.state === 'lift'
                          ? 'подъём'
                          : livePos?.state === 'downhill'
                            ? 'спуск'
                            : 'на месте'}
                    </div>
                  </div>
                  <div className="hud-metric">
                    <div className="hud-metric-val">
                      {Math.round(currentSession?.maxSpeedKmh ?? 0)}
                    </div>
                    <div className="hud-metric-lbl">Макс</div>
                  </div>
                  <div className="hud-metric">
                    <div className="hud-metric-val">
                      {livePos?.altitude !== null && livePos?.altitude !== undefined
                        ? Math.round(livePos.altitude)
                        : '—'}
                    </div>
                    <div className="hud-metric-lbl">Высота м</div>
                  </div>
                  <div className="hud-metric">
                    <div className="hud-metric-val" style={{ color: 'var(--accent)' }}>
                      ▼{Math.round(currentSession?.totalVerticalDropM ?? 0)}
                    </div>
                    <div className="hud-metric-lbl">Сброс м</div>
                  </div>
                </div>

                {/* Live Krasnaya Polyana Resort & Open-Trails Filter Ribbon */}
                <div className="resort-ribbon">
                  <button
                    className={`ribbon-pill ${pisteFilter === 'open' ? 'open-active' : ''}`}
                    onClick={() => setPisteFilter((v) => (v === 'open' ? 'all' : 'open'))}
                  >
                    {pisteFilter === 'open' ? '● Только открытые' : `● Открытые (${totalOpenKpTrails})`}
                  </button>
                  <button
                    className={`ribbon-pill ${activeResortFilter === 'krasnaya-polyana' ? 'active' : ''}`}
                    onClick={() =>
                      jumpResortOnRibbon(
                        'krasnaya-polyana',
                        [43.6575, 40.2585],
                        14,
                        'Курорт Красная Поляна'
                      )
                    }
                  >
                    Красная Поляна
                  </button>
                  <button
                    className={`ribbon-pill ${activeResortFilter === 'roza-khutor' ? 'active' : ''}`}
                    onClick={() =>
                      jumpResortOnRibbon('roza-khutor', [43.647, 40.315], 14, 'Роза Хутор')
                    }
                  >
                    Роза Хутор
                  </button>
                  <button
                    className={`ribbon-pill ${activeResortFilter === 'gazprom-laura' ? 'active' : ''}`}
                    onClick={() =>
                      jumpResortOnRibbon('gazprom-laura', [43.695, 40.324], 14, 'Газпром Лаура')
                    }
                  >
                    Лаура
                  </button>
                  <button
                    className={`ribbon-pill ${activeResortFilter === 'gazprom-alpika' ? 'active' : ''}`}
                    onClick={() =>
                      jumpResortOnRibbon('gazprom-alpika', [43.655, 40.289], 14, 'Газпром Альпика')
                    }
                  >
                    Альпика
                  </button>
                  <button
                    className={`ribbon-pill ${activeResortFilter === 'all' ? 'active' : ''}`}
                    onClick={() =>
                      jumpResortOnRibbon('all', [43.662, 40.292], 13, 'Эсто-Садок · все курорты')
                    }
                  >
                    Все склоны
                  </button>
                </div>

                {gpsError && (
                  <div
                    className="glass-pill"
                    style={{
                      fontSize: 12,
                      color: 'var(--amber)',
                      borderColor: 'rgba(245,158,11,0.5)'
                    }}
                  >
                    ⚠️ {gpsError}
                  </div>
                )}
              </div>

              {/* Glove-Friendly Left-Side Zoom +/- Buttons */}
              <div className="map-zoom-controls">
                <button
                  className="map-fab"
                  onClick={() => setZoomRequest({ delta: 1, seq: Date.now() })}
                  title="Приблизить карту"
                  aria-label="Приблизить"
                >
                  <Plus size={22} />
                </button>
                <button
                  className="map-fab"
                  onClick={() => setZoomRequest({ delta: -1, seq: Date.now() })}
                  title="Отдалить карту"
                  aria-label="Отдалить"
                >
                  <Minus size={22} />
                </button>
              </div>

              {/* Glove-Friendly Map Side Controls */}
              <div className="map-side-controls">
                <button
                  className={`map-fab ${gpsActive && followUser ? 'active' : ''}`}
                  onClick={handleCenterOnMe}
                  title="Моя позиция GPS"
                  aria-label="Моя позиция GPS"
                >
                  <LocateFixed size={22} />
                </button>
                {friends.length > 0 && (
                  <button
                    className="map-fab"
                    onClick={handleFitAllFriends}
                    title="Показать всех друзей на карте"
                    aria-label="Показать всех друзей"
                  >
                    <Maximize2 size={20} />
                  </button>
                )}
                <button
                  className="map-fab"
                  onClick={handleCycleLayer}
                  title={`Слой: ${LAYER_LABELS[profile.mapLayer]}`}
                  aria-label="Сменить слой карты"
                >
                  <Layers size={21} />
                </button>
                <button
                  className={`map-fab ${dropRallyMode ? 'orange-active' : ''}`}
                  onClick={() => setDropRallyMode((v) => !v)}
                  title="Поставить точку сбора"
                  aria-label="Поставить точку сбора"
                >
                  <Flag size={20} />
                </button>
                <button
                  className={`map-fab ${profile.sunMode ? 'active' : ''}`}
                  onClick={() => handleUpdateProfile({ sunMode: !profile.sunMode })}
                  title="Режим солнца / ночной"
                  aria-label="Контраст на солнце"
                >
                  {profile.sunMode ? <Moon size={20} /> : <Sun size={20} />}
                </button>
                <button
                  className="map-fab"
                  onClick={() => {
                    if (!gpsActive) startGpsWatch(false);
                    setPocketMode(true);
                  }}
                  title="Режим кармана OLED"
                  aria-label="Режим кармана OLED"
                >
                  <Lock size={19} />
                </button>
              </div>

              {/* Active Target Friend Compass Banner */}
              {selectedFriend && (
                <div className="target-banner">
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 800, fontSize: 14, display: 'flex', gap: 6 }}>
                      <span>{selectedFriend.gear === 'ski' ? '🎿' : '🏂'}</span>
                      <span>{selectedFriend.name}</span>
                      <span className="tabular" style={{ color: 'var(--accent)' }}>
                        {Math.round(selectedFriend.speedKmh)} км/ч
                      </span>
                    </div>
                    <div className="tabular" style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                      {selectedFriendMetrics ? (
                        <>
                          <Compass size={12} style={{ verticalAlign: '-2px' }} />{' '}
                          {formatDistanceRu(selectedFriendMetrics.dist)} (
                          {compassDirectionRu(selectedFriendMetrics.bearing)})
                          {selectedFriendMetrics.altDiff !== null
                            ? ` · ${
                                selectedFriendMetrics.altDiff > 0 ? '▲ +' : '▼ '
                              }${selectedFriendMetrics.altDiff} м`
                            : ''}
                        </>
                      ) : (
                        selectedFriend.currentPiste || 'На склоне'
                      )}
                    </div>
                  </div>
                  <button
                    className="btn btn-ghost btn-sm"
                    onClick={() => setSelectedFriendId(null)}
                    aria-label="Закрыть ориентир"
                  >
                    <X size={16} />
                  </button>
                </div>
              )}

              {/* Massive One-Tap Thumb-Zone Production Action Dock */}
              <div className="map-bottom-dock">
                {isRecording ? (
                  <button className="big-record-btn recording" onClick={stopRecording}>
                    <Square size={20} fill="currentColor" /> Завершить заезд
                  </button>
                ) : (
                  <>
                    <button className="big-record-btn start" onClick={startRecording}>
                      <Play size={21} fill="currentColor" /> Записать трек
                    </button>
                    {!gpsActive ? (
                      <button
                        className="dock-secondary-btn"
                        onClick={forceRequestPreciseGps}
                        title="Запросить точный GPS"
                      >
                        <LocateFixed size={20} color="var(--accent)" />
                        <span>GPS</span>
                      </button>
                    ) : (
                      <button
                        className="dock-secondary-btn"
                        onClick={() => setTab('friends')}
                        title="Группа друзей"
                      >
                        <Users size={20} color="var(--green)" />
                        <span>{roomCode ? `${friends.length}` : 'Группа'}</span>
                      </button>
                    )}
                  </>
                )}
              </div>
            </>
          )}
        </div>

        {/* Live Slopes & Open Trails Tab */}
        {tab === 'slopes' && (
          <SlopesView
            bundle={kpBundle}
            pistes={allPistes}
            lifts={allLifts}
            loading={kpLoading}
            onRefresh={() => refreshKpData(true)}
            onShowResortOnMap={(id, center, zoom) => {
              const found = kpBundle?.resorts.find((r) => r.id === id);
              jumpResortOnRibbon(id, center, zoom, found?.name || 'Красная Поляна');
              setTab('map');
            }}
            onShowItemOnMap={handleShowOfficialItemOnMap}
          />
        )}

        {/* Friends & Live Bidirectional GPS Tab */}
        {tab === 'friends' && (
          <FriendsView
            profile={profile}
            roomCode={roomCode}
            syncStatus={syncStatus}
            gpsActive={gpsActive}
            gpsError={gpsError}
            lastServerAckAt={lastServerAckAt}
            myPosition={
              livePos
                ? {
                    lat: livePos.lat,
                    lng: livePos.lng,
                    altitude: livePos.altitude,
                    speedKmh: livePos.speedKmh,
                    accuracy: livePos.accuracy,
                    pisteName: livePos.pisteName
                  }
                : null
            }
            friends={friends}
            rallyPoints={rallyPoints}
            isAdminStealth={isAdminStealth}
            mySosActive={mySosActive}
            onCancelMySos={handleCancelSosAlert}
            onClearFriendSos={handleClearFriendSos}
            onEnableGps={forceRequestPreciseGps}
            onToggleShareGps={() =>
              handleUpdateProfile({ shareGpsWithFriends: !profile.shareGpsWithFriends })
            }
            onCreateRoom={handleCreateRoom}
            onJoinRoom={handleJoinRoom}
            onLeaveRoom={handleLeaveRoom}
            onKickFriend={handleKickFriend}
            onLocateFriend={handleLocateFriend}
            onFitAllFriends={handleFitAllFriends}
            onSendPing={handleSendPing}
            onStartDropRally={() => {
              setTab('map');
              setDropRallyMode(true);
            }}
            onLocateRally={(rp) => {
              setFollowUser(false);
              setTab('map');
              setFlyToRequest({ lat: rp.lat, lng: rp.lng, zoom: 16, seq: Date.now() });
            }}
            onDeleteRally={handleDeleteRally}
          />
        )}

        {/* Tracks & Analytics Tab */}
        {tab === 'tracks' && (
          <TracksView
            currentSession={currentSession}
            savedSessions={savedSessions}
            viewingSessionId={viewingSessionId}
            isRecording={isRecording}
            onStartRecording={() => {
              setTab('map');
              startRecording();
            }}
            onSelectSessionToMap={(session) => {
              setViewingSessionId(session.id);
              setTab('map');
              setFollowUser(false);
              const mid = session.points[Math.floor(session.points.length / 2)];
              if (mid) {
                setFlyToRequest({ lat: mid.lat, lng: mid.lng, zoom: 14, seq: Date.now() });
              }
            }}
            onDeleteSession={async (id) => {
              await deleteSessionFromDb(id);
              setSavedSessions(await loadAllSessionsFromDb());
              if (viewingSessionId === id) setViewingSessionId(null);
            }}
          />
        )}

        {/* iPhone & Settings Tab */}
        {tab === 'settings' && (
          <SettingsView
            profile={profile}
            isStandalone={isStandalone}
            wakeLockSupported={wakeLockSupported}
            wakeLockActive={wakeLockActive}
            gpsActive={gpsActive}
            gpsError={gpsError}
            myPosition={
              livePos
                ? {
                    lat: livePos.lat,
                    lng: livePos.lng,
                    altitude: livePos.altitude,
                    accuracy: livePos.accuracy
                  }
                : null
            }
            pisteCount={allPistes.length}
            liftCount={allLifts.length}
            offlineCacheProgress={offlineCacheProgress}
            onUpdateProfile={handleUpdateProfile}
            onForceRequestGps={forceRequestPreciseGps}
            onOpenInstallGuide={() => setShowInstallGuide(true)}
            onOpenPocketMode={() => {
              if (!gpsActive) startGpsWatch(false);
              setPocketMode(true);
            }}
            onSelectResort={handleSelectResortPreset}
            onPrecacheOffline={handlePrecacheOffline}
          />
        )}
      </div>

      {/* 5-Tab Native iOS Bottom Bar */}
      <nav className="tab-bar" aria-label="Основная навигация">
        <button className={`tab-btn ${tab === 'map' ? 'active' : ''}`} onClick={() => setTab('map')}>
          <MapIcon size={21} />
          <span>Карта</span>
        </button>
        <button
          className={`tab-btn ${tab === 'slopes' ? 'active' : ''}`}
          onClick={() => setTab('slopes')}
        >
          <Mountain size={21} />
          <span>Трассы</span>
        </button>
        <button
          className={`tab-btn ${tab === 'friends' ? 'active' : ''}`}
          onClick={() => setTab('friends')}
        >
          <Users size={21} />
          <span>Друзья</span>
          {friends.length > 0 && <span className="tab-badge">{friends.length}</span>}
        </button>
        <button
          className={`tab-btn ${tab === 'tracks' ? 'active' : ''}`}
          onClick={() => setTab('tracks')}
        >
          <Activity size={21} />
          <span>Треки</span>
        </button>
        <button
          className={`tab-btn ${tab === 'settings' ? 'active' : ''}`}
          onClick={() => setTab('settings')}
        >
          <Settings size={21} />
          <span>iPhone</span>
        </button>
      </nav>

      {/* Modals & OLED Pocket / Ultra-Low-Power Alert Shield */}
      {(pocketMode || sosAlertMode) && (
        <PocketModeOverlay
          speedKmh={livePos?.speedKmh ?? 0}
          maxSpeedKmh={currentSession?.maxSpeedKmh ?? 0}
          altitude={livePos?.altitude ?? null}
          verticalDropM={currentSession?.totalVerticalDropM ?? 0}
          pisteName={livePos?.pisteName || resortName}
          isRecording={isRecording}
          roomCode={roomCode}
          friendsCount={friends.length}
          alertMode={sosAlertMode}
          alertStatusText={alertStatusText}
          trackingSpeedMode={profile.trackingSpeedMode}
          onChangeTrackingMode={(mode) => {
            handleUpdateProfile({
              trackingSpeedMode: mode,
              batteryMode: mode === 'slow' ? 'eco' : 'accurate'
            });
            showToast(
              mode === 'slow'
                ? '🔋 Режим SLOW: GPS раз в 15с в движении / 3м на месте'
                : '⚡ Режим FAST: активный трек (GPS раз в 5с)'
            );
          }}
          lat={livePos?.lat ?? null}
          lng={livePos?.lng ?? null}
          batteryLevel={batteryLevel}
          sirenOn={sirenOn}
          onToggleSiren={() => {
            if (sirenOn) {
              stopLoudAlertSiren();
              setSirenOn(false);
            } else {
              startLoudAlertSiren(60000);
              setSirenOn(true);
            }
          }}
          onUnlock={() => {
            if (sosAlertMode) {
              handleCancelSosAlert();
            } else {
              setPocketMode(false);
            }
          }}
        />
      )}
      {incomingAlert && (
        <IncomingAlertModal
          alert={incomingAlert}
          distanceText={
            livePos && incomingAlert.lat !== null && incomingAlert.lng !== null
              ? formatDistanceRu(
                  haversineMeters(livePos.lat, livePos.lng, incomingAlert.lat, incomingAlert.lng)
                )
              : null
          }
          onLocate={() => {
            stopLoudAlertSiren();
            if (incomingAlert.lat !== null && incomingAlert.lng !== null) {
              setSelectedFriendId(incomingAlert.riderId);
              setFollowUser(false);
              setTab('map');
              setFlyToRequest({
                lat: incomingAlert.lat,
                lng: incomingAlert.lng,
                zoom: 16,
                seq: Date.now()
              });
            }
            setIncomingAlert(null);
          }}
          onDismiss={() => {
            stopLoudAlertSiren();
            setIncomingAlert(null);
          }}
        />
      )}
      {showInstallGuide && <InstallSheet onClose={() => setShowInstallGuide(false)} />}
      {pendingInviteCode && (
        <JoinGroupSheet
          roomCode={pendingInviteCode}
          initialName={profile.name}
          initialGear={profile.gear}
          initialColor={profile.color}
          onConfirm={handleConfirmInviteJoin}
          onClose={() => setPendingInviteCode('')}
        />
      )}
      {pendingRallyCoords && (
        <RallySheet
          lat={pendingRallyCoords.lat}
          lng={pendingRallyCoords.lng}
          onConfirm={handleConfirmRally}
          onClose={() => {
            setPendingRallyCoords(null);
            setDropRallyMode(false);
          }}
        />
      )}
    </div>
  );
};
