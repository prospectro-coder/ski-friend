/**
 * Loud Mountain Alert Siren & Vibration Engine (Web Audio API):
 * - Auto-unlocks iOS Safari AudioContext on first user touch so incoming WebSocket alerts play immediately.
 * - Generates a piercing dual-tone 2.8–3.4 kHz rescue siren (cuts through wind & ski helmets) + vibration loop.
 */

let sharedCtx: AudioContext | null = null;
let sirenActive = false;
let sirenStopTimer: number | null = null;
let sirenPulseTimer: number | null = null;
let vibrateTimer: number | null = null;
let activeNodes: AudioNode[] = [];

function getAudioCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (sharedCtx) return sharedCtx;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  try {
    sharedCtx = new Ctx();
    return sharedCtx;
  } catch {
    return null;
  }
}

/**
 * Call once on app mount to unlock iOS Safari / WebView AudioContext on the first user gesture.
 */
export function installAudioAutoUnlock(): () => void {
  if (typeof window === 'undefined') return () => undefined;

  const unlock = () => {
    const ctx = getAudioCtx();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => undefined);
    }
    try {
      const buf = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start(0);
    } catch {
      // ignore
    }
  };

  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('touchstart', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });

  return () => {
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('touchstart', unlock);
    window.removeEventListener('keydown', unlock);
  };
}

export function triggerVibrate(pattern: number | number[]): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    // ignore
  }
}

function playSirenBurst(ctx: AudioContext): void {
  const now = ctx.currentTime;
  const master = ctx.createGain();
  master.gain.setValueAtTime(0.001, now);
  master.gain.exponentialRampToValueAtTime(0.95, now + 0.03);
  master.gain.setValueAtTime(0.95, now + 0.68);
  master.gain.exponentialRampToValueAtTime(0.001, now + 0.78);
  master.connect(ctx.destination);

  // Dual piercing oscillators (2800 Hz <-> 3450 Hz) to cut through wind & helmet padding
  const osc1 = ctx.createOscillator();
  osc1.type = 'sawtooth';
  osc1.frequency.setValueAtTime(2800, now);
  osc1.frequency.linearRampToValueAtTime(3450, now + 0.35);
  osc1.frequency.linearRampToValueAtTime(2750, now + 0.75);

  const osc2 = ctx.createOscillator();
  osc2.type = 'square';
  osc2.frequency.setValueAtTime(1400, now);
  osc2.frequency.linearRampToValueAtTime(1725, now + 0.35);
  osc2.frequency.linearRampToValueAtTime(1375, now + 0.75);

  const g2 = ctx.createGain();
  g2.gain.setValueAtTime(0.45, now);

  osc1.connect(master);
  osc2.connect(g2);
  g2.connect(master);

  osc1.start(now);
  osc2.start(now);
  osc1.stop(now + 0.8);
  osc2.stop(now + 0.8);

  activeNodes.push(osc1, osc2, g2, master);
  osc1.onended = () => {
    try {
      osc1.disconnect();
      osc2.disconnect();
      g2.disconnect();
      master.disconnect();
    } catch {
      // ignore
    }
  };
}

export function startLoudAlertSiren(durationMs = 15000): void {
  stopLoudAlertSiren();
  sirenActive = true;

  const ctx = getAudioCtx();
  if (ctx) {
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => undefined);
    }
    try {
      playSirenBurst(ctx);
      sirenPulseTimer = window.setInterval(() => {
        if (!sirenActive) return;
        const c = getAudioCtx();
        if (c) {
          if (c.state === 'suspended') c.resume().catch(() => undefined);
          playSirenBurst(c);
        }
      }, 950);
    } catch {
      // ignore
    }
  }

  // Intense vibration pattern (Android / supported browsers)
  triggerVibrate([500, 120, 500, 120, 800, 200]);
  vibrateTimer = window.setInterval(() => {
    if (!sirenActive) return;
    triggerVibrate([500, 120, 500, 120, 800, 200]);
  }, 2400);

  sirenStopTimer = window.setTimeout(() => {
    stopLoudAlertSiren();
  }, durationMs);
}

export function stopLoudAlertSiren(): void {
  sirenActive = false;
  if (sirenStopTimer !== null) {
    window.clearTimeout(sirenStopTimer);
    sirenStopTimer = null;
  }
  if (sirenPulseTimer !== null) {
    window.clearInterval(sirenPulseTimer);
    sirenPulseTimer = null;
  }
  if (vibrateTimer !== null) {
    window.clearInterval(vibrateTimer);
    vibrateTimer = null;
  }
  for (const n of activeNodes) {
    try {
      n.disconnect();
    } catch {
      // ignore
    }
  }
  activeNodes = [];
  triggerVibrate(0);
}

export function isSirenPlaying(): boolean {
  return sirenActive;
}
