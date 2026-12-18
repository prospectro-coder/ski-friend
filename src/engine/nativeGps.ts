import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { getApiOrigin, isNativeCapacitorApp } from './apiOrigin';
import type { RawGpsFix } from './gpsFilter';

export interface NativeBgConfig {
  serverOrigin: string;
  roomCode: string;
  riderId: string;
  riderName: string;
  gear: 'snowboard' | 'ski';
  color: string;
  shareEnabled: boolean;
  ecoMode: boolean;
}

interface NativeLocationPayload {
  lat: number;
  lng: number;
  altitude: number | null;
  speedMs: number | null;
  accuracy: number | null;
  heading: number | null;
  timestamp: number;
}

interface BackgroundGpsPluginInterface {
  start(options: NativeBgConfig): Promise<{ authorized: string }>;
  updateConfig(options: NativeBgConfig): Promise<void>;
  stop(): Promise<void>;
  drainBufferedLocations(): Promise<{ locations: NativeLocationPayload[] }>;
  enterFriendsHardwareMode(): Promise<{ ok: boolean }>;
  exitFriendsHardwareMode(): Promise<{ ok: boolean }>;
  addListener(
    eventName: 'location',
    listenerFunc: (loc: NativeLocationPayload) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'error',
    listenerFunc: (err: { message: string; code?: string }) => void
  ): Promise<PluginListenerHandle>;
}

const BackgroundGps = registerPlugin<BackgroundGpsPluginInterface>('BackgroundGps');

export function hasNativeBackgroundGps(): boolean {
  return isNativeCapacitorApp();
}

export async function startNativeBackgroundGps(
  cfg: Omit<NativeBgConfig, 'serverOrigin'>,
  onFix: (fix: RawGpsFix) => void,
  onError: (msg: string) => void
): Promise<() => void> {
  const fullCfg: NativeBgConfig = { ...cfg, serverOrigin: getApiOrigin() };

  const locHandle = await BackgroundGps.addListener('location', (loc) => {
    onFix({
      lat: loc.lat,
      lng: loc.lng,
      altitude: loc.altitude,
      speedMs: loc.speedMs,
      accuracy: loc.accuracy,
      heading: loc.heading,
      timestamp: loc.timestamp || Date.now()
    });
  });

  const errHandle = await BackgroundGps.addListener('error', (err) => {
    onError(err.message || 'Ошибка нативного GPS');
  });

  await BackgroundGps.start(fullCfg);

  return () => {
    locHandle.remove().catch(() => undefined);
    errHandle.remove().catch(() => undefined);
  };
}

export async function updateNativeBackgroundConfig(
  cfg: Omit<NativeBgConfig, 'serverOrigin'>
): Promise<void> {
  if (!hasNativeBackgroundGps()) return;
  try {
    await BackgroundGps.updateConfig({ ...cfg, serverOrigin: getApiOrigin() });
  } catch {
    // plugin not started yet
  }
}

export async function drainNativeBackgroundBuffer(onFix: (fix: RawGpsFix) => void): Promise<number> {
  if (!hasNativeBackgroundGps()) return 0;
  try {
    const res = await BackgroundGps.drainBufferedLocations();
    const list = res?.locations || [];
    for (const loc of list) {
      onFix({
        lat: loc.lat,
        lng: loc.lng,
        altitude: loc.altitude,
        speedMs: loc.speedMs,
        accuracy: loc.accuracy,
        heading: loc.heading,
        timestamp: loc.timestamp || Date.now()
      });
    }
    return list.length;
  } catch {
    return 0;
  }
}

export async function stopNativeBackgroundGps(): Promise<void> {
  if (!hasNativeBackgroundGps()) return;
  try {
    await BackgroundGps.stop();
  } catch {
    // ignore
  }
}

export function enterFriendsDeviceMode(): boolean {
  if (!hasNativeBackgroundGps()) return false;
  BackgroundGps.enterFriendsHardwareMode().catch(() => undefined);
  return true;
}

export function exitFriendsDeviceMode(): void {
  if (!hasNativeBackgroundGps()) return;
  BackgroundGps.exitFriendsHardwareMode().catch(() => undefined);
}
