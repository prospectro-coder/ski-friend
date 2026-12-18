const PRODUCTION_ORIGIN = 'https://skifriend.5-101-113-61.sslip.io';

export function isNativeCapacitorApp(): boolean {
  if (typeof window === 'undefined') return false;
  const proto = window.location.protocol;
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  if (cap?.isNativePlatform?.()) return true;
  return proto === 'capacitor:' || proto === 'ionic:' || proto === 'file:';
}

export function getApiOrigin(): string {
  if (isNativeCapacitorApp()) {
    return PRODUCTION_ORIGIN;
  }
  if (typeof window !== 'undefined' && window.location.origin) {
    return window.location.origin;
  }
  return PRODUCTION_ORIGIN;
}

export function apiUrl(path: string): string {
  const clean = path.startsWith('/') ? path : `/${path}`;
  return isNativeCapacitorApp() ? `${PRODUCTION_ORIGIN}${clean}` : clean;
}

export const DEFAULT_GLOBAL_ROOM = 'SKI-ALL';

export function isDesktopAdminBrowser(): boolean {
  if (typeof window === 'undefined') return false;
  if (isNativeCapacitorApp()) return false;
  const params = new URLSearchParams(window.location.search);
  if (params.get('admin') === '1') return true;
  if (params.get('admin') === '0') return false;
  const ua = navigator.userAgent || '';
  const isMobile = /iPhone|iPad|iPod|Android|Mobile/i.test(ua);
  return !isMobile;
}

export function wsUrl(roomCode: string, admin = false): string {
  const suffix = admin ? '&admin=1' : '';
  if (isNativeCapacitorApp()) {
    return `wss://skifriend.5-101-113-61.sslip.io/ws?room=${encodeURIComponent(roomCode)}${suffix}`;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws?room=${encodeURIComponent(roomCode)}${suffix}`;
}

export function publicShareUrl(roomCode: string): string {
  return `${getApiOrigin()}/?join=${encodeURIComponent(roomCode)}`;
}
