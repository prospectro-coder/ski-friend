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
import { setAlertMediaVolume } from '../engine/alertSound';
import { enterFriendsDeviceMode, exitFriendsDeviceMode } from '../engine/nativeGps';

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
  alertStatusText?: string;
  trackingSpeedMode?: 'fast' | 'slow';
  onChangeTrackingMode?: (mode: 'fast' | 'slow') => void;
  lat?: number | null;
  lng?: number | null;
  batteryLevel?: number | null;
  sirenOn?: boolean;
  onToggleSiren?: () => void;
  onUnlock: () => void;
}

/**
 * Pure OLED-Black anti-touch pocket shield & Ultra-Deep-Sleep Red-Only Alert Beacon:
 * - In Alert mode: uses only red OLED subpixels (30-40% lower OLED current than white/blue)
 * - Auto-blacks out to absolute #000000 after 10 seconds of inactivity (only 1 tiny 6px red dot remains)
 * - Any tap wakes the red UI for 10 seconds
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
  alertStatusText = 'АЛЕРТ · ГЛУБОКИЙ СОН',
  trackingSpeedMode = 'fast',
  onChangeTrackingMode,
  lat = null,
  lng = null,
  batteryLevel = null,
  sirenOn = false,
  onToggleSiren,
  onUnlock
}) => {
  const [holdProgress, setHoldProgress] = useState(0);
  const [blackout, setBlackout] = useState(false);
  const timerRef = useRef<number | null>(null);
  const startRef = useRef<number>(0);
  const blackoutTimerRef = useRef<number | null>(null);

  const armBlackoutTimer = () => {
    if (!alertMode) return;
    setBlackout(false);
    if (blackoutTimerRef.current !== null) {
      window.clearTimeout(blackoutTimerRef.current);
    }
    blackoutTimerRef.current = window.setTimeout(() => {
      setBlackout(true);
    }, 10000);
  };

  useEffect(() => {
    if (!alertMode) {
      setBlackout(false);
      if (blackoutTimerRef.current !== null) {
        window.clearTimeout(blackoutTimerRef.current);
        blackoutTimerRef.current = null;
      }
      return;
    }
    armBlackoutTimer();
    return () => {
      if (blackoutTimerRef.current !== null) {
        window.clearTimeout(blackoutTimerRef.current);
        blackoutTimerRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alertMode]);

  const clearHold = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setHoldProgress(0);
  };

  const beginHold = () => {
    armBlackoutTimer();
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

  // Automatically set minimum hardware brightness + maximum volume while OLED mode is active,
  // and restore original brightness & volume immediately on exit.
  useEffect(() => {
    enterFriendsDeviceMode();
    setAlertMediaVolume(1.0);
    return () => {
      exitFriendsDeviceMode();
      setAlertMediaVolume(0.85);
    };
  }, []);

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

  // Absolute #000000 Zero-Pixel Blackout after 10s of inactivity in Alert mode
  if (alertMode && blackout) {
    return (
      <div
        className="pocket-overlay"
        style={{ background: '#000000', justifyContent: 'flex-start', paddingTop: 28 }}
        onPointerDown={armBlackoutTimer}
        onContextMenu={(e) => e.preventDefault()}
      >
        <div
          style={{
            width: 6,
            height: 6,
            borderRadius: '50%',
            background: '#7f1d1d'
          }}
        />
      </div>
    );
  }

  return (
    <div
      className="pocket-overlay"
      style={alertMode ? { background: '#000000' } : undefined}
      onPointerDown={alertMode ? armBlackoutTimer : undefined}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, opacity: 0.78 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            fontSize: 12,
            fontWeight: 800,
            color: alertMode ? '#dc2626' : '#38bdf8'
          }}
        >
          {alertMode ? <ShieldAlert size={15} /> : <Radio size={14} />}
          <span>
            {alertMode
              ? alertStatusText
              : isRecording
                ? 'ЗАПИСЬ ТРЕКА АКТИВНА'
                : 'ЖИВОЙ GPS-РАДАР АКТИВЕН'}
            {roomCode ? ` · ${roomCode}` : ''}
            {!alertMode && roomCode ? ` (${friendsCount})` : ''}
          </span>
        </div>
        {pisteName && (
          <div style={{ fontSize: 12.5, color: alertMode ? '#7f1d1d' : '#64748b' }}>{pisteName}</div>
        )}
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
          <div style={{ fontSize: 17, fontWeight: 900, color: '#dc2626', letterSpacing: '0.04em' }}>
            ЭКО-МАЯК АКТИВЕН
          </div>

          <div style={{ fontSize: 16, color: '#ef4444', fontWeight: 800 }}>
            {lat !== null && lng !== null
              ? `${lat.toFixed(5)}, ${lng.toFixed(5)}`
              : 'Определение GPS…'}
          </div>

          <div
            style={{
              fontSize: 12.5,
              color: '#991b1b',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 12
            }}
          >
            <span>{altitude !== null ? `${Math.round(altitude)} м` : '— м'}</span>
            {batPct !== null && (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Battery size={14} /> {batPct}%
              </span>
            )}
          </div>

          {/* Red-only OLED dim rescue actions (minimal OLED current) */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8, width: '100%', marginTop: 6 }}>
            <a
              href="tel:112"
              className="btn btn-sm"
              style={{
                background: 'rgba(185,28,28,0.12)',
                border: '1px solid rgba(185,28,28,0.4)',
                color: '#ef4444',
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
                background: 'rgba(153,27,27,0.1)',
                border: '1px solid rgba(153,27,27,0.35)',
                color: '#dc2626',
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
                background: sirenOn ? 'rgba(220,38,38,0.28)' : 'rgba(153,27,27,0.1)',
                border: `1px solid ${sirenOn ? '#ef4444' : 'rgba(153,27,27,0.35)'}`,
                color: '#ef4444',
                minHeight: 46
              }}
            >
              {sirenOn ? <VolumeX size={15} /> : <Volume2 size={15} />} Сирена
            </button>
          </div>
        </div>
      ) : (
        <div
          className="tabular"
          style={{
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 14,
            width: '100%',
            maxWidth: 320
          }}
        >
          <div style={{ opacity: 0.72 }}>
            <div style={{ fontSize: 82, fontWeight: 900, lineHeight: 0.95, letterSpacing: '-0.04em', color: '#e2e8f0' }}>
              {Math.round(speedKmh)}
            </div>
            <div style={{ fontSize: 13, fontWeight: 700, color: '#64748b', marginTop: 6 }}>
              КМ/Ч · МАКС {Math.round(maxSpeedKmh)} · {altitude !== null ? `${Math.round(altitude)} М` : '—'} · ▼{Math.round(verticalDropM)} М
            </div>
          </div>

          {onChangeTrackingMode && (
            <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <button
                  className="btn btn-sm"
                  style={{
                    minHeight: 46,
                    fontWeight: 800,
                    background:
                      trackingSpeedMode === 'fast'
                        ? 'rgba(56,189,248,0.22)'
                        : 'rgba(148,163,184,0.08)',
                    border: `1px solid ${
                      trackingSpeedMode === 'fast' ? '#38bdf8' : 'rgba(148,163,184,0.25)'
                    }`,
                    color: trackingSpeedMode === 'fast' ? '#7dd3fc' : '#64748b'
                  }}
                  onClick={() => onChangeTrackingMode('fast')}
                >
                  ⚡ FAST · 5с
                </button>
                <button
                  className="btn btn-sm"
                  style={{
                    minHeight: 46,
                    fontWeight: 800,
                    background:
                      trackingSpeedMode === 'slow'
                        ? 'rgba(34,197,94,0.22)'
                        : 'rgba(148,163,184,0.08)',
                    border: `1px solid ${
                      trackingSpeedMode === 'slow' ? '#22c55e' : 'rgba(148,163,184,0.25)'
                    }`,
                    color: trackingSpeedMode === 'slow' ? '#4ade80' : '#64748b'
                  }}
                  onClick={() => onChangeTrackingMode('slow')}
                >
                  🔋 SLOW · 15с
                </button>
              </div>
              <div style={{ fontSize: 11, color: '#64748b' }}>
                {trackingSpeedMode === 'fast'
                  ? 'Трек: GPS каждые 2с · отправка друзьям каждые 5с'
                  : 'Трек: GPS каждые 5с · пакет на сервер раз в 15с / 3м на месте'}
              </div>
            </div>
          )}
        </div>
      )}

      <div style={{ width: '100%', maxWidth: 320, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
        <div style={{ fontSize: 11, color: alertMode ? '#7f1d1d' : '#475569', textAlign: 'center', display: 'flex', alignItems: 'center', gap: 6 }}>
          <ShieldCheck size={13} />{' '}
          {alertMode
            ? 'Погаснет в полный #000000 через 10 с · тап пробуждает'
            : 'OLED-экран: защита от случайных нажатий в кармане'}
        </div>

        {alertMode ? (
          <button
            className="btn btn-full"
            style={{
              background: '#22c55e',
              color: '#052e16',
              fontWeight: 900,
              fontSize: 16,
              minHeight: 54,
              borderRadius: 16
            }}
            onClick={(e) => {
              e.stopPropagation();
              onUnlock();
            }}
          >
            <Lock size={18} /> Отключить SOS
          </button>
        ) : (
          <button
            className="pocket-unlock-btn"
            style={{ touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none' }}
            onPointerDown={beginHold}
            onPointerUp={clearHold}
            onPointerLeave={clearHold}
            onPointerCancel={clearHold}
            onClick={onUnlock}
          >
            <div className="pocket-unlock-fill" style={{ width: `${holdProgress}%` }} />
            <span style={{ position: 'relative', zIndex: 2, display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <Lock size={17} /> Нажми для выхода
            </span>
          </button>
        )}
      </div>
    </div>
  );
};
