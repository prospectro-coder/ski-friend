const SHELL_CACHE = 'ski-friend-shell-v5';
const TILE_CACHE = 'ski-friend-tiles-v2';
const MAX_TILES = 450;

const SHELL_ASSETS = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/apple-touch-icon.png',
  '/icon-192.png',
  '/icon-512.png',
  '/favicon.svg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) => cache.addAll(SHELL_ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== SHELL_CACHE && key !== TILE_CACHE)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

function isTileRequest(url) {
  return (
    url.hostname.includes('tile.openstreetmap.org') ||
    url.hostname.includes('opensnowmap.org') ||
    url.hostname.includes('opentopomap.org') ||
    url.hostname.includes('arcgisonline.com') ||
    url.hostname.includes('basemaps.cartocdn.com')
  );
}

async function trimTileCache() {
  const cache = await caches.open(TILE_CACHE);
  const keys = await cache.keys();
  if (keys.length > MAX_TILES) {
    const excess = keys.length - MAX_TILES;
    for (let i = 0; i < excess; i++) {
      await cache.delete(keys[i]);
    }
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // Never cache WebSocket or live API calls
  if (url.pathname.startsWith('/api') || url.pathname.startsWith('/ws')) {
    return;
  }

  // Map & ski piste tiles: Cache-first with background refresh for offline resilience on slopes
  if (isTileRequest(url)) {
    event.respondWith(
      caches.open(TILE_CACHE).then(async (cache) => {
        const cached = await cache.match(req);
        const networkPromise = fetch(req)
          .then((res) => {
            if (res && (res.ok || res.type === 'opaque')) {
              cache.put(req, res.clone());
              trimTileCache();
            }
            return res;
          })
          .catch(() => null);

        if (cached) {
          return cached;
        }
        const net = await networkPromise;
        return net || new Response('', { status: 504 });
      })
    );
    return;
  }

  // Same-origin app shell & bundled assets: Network-first with cache fallback
  if (url.origin === self.location.origin) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const clone = res.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put(req, clone));
          }
          return res;
        })
        .catch(async () => {
          const cached = await caches.match(req);
          if (cached) return cached;
          if (req.mode === 'navigate') {
            return caches.match('/index.html');
          }
          return new Response('Offline', { status: 503 });
        })
    );
  }
});

// Support explicit tile pre-caching from the UI ("Офлайн-кэш курорта")
self.addEventListener('message', async (event) => {
  if (event.data && event.data.type === 'PRECACHE_TILES' && Array.isArray(event.data.urls)) {
    const cache = await caches.open(TILE_CACHE);
    const urls = event.data.urls.slice(0, 180);
    let done = 0;
    for (const u of urls) {
      try {
        const existing = await cache.match(u);
        if (!existing) {
          const res = await fetch(u, { mode: 'no-cors' });
          if (res) await cache.put(u, res);
        }
      } catch {
        // ignore individual tile failures
      }
      done += 1;
      if (event.source && (done % 10 === 0 || done === urls.length)) {
        event.source.postMessage({ type: 'PRECACHE_PROGRESS', done, total: urls.length });
      }
    }
    await trimTileCache();
  }
});
