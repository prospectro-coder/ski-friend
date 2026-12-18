import React, { useEffect, useRef, useState } from 'react';
import {
  Battery,
  Lock,
  MessageSquare,
  PhoneCall,
  Radio,
  ShieldAlert,
  ShieldCheck,
  Volume2,
  VolumeX
} from 'lucide-react';

interface PocketModeOverlayProps {
  speedKmh: number;
  maxSpeedKmh: number;
  altitude: number | null;
  verticalDropM: number;
  pisteName: string;
  isRecording: boolean;
  roomCode: string;
  friendsCount: number;
  alertMode?: boolean;
  alertMotion?: 'moving' | 'stationary';
  lat?: number | null;
  lng?: number | null;
  batteryLevel?: number | null;
  sirenOn?: boolean;
  onToggleSiren?: () => void;
  onUnlock: () => void;
}

/**
 * Pure OLED-Black anti-touch pocket shield & Minimalist Ultra-Low-Power Adaptive Alert Mode:
 * - Pure #000000 OLED screen (near-zero display draw)
 * - Unmounts map & pauses polling while active
 * - Adaptive burst GPS: 3s while moving, 2.5 min while stationary
 * - Offline 1-tap 112 / SMS coordinates / on-demand 3kHz rescue siren
 */
export const PocketModeOverlay: React.FC<PocketModeOverlayProps> = ({
  speedKmh,
  maxSpeedKmh,
  altitude,
  verticalDropM,
  pisteName,
  isRecording,
  roomCode,
  friendsCount,
  alertMode = false,
  alertMotion = 'stationary',
  lat = null,
  lng = null,
  batteryLevel = null,
  sirenOn = false,
  onToggleSiren,
  onUnlock
}) => {
  const [holdProgress, setHoldProgress] = useState(0);
  const timerRef = useRef<number | null>(null);
  const startRef = useRef<number>(0);

  const clearHold = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setHoldProgress(0);
  };

  const beginHold = () => {
    clearHold();
    startRef.current = Date.now();
    timerRef.current = window.setInterval(() => {
      const pct = Math.min(100, ((Date.now() - startRef.current) / 900) * 100);
      setHoldProgress(pct);
      if (pct >= 100) {
        clearHold();
        onUnlock();
      }
    }, 30);
  };

  useEffect(() => () => clearHold(), []);

  const smsHref = (() => {
    const coords =
      lat !== null && lng !== null ? `${lat.toFixed(5)}, ${lng.toFixed(5)}` : 'нет GPS';
    const alt = altitude !== null ? `, высота ${Math.round(altitude)}м` : '';
    const trail = pisteName ? `, ${pisteName}` : '';
    const maps =
      lat !== null && lng !== null
        ? ` https://maps.apple.com/?ll=${lat.toFixed(5)},${lng.toFixed(5)}`
        : '';
    const body = `SOS! Нужна помощь. Координаты: ${coords}${alt}${trail}${maps}`;
    return `sms:?&body=${encodeURIComponent(body)}`;
  })();

  const batPct = batteryLevel !== null ? Math.round(batteryLevel * 100) : null;

  return (
    <div className="pocket-overlay" onContextMenu={(e) => e.preventDefault()}>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, opacity: 0.72 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            fontSize: 12,
            fontWeight: 800,
            color: alertMode ? '#f87171' : '#38bdf8'
          }}
        >
          {alertMode ? <ShieldAlert size={15} /> : <Radio size={14} />}
          <span>
            {alertMode
              ? alertMotion === 'moving'
                ? 'АЛЕРТ · ДВИЖЕНИЕ (GPS 3 СЕК)'
                : 'АЛЕРТ · НА МЕСТЕ (GPS 2.5 МИН)'
              : isRecording
                ? 'ЗАПИСЬ ТРЕКА АКТИВНА'
                : 'ЖИВОЙ GPS-РАДАР АКТИВЕН'}
            {roomCode ? ` · ${roomCode}` : ''}
            {!alertMode && roomCode ? ` (${friendsCount})` : ''}
          </span>
        </div>
        {pisteName && <div style={{ fontSize: 12.5, color: '#64748b' }}>{pisteName}</div>}
      </div>

      {alertMode ? (
        <div
          className="tabular"
          style={{
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 12,
            width: '100%',
            maxWidth: 320
          }}
        >
          <div style={{ fontSize: 18, fontWeight: 900, color: '#ef4444', letterSpacing: '0.04em' }}>
            ЭКО-МАЯК АКТИВЕН
          </div>

          <div style={{ fontSize: 16, color: '#cbd5e1', fontWeight: 800 }}>
            {lat !== null && lng !== null
              ? `${lat.toFixed(5)}, ${lng.toFixed(5)}`
              : 'Определение GPS…'}
          </div>

          <div
            style={{
              fontSize: 12.5,
              color: '#64748b',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 12
            }}
          >
            <span>{altitude !== null ? `${Math.round(altitude)} м` : '— м'}</span>
            {batPct !== null && (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  color: batPct <= 15 ? '#f87171' : '#64748b'
                }}
              >
                <Battery size={14} /> {batPct}%
              </span>
            )}
          </div>

          {/* Minimalist dim rescue actions on pure black OLED */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8, width: '100%', marginTop: 6 }}>
            <a
              href="tel:112"
              className="btn btn-sm"
              style={{
                background: 'rgba(239,68,68,0.12)',
                border: '1px solid rgba(239,68,68,0.35)',
                color: '#fca5a5',
                textDecoration: 'none',
                minHeight: 46
              }}
            >
              <PhoneCall size={15} /> 112
            </a>
            <a
              href={smsHref}
              className="btn btn-sm"
              style={{
                background: 'rgba(148,163,184,0.08)',
                border: '1px solid rgba(148,163,184,0.28)',
                color: '#cbd5e1',
                textDecoration: 'none',
                minHeight: 46
              }}
            >
              <MessageSquare size={15} /> SMS
            </a>
            <button
              className="btn btn-sm"
              onClick={onToggleSiren}
              style={{
                background: sirenOn ? 'rgba(239,68,68,0.28)' : 'rgba(148,163,184,0.08)',
                border: `1px solid ${sirenOn ? '#ef4444' : 'rgba(148,163,184,0.28)'}`,
                color: sirenOn ? '#fecaca' : '#cbd5e1',
                minHeight: 46
              }}
            >
              {sirenOn ? <VolumeX size={15} /> : <Volume2 size={15} />} Сирена
            </button>
          </div>
        </div>
      ) : (
        <div className="tabular" style={{ textAlign: 'center', opacity: 0.72 }}>
          <div style={{ fontSize: 82, fontWeight: 900, lineHeight: 0.95, letterSpacing: '-0.04em', color: '#e2e8f0' }}>
            {Math.round(speedKmh)}
          </div>
          <div style={{ fontSize: 13, fontWeight: 700, color: '#64748b', marginTop: 6 }}>
            КМ/Ч · МАКС {Math.round(maxSpeedKmh)} · {altitude !== null ? `${Math.round(altitude)} М` : '—'} · ▼{Math.round(verticalDropM)} М
          </div>
        </div>
      )}

      <div style={{ width: '100%', maxWidth: 320, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
        <div style={{ fontSize: 11, color: '#475569', textAlign: 'center', display: 'flex', alignItems: 'center', gap: 6 }}>
          <ShieldCheck size={13} />{' '}
          {alertMode
            ? 'Карта усыплена · OLED 0% · макс. ресурс батареи'
            : 'OLED-экран: защита от случайных нажатий в кармане'}
        </div>

        <button
          className="pocket-unlock-btn"
          style={alertMode ? { borderColor: 'rgba(248,113,113,0.45)' } : undefined}
          onPointerDown={beginHold}
          onPointerUp={clearHold}
          onPointerLeave={clearHold}
          onPointerCancel={clearHold}
        >
          <div
            className="pocket-unlock-fill"
            style={{
              width: `${holdProgress}%`,
              background: alertMode ? 'rgba(239,68,68,0.35)' : undefined
            }}
          />
          <span style={{ position: 'relative', zIndex: 2, display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <Lock size={17} /> {alertMode ? 'Удерживай 1 сек — отключить Алерт' : 'Удерживай 1 сек для выхода'}
          </span>
        </button>
      </div>
    </div>
  );
};
