/**
 * Alarm-Grade Mountain Alert Siren & Vibration Engine:
 * - Generates a real in-memory PCM WAV siren played via HTMLAudioElement (<audio>),
 *   which uses iOS Media Playback channel (AVAudioSessionCategoryPlayback) and
 *   BYPASSES THE iPHONE SILENT SWITCH (звоночек выключен) just like an alarm / media player.
 * - Auto-unlocks both HTMLAudioElement and AudioContext on the first user touch.
 */

let sharedCtx: AudioContext | null = null;
let sirenAudioEl: HTMLAudioElement | null = null;
let sirenWavUrl: string | null = null;
let silentWavUrl: string | null = null;
let audioUnlocked = false;
let sirenActive = false;
let sirenStopTimer: number | null = null;
let sirenPulseTimer: number | null = null;
let vibrateTimer: number | null = null;
let activeNodes: AudioNode[] = [];

function writeAscii(view: DataView, offset: number, str: string): void {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

/**
 * Generates a PCM 16-bit mono WAV Blob URL.
 * mode='silent' -> 0.05s silent WAV to unlock iOS <audio> playback channel on first gesture.
 * mode='siren'  -> 1.0s piercing dual-tone alarm (2800-3450 Hz + 1400 Hz harmonic) at max amplitude.
 */
function buildWavBlobUrl(mode: 'silent' | 'siren'): string | null {
  if (typeof window === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') {
    return null;
  }
  const sampleRate = 22050;
  const durationSec = mode === 'silent' ? 0.05 : 1.0;
  const numSamples = Math.floor(sampleRate * durationSec);
  const dataBytes = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataBytes, true);

  if (mode === 'siren') {
    let phase1 = 0;
    let phase2 = 0;
    for (let i = 0; i < numSamples; i++) {
      const t = i / sampleRate;
      // Sharp alarm rhythm: 0..0.38s ON, 0.38..0.46s pause, 0.46..0.86s ON, 0.86..1.0s pause
      const on = (t >= 0 && t < 0.38) || (t >= 0.46 && t < 0.86);
      let sample = 0;
      if (on) {
        // Sweep between 2800 Hz and 3450 Hz (cuts through wind & helmets)
        const sweep = 2800 + 650 * Math.abs(Math.sin(Math.PI * t * 3.5));
        phase1 += (2 * Math.PI * sweep) / sampleRate;
        phase2 += (2 * Math.PI * (sweep * 0.5)) / sampleRate;
        // Hard-clipped square+sine blend for maximum perceived loudness on phone speakers
        const s1 = Math.sin(phase1) >= 0 ? 0.72 : -0.72;
        const s2 = Math.sin(phase2) * 0.28;
        sample = Math.max(-0.98, Math.min(0.98, s1 + s2));
      }
      view.setInt16(44 + i * 2, Math.round(sample * 32767), true);
    }
  }

  const blob = new Blob([buffer], { type: 'audio/wav' });
  return URL.createObjectURL(blob);
}

function getSirenAudioElement(): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
  if (!sirenWavUrl) sirenWavUrl = buildWavBlobUrl('siren');
  if (!silentWavUrl) silentWavUrl = buildWavBlobUrl('silent');
  if (!sirenAudioEl) {
    const el = new Audio();
    el.preload = 'auto';
    el.loop = true;
    el.volume = 1.0;
    el.setAttribute('playsinline', 'true');
    if (sirenWavUrl) el.src = sirenWavUrl;
    sirenAudioEl = el;
  }
  return sirenAudioEl;
}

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
 * Unlocks iOS Safari Media Playback (<audio>) & Web Audio on the first user gesture
 * so incoming alerts bypass the iPhone Silent Switch (звоночек) and play like an alarm.
 */
export function installAudioAutoUnlock(): () => void {
  if (typeof window === 'undefined') return () => undefined;

  const unlock = () => {
    if (audioUnlocked) return;

    const ctx = getAudioCtx();
    if (ctx) {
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
    }

    const el = getSirenAudioElement();
    if (el && silentWavUrl && sirenWavUrl) {
      // Briefly play silent WAV on the HTMLAudioElement to permanently unlock iOS media channel
      el.src = silentWavUrl;
      el.loop = false;
      el.volume = 0.01;
      el.play()
        .then(() => {
          el.pause();
          el.currentTime = 0;
          el.src = sirenWavUrl!;
          el.loop = true;
          el.volume = 1.0;
          el.load();
          audioUnlocked = true;
        })
        .catch(() => {
          el.src = sirenWavUrl!;
          el.loop = true;
          el.volume = 1.0;
        });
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

function playWebAudioFallbackBurst(ctx: AudioContext): void {
  const now = ctx.currentTime;
  const master = ctx.createGain();
  master.gain.setValueAtTime(0.001, now);
  master.gain.exponentialRampToValueAtTime(0.95, now + 0.03);
  master.gain.setValueAtTime(0.95, now + 0.68);
  master.gain.exponentialRampToValueAtTime(0.001, now + 0.78);
  master.connect(ctx.destination);

  const osc1 = ctx.createOscillator();
  osc1.type = 'sawtooth';
  osc1.frequency.setValueAtTime(2800, now);
  osc1.frequency.linearRampToValueAtTime(3450, now + 0.35);
  osc1.frequency.linearRampToValueAtTime(2750, now + 0.75);

  osc1.connect(master);
  osc1.start(now);
  osc1.stop(now + 0.8);
  activeNodes.push(osc1, master);
}

export function startLoudAlertSiren(durationMs = 15000): void {
  stopLoudAlertSiren();
  sirenActive = true;

  // 1. Primary: HTMLAudioElement WAV siren (bypasses iPhone hardware Silent Switch!)
  const el = getSirenAudioElement();
  let htmlAudioStarted = false;
  if (el && sirenWavUrl) {
    if (el.src !== sirenWavUrl) el.src = sirenWavUrl;
    el.loop = true;
    el.volume = 1.0;
    el.currentTime = 0;
    const playPromise = el.play();
    htmlAudioStarted = true;
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        // Fallback to Web Audio if HTMLAudio was blocked
        const ctx = getAudioCtx();
        if (ctx && sirenActive) {
          if (ctx.state === 'suspended') ctx.resume().catch(() => undefined);
          playWebAudioFallbackBurst(ctx);
          sirenPulseTimer = window.setInterval(() => {
            if (!sirenActive) return;
            const c = getAudioCtx();
            if (c) playWebAudioFallbackBurst(c);
          }, 950);
        }
      });
    }
  }

  // 2. Fallback if HTMLAudioElement is unavailable
  if (!htmlAudioStarted) {
    const ctx = getAudioCtx();
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume().catch(() => undefined);
      playWebAudioFallbackBurst(ctx);
      sirenPulseTimer = window.setInterval(() => {
        if (!sirenActive) return;
        const c = getAudioCtx();
        if (c) playWebAudioFallbackBurst(c);
      }, 950);
    }
  }

  // 3. Intense vibration loop (supported devices)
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
  if (sirenAudioEl) {
    try {
      sirenAudioEl.pause();
      sirenAudioEl.currentTime = 0;
    } catch {
      // ignore
    }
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

export function setAlertMediaVolume(vol: number): void {
  const el = getSirenAudioElement();
  if (el) {
    el.volume = Math.max(0, Math.min(1, vol));
  }
}
