import React, { useEffect, useRef, useState } from 'react';
import { Battery, Lock, Radio, ShieldAlert, ShieldCheck } from 'lucide-react';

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
  lat?: number | null;
  lng?: number | null;
  batteryLevel?: number | null;
  onUnlock: () => void;
}

/**
 * Pure OLED-Black anti-touch pocket shield & Ultra-Low-Power SOS Alert Beacon:
 * Keeps iPhone OLED screen pure black (~0 pixel draw) while blocking accidental touches
 * and throttling updates in Alert/SOS mode to maximize battery life in freezing conditions.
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
  lat = null,
  lng = null,
  batteryLevel = null,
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

  return (
    <div className="pocket-overlay" onContextMenu={(e) => e.preventDefault()}>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, opacity: 0.7 }}>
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
              ? 'РЕЖИМ АЛЕРТ (SOS) · ЭКО-БАТАРЕЯ'
              : isRecording
                ? 'ЗАПИСЬ ТРЕКА АКТИВНА'
                : 'ЖИВОЙ GPS-РАДАР АКТИВЕН'}
            {roomCode ? ` · ${roomCode} (${friendsCount})` : ''}
          </span>
        </div>
        {pisteName && <div style={{ fontSize: 13, color: '#94a3b8' }}>{pisteName}</div>}
      </div>

      {alertMode ? (
        <div className="tabular" style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 10, opacity: 0.78 }}>
          <div style={{ fontSize: 22, fontWeight: 900, color: '#f87171', letterSpacing: '0.02em' }}>
            МАЯК ПОМОЩИ АКТИВЕН
          </div>
          <div style={{ fontSize: 14, color: '#cbd5e1', fontWeight: 700 }}>
            {lat !== null && lng !== null
              ? `${lat.toFixed(5)}, ${lng.toFixed(5)}`
              : 'Поиск GPS-координат…'}
          </div>
          <div style={{ fontSize: 12, color: '#64748b', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
            <span>{altitude !== null ? `Высота ${Math.round(altitude)} м` : 'Высота —'}</span>
            {batteryLevel !== null && (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Battery size={13} /> {Math.round(batteryLevel * 100)}%
              </span>
            )}
          </div>
          <div style={{ fontSize: 11.5, color: '#475569', maxWidth: 280, margin: '4px auto 0', lineHeight: 1.4 }}>
            Экран переведён в чёрный OLED, карта и лишние опросы остановлены, GPS-маяк отправляется раз в 20 сек для максимального ресурса батареи.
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

      <div style={{ width: '100%', maxWidth: 320, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
        <div style={{ fontSize: 11.5, color: '#475569', textAlign: 'center', display: 'flex', alignItems: 'center', gap: 6 }}>
          <ShieldCheck size={14} />{' '}
          {alertMode
            ? 'OLED-экран 0% яркости пикселей · минимальный расход АКБ'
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
