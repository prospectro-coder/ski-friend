import React, { useEffect, useRef, useState } from 'react';
import { Lock, Radio, ShieldCheck } from 'lucide-react';

interface PocketModeOverlayProps {
  speedKmh: number;
  maxSpeedKmh: number;
  altitude: number | null;
  verticalDropM: number;
  pisteName: string;
  isRecording: boolean;
  roomCode: string;
  friendsCount: number;
  onUnlock: () => void;
}

/**
 * Pure OLED-Black anti-touch pocket shield:
 * Keeps iPhone PWA screen awake with minimal OLED power draw while blocking accidental touches inside a jacket pocket.
 * Requires holding the unlock button for 900 ms to exit.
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
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, opacity: 0.6 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700, color: '#38bdf8' }}>
          <Radio size={14} />
          <span>
            {isRecording ? 'ЗАПИСЬ ТРЕКА АКТИВНА' : 'ЖИВОЙ GPS-РАДАР АКТИВЕН'}
            {roomCode ? ` · ${roomCode} (${friendsCount})` : ''}
          </span>
        </div>
        {pisteName && <div style={{ fontSize: 13, color: '#94a3b8' }}>{pisteName}</div>}
      </div>

      <div className="tabular" style={{ textAlign: 'center', opacity: 0.72 }}>
        <div style={{ fontSize: 82, fontWeight: 900, lineHeight: 0.95, letterSpacing: '-0.04em', color: '#e2e8f0' }}>
          {Math.round(speedKmh)}
        </div>
        <div style={{ fontSize: 13, fontWeight: 700, color: '#64748b', marginTop: 6 }}>
          КМ/Ч · МАКС {Math.round(maxSpeedKmh)} · {altitude !== null ? `${Math.round(altitude)} М` : '—'} · ▼{Math.round(verticalDropM)} М
        </div>
      </div>

      <div style={{ width: '100%', maxWidth: 320, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
        <div style={{ fontSize: 11.5, color: '#475569', textAlign: 'center', display: 'flex', alignItems: 'center', gap: 6 }}>
          <ShieldCheck size={14} /> OLED-экран: защита от случайных нажатий в кармане
        </div>

        <button
          className="pocket-unlock-btn"
          onPointerDown={beginHold}
          onPointerUp={clearHold}
          onPointerLeave={clearHold}
          onPointerCancel={clearHold}
        >
          <div className="pocket-unlock-fill" style={{ width: `${holdProgress}%` }} />
          <span style={{ position: 'relative', zIndex: 2, display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <Lock size={17} /> Удерживай 1 сек для выхода
          </span>
        </button>
      </div>
    </div>
  );
};
