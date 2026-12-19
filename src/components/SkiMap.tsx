import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet-rotate';
import { Compass, RotateCcw, RotateCw } from 'lucide-react';
import { difficultyColor, difficultyLabelRu, formatRelativeTimeRu, speedToColor } from '../engine/geo';
import type {
  MapLayerMode,
  PisteFeature,
  PisteFilterMode,
  PisteStatus,
  RallyPoint,
  ResortLandmark,
  RiderTelemetry,
  TrackPoint
} from '../types';

interface SkiMapProps {
  center: [number, number];
  zoom: number;
  layerMode: MapLayerMode;
  pisteFilter: PisteFilterMode;
  activeResortFilter: string; // 'all' or resort id
  userPos: { lat: number; lng: number; heading: number; accuracy: number | null } | null;
  followUser: boolean;
  onUserDragMap: () => void;
  trackPoints: TrackPoint[];
  pistes: PisteFeature[];
  lifts: PisteFeature[];
  landmarks: ResortLandmark[];
  highlightedPisteId: string | null;
  friends: RiderTelemetry[];
  rallyPoints: RallyPoint[];
  selectedFriendId: string | null;
  onSelectFriend: (id: string | null) => void;
  dropRallyMode: boolean;
  onMapTapForRally: (lat: number, lng: number) => void;
  flyToRequest: { lat: number; lng: number; zoom?: number; seq: number } | null;
  fitBoundsRequest: { points: [number, number][]; seq: number } | null;
  zoomRequest: { delta: number; seq: number } | null;
}

