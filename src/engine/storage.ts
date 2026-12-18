import { DEFAULT_GLOBAL_ROOM } from './apiOrigin';
import type { KrasnayaPolyanaPayload, PisteFeature, SkiSession, UserProfile } from '../types';

const DB_NAME = 'ski-friend-db-v2';
const DB_VERSION = 1;
const STORE_SESSIONS = 'sessions';
const STORE_PISTES = 'pistes';
const STORE_KP_BUNDLE = 'kp_bundle';

const PROFILE_KEY = 'skifriend_profile_v2';
const ROOM_KEY = 'skifriend_room_v1';

const AVATAR_COLORS = ['#38bdf8', '#ff5a1f', '#22c55e', '#a855f7', '#eab308', '#ec4899', '#14b8a6'];

function randomId(prefix: string): string {
  const bytes = new Uint8Array(6);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${hex}`;
}

export function loadUserProfile(): UserProfile {
  try {
    const raw = localStorage.getItem(PROFILE_KEY) || localStorage.getItem('skifriend_profile_v1');
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        id: parsed.id || randomId('rider'),
        name: parsed.name || 'Роман',
        phone: typeof parsed.phone === 'string' ? parsed.phone : '',
        gear: parsed.gear === 'ski' ? 'ski' : 'snowboard',
        color: parsed.color || AVATAR_COLORS[0],
        batteryMode: parsed.batteryMode === 'eco' ? 'eco' : 'accurate',
        quietHoursEnabled: parsed.quietHoursEnabled ?? false,
        quietStartHour: typeof parsed.quietStartHour === 'number' ? parsed.quietStartHour : 22,
        sunMode: Boolean(parsed.sunMode),
        mapLayer: ['winter', 'satellite', 'topo'].includes(parsed.mapLayer) ? parsed.mapLayer : 'winter',
        shareGpsWithFriends: parsed.shareGpsWithFriends ?? true
      };
    }
  } catch {
    // ignore
  }
  const fresh: UserProfile = {
    id: randomId('rider'),
    name: 'Роман',
    phone: '',
    gear: 'snowboard',
    color: AVATAR_COLORS[0],
    batteryMode: 'accurate',
    quietHoursEnabled: false,
    quietStartHour: 22,
    sunMode: false,
    mapLayer: 'winter',
    shareGpsWithFriends: true
  };
  saveUserProfile(fresh);
  return fresh;
}

export function saveUserProfile(profile: UserProfile): void {
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
  } catch {
    // ignore
  }
}

export function loadSavedRoomCode(): string {
  try {
    const val = localStorage.getItem(ROOM_KEY);
    if (val === '__NONE__') return '';
    return val || DEFAULT_GLOBAL_ROOM;
  } catch {
    return DEFAULT_GLOBAL_ROOM;
  }
}

export function saveRoomCode(code: string): void {
  try {
    if (code) localStorage.setItem(ROOM_KEY, code);
    else localStorage.setItem(ROOM_KEY, '__NONE__');
  } catch {
    // ignore
  }
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_SESSIONS)) {
        db.createObjectStore(STORE_SESSIONS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_PISTES)) {
        db.createObjectStore(STORE_PISTES, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORE_KP_BUNDLE)) {
        db.createObjectStore(STORE_KP_BUNDLE, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveSessionToDb(session: SkiSession): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_SESSIONS, 'readwrite');
      tx.objectStore(STORE_SESSIONS).put(session);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

export async function loadAllSessionsFromDb(): Promise<SkiSession[]> {
  try {
    const db = await openDb();
    return await new Promise<SkiSession[]>((resolve, reject) => {
      const tx = db.transaction(STORE_SESSIONS, 'readonly');
      const req = tx.objectStore(STORE_SESSIONS).getAll();
      req.onsuccess = () => {
        const list = (req.result as SkiSession[]) || [];
        list.sort((a, b) => b.startedAt - a.startedAt);
        resolve(list);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function deleteSessionFromDb(id: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_SESSIONS, 'readwrite');
      tx.objectStore(STORE_SESSIONS).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

export async function saveCachedPistes(key: string, features: PisteFeature[]): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_PISTES, 'readwrite');
      tx.objectStore(STORE_PISTES).put({ key, updatedAt: Date.now(), features });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

export async function loadCachedPistes(
  key: string,
  maxAgeMs = 14 * 24 * 60 * 60 * 1000
): Promise<PisteFeature[] | null> {
  try {
    const db = await openDb();
    return await new Promise<PisteFeature[] | null>((resolve, reject) => {
      const tx = db.transaction(STORE_PISTES, 'readonly');
      const req = tx.objectStore(STORE_PISTES).get(key);
      req.onsuccess = () => {
        const record = req.result as { updatedAt: number; features: PisteFeature[] } | undefined;
        if (!record || Date.now() - record.updatedAt > maxAgeMs) resolve(null);
        else resolve(record.features);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function saveKrasnayaPolyanaBundle(payload: KrasnayaPolyanaPayload): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_KP_BUNDLE, 'readwrite');
      tx.objectStore(STORE_KP_BUNDLE).put({ key: 'kp_live_v2', payload });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

export async function loadKrasnayaPolyanaBundle(): Promise<KrasnayaPolyanaPayload | null> {
  try {
    const db = await openDb();
    return await new Promise<KrasnayaPolyanaPayload | null>((resolve, reject) => {
      const tx = db.transaction(STORE_KP_BUNDLE, 'readonly');
      const req = tx.objectStore(STORE_KP_BUNDLE).get('kp_live_v2');
      req.onsuccess = () => {
        const rec = req.result as { payload?: KrasnayaPolyanaPayload } | undefined;
        resolve(rec?.payload || null);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export { AVATAR_COLORS };