function escapeHtml(s: string): string {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function statusBadgeHtml(status: PisteStatus, schedule?: string): string {
  if (status === 'open') {
    return `<span style="display:inline-flex;align-items:center;gap:5px;padding:2px 8px;border-radius:999px;background:rgba(34,197,94,0.2);color:#4ade80;font-weight:800;font-size:11px">● Открыта сейчас</span>${
      schedule ? `<div style="margin-top:3px;font-size:11px;opacity:0.85">${escapeHtml(schedule)}</div>` : ''
    }`;
  }
  if (status === 'planned') {
    return `<span style="display:inline-flex;align-items:center;gap:5px;padding:2px 8px;border-radius:999px;background:rgba(245,158,11,0.22);color:#fbbf24;font-weight:800;font-size:11px">● Планируется сегодня</span>${
      schedule ? `<div style="margin-top:3px;font-size:11px;opacity:0.85">${escapeHtml(schedule)}</div>` : ''
    }`;
  }
  if (status === 'closed') {
    return `<span style="display:inline-flex;align-items:center;gap:5px;padding:2px 8px;border-radius:999px;background:rgba(244,63,94,0.22);color:#fb7185;font-weight:800;font-size:11px">● Закрыта</span>${
      schedule ? `<div style="margin-top:3px;font-size:11px;opacity:0.85">${escapeHtml(schedule)}</div>` : ''
    }`;
  }
  return `<span style="display:inline-flex;align-items:center;gap:5px;padding:2px 8px;border-radius:999px;background:rgba(148,163,184,0.2);color:#cbd5e1;font-weight:700;font-size:11px">Статус по курорту</span>`;
}

function resortNameRu(id: string): string {
  switch (id) {
    case 'krasnaya-polyana':
      return 'Курорт Красная Поляна';
    case 'roza-khutor':
      return 'Роза Хутор';
    case 'gazprom-laura':
      return 'Газпром Лаура';
    case 'gazprom-alpika':
      return 'Газпром Альпика';
    default:
      return 'Склон';
  }
}

function liftTypeRu(t?: string): string {
  switch (t) {
    case 'gondola':
      return 'Гондольная канатка';
    case 'chair_lift':
      return 'Кресельный подъёмник';
    case 'cable_car':
      return 'Маятниковая канатка';
    case 'drag_lift':
    case 't-bar':
    case 'platter':
    case 'rope_tow':
      return 'Бугельный подъёмник';
    case 'magic_carpet':
      return 'Траволатор';
    case 'mixed_lift':
      return 'Комбинированный подъёмник';
    default:
      return 'Канатная дорога';
  }
}

export const SkiMap: React.FC<SkiMapProps> = ({
  center,
  zoom,
  layerMode,
  pisteFilter,
  activeResortFilter,
  userPos,
  followUser,
  onUserDragMap,
  trackPoints,
  pistes,
  lifts,
  landmarks,
  highlightedPisteId,
  friends,
  rallyPoints,
  selectedFriendId,
  onSelectFriend,
  dropRallyMode,
  onMapTapForRally,
  flyToRequest,
  fitBoundsRequest,
  zoomRequest
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const baseLayersRef = useRef<L.TileLayer[]>([]);
  const pistesLayerRef = useRef<L.LayerGroup | null>(null);
  const liftsLayerRef = useRef<L.LayerGroup | null>(null);
  const labelsLayerRef = useRef<L.LayerGroup | null>(null);
  const landmarksLayerRef = useRef<L.LayerGroup | null>(null);
  const trackLayerRef = useRef<L.LayerGroup | null>(null);
  const friendsLayerRef = useRef<L.LayerGroup | null>(null);
  const rallyLayerRef = useRef<L.LayerGroup | null>(null);
  const compassLayerRef = useRef<L.LayerGroup | null>(null);
  const userMarkerRef = useRef<L.Marker | null>(null);
  const accuracyCircleRef = useRef<L.Circle | null>(null);

  const [currentZoom, setCurrentZoom] = useState<number>(zoom);
  const [bearing, setBearing] = useState<number>(0);

  const dropRallyRef = useRef(dropRallyMode);
  dropRallyRef.current = dropRallyMode;
  const onRallyTapRef = useRef(onMapTapForRally);
  onRallyTapRef.current = onMapTapForRally;
  const onDragRef = useRef(onUserDragMap);
  onDragRef.current = onUserDragMap;

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center,
      zoom,
      minZoom: 10,
      maxZoom: 18,
      zoomControl: false,
      attributionControl: true,
      // Single GPU-accelerated Canvas renderer for all 400+ trails & lifts (60fps on iPhone!)
      preferCanvas: true,
      renderer: L.canvas({ padding: 0.6 }),
      rotate: true,
      // Disable 2-finger touchRotate so iPhone pinch-zoom is 100% pure & silky without twitching
      touchRotate: false,
      shiftKeyRotate: false,
      rotateControl: false,
      bearing: 0,
      touchZoom: true,
      bounceAtZoomLimits: false,
      scrollWheelZoom: true,
      doubleClickZoom: true,
      // Continuous smooth fractional zoom & native-like iOS inertia
      zoomSnap: 0,
      zoomDelta: 0.75,
      inertia: true,
      inertiaDeceleration: 2400,
      inertiaMaxSpeed: 1800,
      wheelDebounceTime: 30,
      wheelPxPerZoomLevel: 70,
      fadeAnimation: false,
      zoomAnimation: true,
      markerZoomAnimation: true
    } as L.MapOptions & {
      rotate?: boolean;
      touchRotate?: boolean;
      shiftKeyRotate?: boolean;
      rotateControl?: boolean;
      bearing?: number;
    });

    pistesLayerRef.current = L.layerGroup().addTo(map);
    liftsLayerRef.current = L.layerGroup().addTo(map);
    labelsLayerRef.current = L.layerGroup().addTo(map);
    landmarksLayerRef.current = L.layerGroup().addTo(map);
    trackLayerRef.current = L.layerGroup().addTo(map);
    compassLayerRef.current = L.layerGroup().addTo(map);
    rallyLayerRef.current = L.layerGroup().addTo(map);
    friendsLayerRef.current = L.layerGroup().addTo(map);

    map.on('dragstart', () => onDragRef.current());
    map.on('zoomend', () => setCurrentZoom(map.getZoom()));
    map.on('rotate', () => {
      const m = map as L.Map & { getBearing?: () => number; setBearing?: (deg: number) => void };
      if (typeof m.getBearing === 'function') {
        let b = ((m.getBearing() % 360) + 360) % 360;
        if (b > 180) b -= 360; // normalize to -180..+180
        if (b > 60) {
          b = 60;
          m.setBearing?.(60);
        } else if (b < -60) {
          b = -60;
          m.setBearing?.(-60);
        }
        setBearing(Math.round(b));
      }
    });
    map.on('click', (e: L.LeafletMouseEvent) => {
      if (dropRallyRef.current) {
        onRallyTapRef.current(e.latlng.lat, e.latlng.lng);
      }
    });

    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Switch Base Cartography (Winter Alpine Relief / Satellite / Topo)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    for (const layer of baseLayersRef.current) {
      map.removeLayer(layer);
    }
    baseLayersRef.current = [];

    const tileOpts: L.TileLayerOptions = {
      maxZoom: 18,
      keepBuffer: 4,
      updateWhenZooming: false,
      updateWhenIdle: true
    };

    if (layerMode === 'satellite') {
      const sat = L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        { ...tileOpts, attribution: 'Esri Satellite · OSM' }
      ).addTo(map);
      baseLayersRef.current.push(sat);
    } else if (layerMode === 'topo') {
      const openTopo = L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {
        ...tileOpts,
        maxNativeZoom: 17,
        subdomains: ['a', 'b', 'c'],
        attribution: 'OpenTopoMap · OSM'
      }).addTo(map);
      baseLayersRef.current.push(openTopo);
    } else {
      // Fast global CDN alpine topographic relief (instant tiles on mobile 4G, crisp contours & forests, zero flicker)
      const alpineCdn = L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
        { ...tileOpts, attribution: 'Esri Alpine Topo · OSM' }
      ).addTo(map);
      baseLayersRef.current.push(alpineCdn);
    }
  }, [layerMode]);

  // Render High-Precision Vector Ski Pistes (decoupled from zoom so pinch/wheel zoom runs at silky 60fps!)
  useEffect(() => {
    const pGroup = pistesLayerRef.current;
    if (!pGroup) return;
    pGroup.clearLayers();

    const filtered = pistes.filter((f) => {
      if (activeResortFilter !== 'all' && f.resort !== activeResortFilter) return false;
      if (pisteFilter === 'open' && f.status === 'closed') return false;
      return true;
    });

    const orderRank: Record<PisteStatus, number> = { closed: 0, unknown: 1, planned: 2, open: 3 };
    const sorted = [...filtered].sort((a, b) => (orderRank[a.status] || 0) - (orderRank[b.status] || 0));

    // Draw crisp Aibga Ridge spine (Хребет Аибга) so riders always see the main mountain crest
    const aibgaRidgeCoords: [number, number][] = [
      [43.6285, 40.2365], // Аибга-1 / Западный гребень
      [43.6338, 40.2535], // Чёрная Пирамида 2375 м
      [43.6332, 40.2675], // Цирк-2 / Восточный гребень 2300 м
      [43.6345, 40.2855], // Альпика / Приют Ветров 2256 м
      [43.6258, 40.3025], // Роза Пик 2320 м
      [43.6122, 40.3265]  // Каменный Столб 2509 м
    ];
    L.polyline(aibgaRidgeCoords, {
      color: layerMode === 'satellite' ? '#f8fafc' : '#334155',
      weight: 2.2,
      opacity: 0.72,
      dashArray: '6 5',
      interactive: false
    }).addTo(pGroup);

    const ridgeBadge = L.divIcon({
      className: '',
      iconSize: [0, 0],
      html: `<div style="transform:translate(-50%,-50%);white-space:nowrap;padding:2px 8px;border-radius:999px;background:rgba(15,23,42,0.82);color:#e2e8f0;font-size:10.5px;font-weight:800;letter-spacing:0.04em;border:1px solid rgba(255,255,255,0.28);box-shadow:0 2px 8px rgba(0,0,0,0.45)">⛰ ХРЕБЕТ АИБГА · 2375 м</div>`
    });
    L.marker([43.6338, 40.262], { icon: ridgeBadge, interactive: false, zIndexOffset: 240 }).addTo(pGroup);

    const casingColor = layerMode === 'satellite' ? 'rgba(255,255,255,0.92)' : 'rgba(15,23,42,0.78)';

    for (const f of sorted) {
      const isHighlighted = f.id === highlightedPisteId;
      const isClosed = f.status === 'closed';
      const isOpen = f.status === 'open';
      const isPlanned = f.status === 'planned';
      const color = difficultyColor(f.difficulty);

      const popupHtml = `<div style="font-size:13px;line-height:1.45;min-width:190px">
        <div style="font-size:11px;opacity:0.75;margin-bottom:2px">${escapeHtml(resortNameRu(f.resort))}</div>
        <div style="font-weight:800;font-size:15px;display:flex;align-items:center;gap:6px;margin-bottom:5px">
          <span style="width:10px;height:10px;border-radius:50%;background:${color};border:1.5px solid #fff;display:inline-block"></span>
          ${escapeHtml(f.name)}
        </div>
        <div style="margin-bottom:6px">${statusBadgeHtml(f.status, f.schedule)}</div>
        <div style="font-size:12px;opacity:0.9">
          Сложность: <b>${difficultyLabelRu(f.difficulty)}</b>${
            f.officialLengthM || f.lengthM
              ? ` · <b>${Math.round(f.officialLengthM || f.lengthM || 0)} м</b>`
              : ''
          }${f.officialDropM ? ` · ▼ <b>${f.officialDropM} м</b>` : ''}${f.lit ? ' · 🌙 Вечернее' : ''}
        </div>
        ${f.source ? `<div style="margin-top:4px;font-size:10px;opacity:0.6">Источник: ${escapeHtml(f.source)}</div>` : ''}
      </div>`;

      if (isHighlighted) {
        L.polyline(f.coords, {
          color: '#38bdf8',
          weight: 13,
          opacity: 0.45,
          lineCap: 'round',
          lineJoin: 'round',
          interactive: false
        }).addTo(pGroup);
      }

      // Sleek, terrain-hugging ski trails with crisp contrast casing (readable on small phone screens)
      L.polyline(f.coords, {
        color: casingColor,
        weight: isHighlighted ? 9 : 5.2,
        opacity: isHighlighted ? 0.96 : 0.85,
        smoothFactor: 0.4,
        lineCap: 'round',
        lineJoin: 'round',
        interactive: false
      }).addTo(pGroup);

      const core = L.polyline(f.coords, {
        color,
        weight: isHighlighted ? 5.6 : 3.2,
        opacity: 1,
        smoothFactor: 0.4,
        dashArray: f.difficulty === 'freeride' ? '7 5' : undefined,
        lineCap: 'round',
        lineJoin: 'round'
      });
      core.bindPopup(popupHtml);
      core.addTo(pGroup);
    }
  }, [pistes, pisteFilter, activeResortFilter, highlightedPisteId, layerMode]);

  // Separate lightweight trail name labels layer (shows cleanly when zoomed in >= 15)
  useEffect(() => {
    const lblGroup = labelsLayerRef.current;
    if (!lblGroup) return;
    lblGroup.clearLayers();
    if (currentZoom < 15) return;

    const placedLabelCoords: [number, number][] = [];
    const seenLabelNames = new Set<string>();

    for (const f of pistes) {
      if (activeResortFilter !== 'all' && f.resort !== activeResortFilter) continue;
      if (f.status === 'closed' && f.id !== highlightedPisteId) continue;
      if (pisteFilter === 'open' && f.status === 'closed') continue;

      const generic = ['Спуск', 'Трасса', 'Сноупарк'].includes(f.name);
      if (generic || (f.lengthM || 0) < 220) continue;

      const nameKey = `${f.resort}:${f.name}`;
      if (seenLabelNames.has(nameKey)) continue;

      const mid = f.coords[Math.floor(f.coords.length / 2)];
      const tooClose = placedLabelCoords.some(
        ([la, ln]) => Math.abs(la - mid[0]) < 0.0024 && Math.abs(ln - mid[1]) < 0.0038
      );
      if (tooClose && f.id !== highlightedPisteId) continue;

      seenLabelNames.add(nameKey);
      placedLabelCoords.push(mid);
      const color = difficultyColor(f.difficulty);
      const statusDot =
        f.status === 'open'
          ? '<span style="color:#4ade80">●</span>'
          : f.status === 'planned'
            ? '<span style="color:#fbbf24">●</span>'
            : '';
      const shieldIcon = L.divIcon({
        className: '',
        iconSize: [0, 0],
        html: `<div class="sf-piste-label" style="border-color:${color}">
          <span class="sf-piste-dot" style="background:${color}"></span>
          <span>${escapeHtml(f.name)}</span>
          ${statusDot}
        </div>`
      });
      L.marker(mid, { icon: shieldIcon, interactive: false, zIndexOffset: 200 }).addTo(lblGroup);
    }
  }, [pistes, pisteFilter, activeResortFilter, highlightedPisteId, currentZoom]);

  // Render Aerial Lifts (Gondolas, Chairlifts, Drag Lifts)
  useEffect(() => {
    const group = liftsLayerRef.current;
    if (!group) return;
    group.clearLayers();

    const filtered = lifts.filter((l) => {
      if (activeResortFilter !== 'all' && l.resort !== activeResortFilter) return false;
      if (pisteFilter === 'open' && l.status === 'closed') return false;
      return true;
    });

    for (const l of filtered) {
      const isClosed = l.status === 'closed';
      const isOpen = l.status === 'open';
      const isPlanned = l.status === 'planned';
      const isHighlighted = l.id === highlightedPisteId;
      const strokeColor = isOpen
        ? '#10b981'
        : isPlanned
          ? '#f59e0b'
          : isClosed
            ? '#64748b'
            : '#1e293b';

      const popupHtml = `<div style="font-size:13px;line-height:1.45;min-width:185px">
        <div style="font-size:11px;opacity:0.75">${escapeHtml(resortNameRu(l.resort))}</div>
        <div style="font-weight:800;font-size:15px;margin:2px 0 5px">🚡 ${escapeHtml(l.name)}</div>
        <div style="margin-bottom:5px">${statusBadgeHtml(l.status, l.schedule)}</div>
        <div style="font-size:12px;opacity:0.9">${liftTypeRu(l.liftType)}${
          l.lengthM ? ` · <b>${l.lengthM} м</b>` : ''
        }</div>
      </div>`;

      // White under-stroke for cable clarity on satellite
      if (!isClosed) {
        L.polyline(l.coords, {
          color: '#ffffff',
          weight: isHighlighted ? 7 : 4.2,
          opacity: 0.78,
          interactive: false
        }).addTo(group);
      }

      const cable = L.polyline(l.coords, {
        color: strokeColor,
        weight: isHighlighted ? 4.2 : isClosed ? 1.8 : 2.6,
        opacity: isClosed ? 0.45 : 0.95,
        dashArray: isClosed ? '4 6' : '9 5'
      });
      cable.bindPopup(popupHtml);
      cable.addTo(group);

      // Start & top terminal circles
      if (!isClosed && l.coords.length >= 2) {
        for (const pt of [l.coords[0], l.coords[l.coords.length - 1]]) {
          L.circleMarker(pt, {
            radius: 3.5,
            color: '#ffffff',
            weight: 1.5,
            fillColor: strokeColor,
            fillOpacity: 1,
            interactive: false
          }).addTo(group);
        }
      }
    }
  }, [lifts, pisteFilter, activeResortFilter, highlightedPisteId]);

  // Render Key Alpine Stations & Peaks (Elevation Pills)
  useEffect(() => {
    const group = landmarksLayerRef.current;
    if (!group) return;
    group.clearLayers();

    const visible = landmarks.filter(
      (lm) => activeResortFilter === 'all' || lm.resort === activeResortFilter
    );

    for (const lm of visible) {
      const icon = L.divIcon({
        className: '',
        iconSize: [0, 0],
        html: `<div class="sf-landmark ${lm.kind === 'peak' ? 'peak' : 'station'}">
          <span>${lm.kind === 'peak' ? '⛰' : '🚡'}</span>
          <span>${escapeHtml(lm.name)}</span>
          <span class="sf-landmark-ele">${lm.ele} м</span>
        </div>`
      });
      L.marker([lm.lat, lm.lng], { icon, interactive: false, zIndexOffset: 320 }).addTo(group);
    }
  }, [landmarks, activeResortFilter]);

  // Render User Speed-Colored GPS Track
  useEffect(() => {
    const group = trackLayerRef.current;
    if (!group) return;
    group.clearLayers();
    if (trackPoints.length < 2) return;

    let segCoords: [number, number][] = [[trackPoints[0].lat, trackPoints[0].lng]];
    let segColor = speedToColor(trackPoints[0].speedKmh, trackPoints[0].state);
    let segLift = trackPoints[0].state === 'lift';

    const flush = () => {
      if (segCoords.length < 2) return;
      if (!segLift) {
        L.polyline(segCoords, {
          color: '#071321',
          weight: 9,
          opacity: 0.55,
          lineCap: 'round',
          lineJoin: 'round',
          interactive: false
        }).addTo(group);
      }
      L.polyline(segCoords, {
        color: segColor,
        weight: segLift ? 3.5 : 5.5,
        opacity: segLift ? 0.72 : 1,
        dashArray: segLift ? '6 6' : undefined,
        lineCap: 'round',
        lineJoin: 'round',
        interactive: false
      }).addTo(group);
    };

    for (let i = 1; i < trackPoints.length; i++) {
      const pt = trackPoints[i];
      const c = speedToColor(pt.speedKmh, pt.state);
      const isLift = pt.state === 'lift';
      if (c === segColor && isLift === segLift) {
        segCoords.push([pt.lat, pt.lng]);
      } else {
        segCoords.push([pt.lat, pt.lng]);
        flush();
        segCoords = [[pt.lat, pt.lng]];
        segColor = c;
        segLift = isLift;
      }
    }
    flush();
  }, [trackPoints]);

  // Render Live User GPS Marker
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!userPos) {
      if (userMarkerRef.current) {
        map.removeLayer(userMarkerRef.current);
        userMarkerRef.current = null;
      }
      if (accuracyCircleRef.current) {
        map.removeLayer(accuracyCircleRef.current);
        accuracyCircleRef.current = null;
      }
      return;
    }

    const latlng: [number, number] = [userPos.lat, userPos.lng];
    const icon = L.divIcon({
      className: '',
      iconSize: [44, 44],
      iconAnchor: [22, 22],
      html: `<div class="sf-user-marker" style="transform: rotate(${userPos.heading || 0}deg)">
        <div class="sf-user-pulse"></div>
        <div class="sf-user-arrow"></div>
        <div class="sf-user-dot"></div>
      </div>`
    });

    if (!userMarkerRef.current) {
      userMarkerRef.current = L.marker(latlng, { icon, zIndexOffset: 950 }).addTo(map);
    } else {
      userMarkerRef.current.setLatLng(latlng);
      userMarkerRef.current.setIcon(icon);
    }

    if (userPos.accuracy && userPos.accuracy < 150) {
      if (!accuracyCircleRef.current) {
        accuracyCircleRef.current = L.circle(latlng, {
          radius: userPos.accuracy,
          color: '#0284c7',
          fillColor: '#38bdf8',
          fillOpacity: 0.16,
          weight: 1.2,
          interactive: false
        }).addTo(map);
      } else {
        accuracyCircleRef.current.setLatLng(latlng);
        accuracyCircleRef.current.setRadius(userPos.accuracy);
      }
    }

    if (followUser) {
      const curCenter = map.getCenter();
      // Avoid micro-jitter panning on every 1s GPS tick when user barely moved (< 12m)
      if (curCenter.distanceTo(latlng) > 12) {
        map.panTo(latlng, { animate: true, duration: 0.45, easeLinearity: 0.25 });
      }
    }
  }, [userPos, followUser]);

  // Render Live Friends Markers
  useEffect(() => {
    const group = friendsLayerRef.current;
    if (!group) return;
    group.clearLayers();

    for (const f of friends) {
      if (f.lat === null || f.lng === null) continue;
      const isSelected = f.id === selectedFriendId;
      const stale = !f.online || Date.now() - f.updatedAt > 90000;
      if (Array.isArray(f.recentTrack) && f.recentTrack.length >= 2) {
        L.polyline(f.recentTrack, {
          color: f.sos ? '#ef4444' : f.color || '#38bdf8',
          weight: isSelected ? 4.5 : 3,
          opacity: stale ? 0.35 : 0.72,
          dashArray: '6 6',
          interactive: false
        }).addTo(group);
      }
      const gearEmoji = f.gear === 'ski' ? '🎿' : '🏂';
      const speedBadge = f.speedKmh >= 3 ? ` · ${Math.round(f.speedKmh)}` : '';

      const icon = L.divIcon({
        className: '',
        iconSize: [0, 0],
        html: `<div class="sf-friend-pin">
          <div class="sf-friend-bubble ${stale ? 'stale' : ''} ${f.sos ? 'sos' : ''}" style="background:${escapeHtml(
            f.color
          )};${isSelected ? 'transform:scale(1.12);box-shadow:0 0 0 3px #38bdf8,0 6px 20px rgba(0,0,0,0.6);' : ''}">
            <span>${f.sos ? '🆘' : gearEmoji}</span>
            <span>${escapeHtml(f.name)}${speedBadge}</span>
          </div>
          <div class="sf-friend-stem"></div>
        </div>`
      });

      const marker = L.marker([f.lat, f.lng], {
        icon,
        zIndexOffset: f.sos ? 1000 : isSelected ? 880 : 720
      });

      marker.on('click', () => onSelectFriend(f.id));
      marker.bindPopup(
        `<div style="font-size:13px;line-height:1.45;min-width:175px">
          <div style="font-weight:800;font-size:14px">${gearEmoji} ${escapeHtml(f.name)} ${
            f.sos ? '<span style="color:#fb7185">• SOS!</span>' : ''
          }</div>
          <div style="margin-top:4px">Скорость: <b>${Math.round(f.speedKmh)} км/ч</b>${
            f.altitude !== null ? ` · Высота: <b>${Math.round(f.altitude)} м</b>` : ''
          }</div>
          ${f.currentPiste ? `<div>Трасса: <b>${escapeHtml(f.currentPiste)}</b></div>` : ''}
          ${f.statusNote ? `<div style="margin-top:4px;color:#7dd3fc">«${escapeHtml(f.statusNote)}»</div>` : ''}
          <div style="margin-top:4px;font-size:11px;opacity:0.75">GPS: ${formatRelativeTimeRu(
            f.updatedAt
          )}${stale ? ' (последняя точка)' : ''}</div>
        </div>`
      );
      marker.addTo(group);
    }
  }, [friends, selectedFriendId, onSelectFriend]);

  // Render Rally Points
  useEffect(() => {
    const group = rallyLayerRef.current;
    if (!group) return;
    group.clearLayers();

    for (const rp of rallyPoints) {
      const icon = L.divIcon({
        className: '',
        iconSize: [0, 0],
        html: `<div class="sf-rally-pin">
          <div class="sf-rally-badge">📍 ${escapeHtml(rp.title)}${rp.etaText ? ` · ${escapeHtml(rp.etaText)}` : ''}</div>
          <div class="sf-friend-stem"></div>
        </div>`
      });

      L.marker([rp.lat, rp.lng], { icon, zIndexOffset: 790 })
        .bindPopup(
          `<div style="font-size:13px;line-height:1.45">
            <div style="font-weight:800;color:#fb923c">📍 ${escapeHtml(rp.title)}</div>
            ${rp.note ? `<div style="margin-top:4px">${escapeHtml(rp.note)}</div>` : ''}
            <div style="margin-top:5px;font-size:11px;opacity:0.75">Поставил: ${escapeHtml(rp.authorName)}${
              rp.etaText ? ` · Время: ${escapeHtml(rp.etaText)}` : ''
            }</div>
          </div>`
        )
        .addTo(group);
    }
  }, [rallyPoints]);

  // Render Live Compass Line to Selected Friend
  useEffect(() => {
    const group = compassLayerRef.current;
    if (!group) return;
    group.clearLayers();

    if (!userPos || !selectedFriendId) return;
    const friend = friends.find((f) => f.id === selectedFriendId);
    if (!friend || friend.lat === null || friend.lng === null) return;

    L.polyline(
      [
        [userPos.lat, userPos.lng],
        [friend.lat, friend.lng]
      ],
      {
        color: friend.sos ? '#f43f5e' : '#0284c7',
        weight: 3.5,
        dashArray: '8 8',
        opacity: 0.92,
        interactive: false
      }
    ).addTo(group);
  }, [userPos, friends, selectedFriendId]);

  // Handle explicit flyTo requests
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !flyToRequest) return;
    map.flyTo([flyToRequest.lat, flyToRequest.lng], flyToRequest.zoom ?? map.getZoom(), {
      duration: 0.7
    });
  }, [flyToRequest]);

  // Handle glove-friendly + / - zoom buttons cleanly
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !zoomRequest) return;
    const target = Math.max(10, Math.min(18, map.getZoom() + zoomRequest.delta));
    map.setZoom(target, { animate: true });
  }, [zoomRequest]);

  // Handle Fit-All-Group bounds
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !fitBoundsRequest || fitBoundsRequest.points.length === 0) return;
    if (fitBoundsRequest.points.length === 1) {
      map.flyTo(fitBoundsRequest.points[0], 15, { duration: 0.7 });
      return;
    }
    const bounds = L.latLngBounds(fitBoundsRequest.points);
    map.fitBounds(bounds, { padding: [70, 120], maxZoom: 16, animate: true });
  }, [fitBoundsRequest]);

  const clampBearing = (deg: number) => Math.max(-60, Math.min(60, Math.round(deg)));

  const applyBearing = (deg: number) => {
    const clamped = clampBearing(deg);
    const m = mapRef.current as (L.Map & { setBearing?: (d: number) => void }) | null;
    if (m && typeof m.setBearing === 'function') {
      m.setBearing(clamped);
    }
    setBearing(clamped);
  };

  // MacBook smooth compass rotation: Right-Click + Drag OR Shift/Option + Drag (clamped ±60° so map never lays sideways)
  const rotDragRef = useRef<{ active: boolean; startX: number; startBearing: number } | null>(null);

  const handleRotPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button === 2 || e.altKey || e.shiftKey) {
      e.preventDefault();
      e.stopPropagation();
      rotDragRef.current = { active: true, startX: e.clientX, startBearing: bearing };
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    }
  };

  const handleRotPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = rotDragRef.current;
    if (!st?.active) return;
    e.preventDefault();
    const dx = e.clientX - st.startX;
    applyBearing(st.startBearing + dx * 0.45);
  };

  const handleRotPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (rotDragRef.current?.active) {
      rotDragRef.current = null;
      try {
        (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
      } catch {
        // ignore
      }
    }
  };

  return (
    <div
      style={{ position: 'relative', width: '100%', height: '100%' }}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDownCapture={handleRotPointerDown}
      onPointerMoveCapture={handleRotPointerMove}
      onPointerUpCapture={handleRotPointerUp}
      onPointerCancelCapture={handleRotPointerUp}
    >
      <div
        ref={containerRef}
        className="map-canvas"
        style={{ cursor: dropRallyMode ? 'crosshair' : 'grab' }}
      />
      {/* Clamped ±60° Compass Rotation Control (never tilts sideways!) */}
      <div
        style={{
          position: 'absolute',
          left: 12,
          bottom: 168,
          zIndex: 920,
          display: 'flex',
          flexDirection: 'row',
          gap: 6,
          pointerEvents: 'auto'
        }}
      >
        <button
          type="button"
          className="map-fab"
          style={{ width: 40, height: 40 }}
          onClick={() => applyBearing(bearing - 15)}
          disabled={bearing <= -60}
          title="Повернуть влево на 15° (или ПКМ / Shift + мышь)"
          aria-label="Повернуть влево"
        >
          <RotateCcw size={17} />
        </button>
        <button
          type="button"
          className="map-fab"
          style={{ width: 46, height: 40, fontSize: 10, fontWeight: 900, flexDirection: 'column', gap: 1 }}
          onClick={() => applyBearing(0)}
          title="Выровнять карту (0°)"
          aria-label="Выровнять карту"
        >
          <Compass
            size={15}
            style={{
              transform: `rotate(${-bearing}deg)`,
              transition: 'transform 0.15s ease',
              color: bearing === 0 ? '#38bdf8' : '#f8fafc'
            }}
          />
          <span className="tabular">{bearing > 0 ? `+${bearing}°` : `${bearing}°`}</span>
        </button>
        <button
          type="button"
          className="map-fab"
          style={{ width: 40, height: 40 }}
          onClick={() => applyBearing(bearing + 15)}
          disabled={bearing >= 60}
          title="Повернуть вправо на 15° (или ПКМ / Shift + мышь)"
          aria-label="Повернуть вправо"
        >
          <RotateCw size={17} />
        </button>
      </div>
    </div>
  );
};
