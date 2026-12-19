import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { fetchNearbyOverpassPistes, refreshLiveResortStatus } from './liveStatus.js';
import {
  buildSideStoreSourceJson,
  IPA_FILENAME,
  IPA_VERSION,
  renderIosInstallHtml,
  serveIpaFile
} from './sidestore.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DIST_DIR = path.resolve(__dirname, '../dist');

const HOST = process.env.HOST || '0.0.0.0';
const PORT = Number(process.env.PORT || 3845);

const ROOM_TTL_MS = 24 * 60 * 60 * 1000;
const STALE_RIDER_TTL_MS = 45 * 60 * 1000;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2'
};

const rooms = new Map();

function sanitizeRoomCode(raw) {
  if (!raw || typeof raw !== 'string') return '';
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 12);
}

function generateRoomCode() {
  const prefixes = ['SKI', 'KP', 'ROSA', 'POW', 'PEAK', 'RIDE', 'SNOW'];
  const prefix = prefixes[crypto.randomInt(0, prefixes.length)];
  const num = crypto.randomInt(100, 999);
  const code = `${prefix}-${num}`;
  return rooms.has(code) ? `${prefix}-${crypto.randomInt(1000, 9999)}` : code;
}

function getOrCreateRoom(_code) {
  // Unified global room so all phones and invisible desktop admin always see each other immediately
  const clean = 'SKI-ALL';
  let room = rooms.get(clean);
  if (!room) {
    room = {
      code: clean,
      createdAt: Date.now(),
      lastActivity: Date.now(),
      riders: new Map(),
      rallyPoints: new Map(),
      clients: new Set(),
      kickedIds: new Map()
    };
    rooms.set(clean, room);
  }
  room.lastActivity = Date.now();
  return room;
}

function serializeRoom(room) {
  const now = Date.now();
  const riders = [];
  for (const [id, rider] of room.riders.entries()) {
    if (now - rider.updatedAt > STALE_RIDER_TTL_MS && !rider.online) {
      room.riders.delete(id);
      continue;
    }
    riders.push(rider);
  }
  const rallyPoints = Array.from(room.rallyPoints.values()).sort((a, b) => b.createdAt - a.createdAt);
  return {
    type: 'room_state',
    roomCode: room.code,
    serverTime: now,
    riders,
    rallyPoints
  };
}

function broadcastRoom(room, payload, excludeWs = null) {
  const str = JSON.stringify(payload);
  for (const client of room.clients) {
    if (client !== excludeWs && client.readyState === 1) {
      client.send(str);
    }
  }
}

function sendJson(req, res, status, obj, cacheControl = 'no-store') {
  const raw = Buffer.from(JSON.stringify(obj), 'utf8');
  const acceptEnc = String(req.headers['accept-encoding'] || '');
  if (raw.length > 1024 && acceptEnc.includes('gzip')) {
    const gz = zlib.gzipSync(raw);
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Encoding': 'gzip',
      'Cache-Control': cacheControl,
      Vary: 'Accept-Encoding'
    });
    res.end(gz);
  } else {
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheControl
    });
    res.end(raw);
  }
}

function serveStatic(req, res) {
  const urlPath = (req.url || '/').split('?')[0];
  let safePath = path.normalize(urlPath).replace(/^(\.\.[/\\])+/, '');
  if (safePath === '/' || safePath === '') {
    safePath = '/index.html';
  }

  let filePath = path.join(DIST_DIR, safePath);
  if (!filePath.startsWith(DIST_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(DIST_DIR, 'index.html');
    if (!fs.existsSync(filePath)) {
      res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Ski Friend frontend is not built yet. Run npm run build.');
      return;
    }
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const isNoCache =
    safePath === '/index.html' || safePath === '/sw.js' || safePath === '/manifest.webmanifest';
  const cacheHeader = isNoCache
    ? 'no-cache, no-store, must-revalidate'
    : safePath.startsWith('/assets/')
      ? 'public, max-age=31536000, immutable'
      : 'public, max-age=3600';

  res.writeHead(200, {
    'Content-Type': contentType,
    'Cache-Control': cacheHeader
  });
  fs.createReadStream(filePath).pipe(res);
}

function upsertRiderInRoom(room, r, riderId) {
  const existing = room.riders.get(riderId);
  const riderState = {
    id: riderId,
    name: String(r.name || existing?.name || 'Райдер').slice(0, 28),
    gear: r.gear === 'ski' ? 'ski' : 'snowboard',
    color: typeof r.color === 'string' ? r.color.slice(0, 20) : existing?.color || '#38bdf8',
    lat: typeof r.lat === 'number' && Number.isFinite(r.lat) ? r.lat : existing?.lat ?? null,
    lng: typeof r.lng === 'number' && Number.isFinite(r.lng) ? r.lng : existing?.lng ?? null,
    altitude:
      typeof r.altitude === 'number' && Number.isFinite(r.altitude)
        ? r.altitude
        : existing?.altitude ?? null,
    speedKmh:
      typeof r.speedKmh === 'number' && Number.isFinite(r.speedKmh)
        ? Math.max(0, Math.min(180, r.speedKmh))
        : 0,
    maxSpeedKmh:
      typeof r.maxSpeedKmh === 'number' && Number.isFinite(r.maxSpeedKmh)
        ? r.maxSpeedKmh
        : Math.max(existing?.maxSpeedKmh ?? 0, typeof r.speedKmh === 'number' ? r.speedKmh : 0),
    heading:
      typeof r.heading === 'number' && Number.isFinite(r.heading)
        ? r.heading
        : existing?.heading ?? 0,
    accuracy:
      typeof r.accuracy === 'number' && Number.isFinite(r.accuracy)
        ? r.accuracy
        : existing?.accuracy ?? null,
    state: ['downhill', 'lift', 'stopped'].includes(r.state)
      ? r.state
      : existing?.state || 'stopped',
    currentPiste:
      typeof r.currentPiste === 'string'
        ? r.currentPiste.slice(0, 64)
        : existing?.currentPiste || '',
    currentDifficulty:
      typeof r.currentDifficulty === 'string'
        ? r.currentDifficulty.slice(0, 24)
        : existing?.currentDifficulty || '',
    statusNote:
      typeof r.statusNote === 'string' ? r.statusNote.slice(0, 80) : existing?.statusNote || '',
    // Never let stale background telemetry re-activate SOS; only explicit status_ping sets sos=true
    sos: existing ? Boolean(existing.sos) : false,
    phone: typeof r.phone === 'string' ? r.phone.slice(0, 24) : existing?.phone || '',
    recentTrack: Array.isArray(r.recentTrack)
      ? r.recentTrack
          .filter((p) => Array.isArray(p) && p.length === 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]))
          .slice(-40)
          .map((p) => [Number(p[0].toFixed(5)), Number(p[1].toFixed(5))])
      : existing?.recentTrack || [],
    battery: typeof r.battery === 'number' ? Math.round(r.battery) : existing?.battery ?? null,
    online: true,
    updatedAt: Date.now()
  };
  room.riders.set(riderId, riderState);
  room.lastActivity = riderState.updatedAt;
  return riderState;
}

function readJsonBody(req, maxBytes = 32768) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on('data', (ch) => {
      total += ch.length;
      if (total > maxBytes) {
        reject(new Error('Body too large'));
        req.destroy();
        return;
      }
      chunks.push(ch);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

function getPublicOrigin(req) {
  const proto = String(req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'skifriend.5-101-113-61.sslip.io');
  return `${proto}://${host}`;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  try {
    if (url.pathname === '/api/health') {
      let totalRiders = 0;
      for (const r of rooms.values()) totalRiders += r.riders.size;
      return sendJson(req, res, 200, {
        ok: true,
        service: 'ski-friend',
        version: IPA_VERSION,
        rooms: rooms.size,
        riders: totalRiders,
        uptimeSec: Math.round(process.uptime())
      });
    }

    // SideStore / AltStore Source Repo & iOS Installation Page
    if (url.pathname === '/sidestore/source.json' && req.method === 'GET') {
      return sendJson(req, res, 200, buildSideStoreSourceJson(getPublicOrigin(req)), 'no-cache');
    }

    if (url.pathname === `/sidestore/${IPA_FILENAME}` && (req.method === 'GET' || req.method === 'HEAD')) {
      return serveIpaFile(req, res);
    }

    if ((url.pathname === '/ios' || url.pathname === '/ios/') && req.method === 'GET') {
      const html = renderIosInstallHtml(getPublicOrigin(req));
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-cache'
      });
      res.end(html);
      return;
    }

    // Background Native iOS & Alert HTTP Telemetry Relay
    const bgMatch = url.pathname.match(/^\/api\/rooms\/([A-Za-z0-9-]+)\/telemetry$/);
    if (bgMatch && req.method === 'POST') {
      const code = sanitizeRoomCode(bgMatch[1]);
      const body = await readJsonBody(req);
      const r = body?.rider || body;
      if (!code || !r || typeof r.id !== 'string' || !r.id) {
        return sendJson(req, res, 400, { error: 'Invalid rider payload' });
      }
      const room = getOrCreateRoom(code);
      const riderState = upsertRiderInRoom(room, r, r.id.slice(0, 48));
      broadcastRoom(room, { type: 'rider_update', rider: riderState, serverTime: riderState.updatedAt });
      return sendJson(req, res, 200, { ok: true, serverTime: riderState.updatedAt });
    }

    // Guaranteed HTTP Clear-SOS endpoint (works even when WebSocket is in deep-sleep mode)
    const clearSosMatch = url.pathname.match(/^\/api\/rooms\/([A-Za-z0-9-]+)\/clear-sos$/);
    if (clearSosMatch && req.method === 'POST') {
      const body = await readJsonBody(req);
      const room = getOrCreateRoom(clearSosMatch[1]);
      const targetId = typeof body?.targetRiderId === 'string' ? body.targetRiderId.slice(0, 48) : '';
      if (targetId && room.riders.has(targetId)) {
        const r = room.riders.get(targetId);
        r.sos = false;
        r.statusNote = 'SOS отключён ✅';
        r.updatedAt = Date.now();
        room.riders.set(targetId, r);
        broadcastRoom(room, { type: 'rider_update', rider: r, serverTime: r.updatedAt });
      }
      return sendJson(req, res, 200, { ok: true });
    }

    if (url.pathname === '/api/resorts/krasnaya-polyana' && req.method === 'GET') {
      const force = url.searchParams.get('refresh') === '1';
      const data = await refreshLiveResortStatus(force);
      return sendJson(req, res, 200, data, 'public, max-age=120');
    }

    if (url.pathname === '/api/pistes-nearby' && req.method === 'GET') {
      const lat = Number(url.searchParams.get('lat'));
      const lng = Number(url.searchParams.get('lng'));
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        return sendJson(req, res, 400, { error: 'Invalid lat/lng' });
      }
      const features = await fetchNearbyOverpassPistes(lat, lng);
      return sendJson(req, res, 200, { features }, 'public, max-age=3600');
    }

    if (url.pathname === '/api/rooms' && req.method === 'POST') {
      const room = getOrCreateRoom(generateRoomCode());
      return sendJson(req, res, 201, {
        code: room.code,
        createdAt: room.createdAt
      });
    }

    if (url.pathname.startsWith('/api/rooms/') && req.method === 'GET') {
      const code = sanitizeRoomCode(url.pathname.slice('/api/rooms/'.length));
      const room = rooms.get(code);
      if (!room) {
        return sendJson(req, res, 200, { exists: false, code, riderCount: 0 });
      }
      return sendJson(req, res, 200, {
        exists: true,
        code: room.code,
        riderCount: room.riders.size,
        rallyCount: room.rallyPoints.size
      });
    }
  } catch (err) {
    console.error('[server] API error:', err);
    return sendJson(req, res, 500, { error: 'Internal server error' });
  }

  return serveStatic(req, res);
});

const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (ws, req) => {
  const url = new URL(req.url || '/ws', `http://${req.headers.host || 'localhost'}`);
  const requestedCode = sanitizeRoomCode(url.searchParams.get('room'));
  const isAdmin = url.searchParams.get('admin') === '1';
  const room = getOrCreateRoom(requestedCode || 'SKI-ALL');

  ws.isAlive = true;
  ws.roomCode = room.code;
  ws.riderId = null;
  ws.isAdmin = isAdmin;
  room.clients.add(ws);

  ws.on('pong', () => {
    ws.isAlive = true;
  });

  // Immediately push full room state to the joining device
  ws.send(JSON.stringify(serializeRoom(room)));

  ws.on('message', (rawBuf) => {
    room.lastActivity = Date.now();
    let msg;
    try {
      msg = JSON.parse(rawBuf.toString('utf8'));
    } catch {
      return;
    }

    if (!msg || typeof msg.type !== 'string') return;

    if (msg.type === 'ping') {
      if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'pong', serverTime: Date.now() }));
      return;
    }

    if (msg.type === 'telemetry' || msg.type === 'hello') {
      // Invisible desktop admin sockets NEVER appear as visible riders
      if (ws.isAdmin) return;
      const r = msg.rider;
      if (!r || typeof r.id !== 'string' || !r.id) return;
      const riderId = r.id.slice(0, 48);
      // Block recently kicked riders from silently re-adding themselves
      const kickedAt = room.kickedIds?.get(riderId);
      if (kickedAt && Date.now() - kickedAt < 10 * 60 * 1000) {
        if (ws.readyState === 1) ws.close(4001, 'kicked');
        return;
      }
      ws.riderId = riderId;
      const riderState = upsertRiderInRoom(room, r, riderId);

      // Acknowledge to sender + broadcast to all other peers in room
      if (ws.readyState === 1) {
        ws.send(
          JSON.stringify({
            type: 'ack',
            riderId,
            roomRiders: room.riders.size,
            serverTime: riderState.updatedAt
          })
        );
      }
      broadcastRoom(room, { type: 'rider_update', rider: riderState, serverTime: riderState.updatedAt }, ws);
      return;
    }

    if (msg.type === 'status_ping') {
      const riderId = ws.riderId || (typeof msg.riderId === 'string' ? msg.riderId.slice(0, 48) : null);
      if (!riderId) return;
      const existing = room.riders.get(riderId);
      const text = String(msg.text || '').slice(0, 120);
      const sos = Boolean(msg.sos);
      const loud = Boolean(msg.loud);
      const phone =
        typeof msg.phone === 'string' && msg.phone.trim()
          ? msg.phone.trim().slice(0, 24)
          : existing?.phone || '';
      if (existing) {
        existing.statusNote = text;
        existing.sos = sos;
        if (phone) existing.phone = phone;
        existing.updatedAt = Date.now();
        room.riders.set(riderId, existing);
        broadcastRoom(room, { type: 'rider_update', rider: existing, serverTime: existing.updatedAt });
      }
      broadcastRoom(room, {
        type: 'status_ping',
        riderId,
        riderName: existing?.name || String(msg.riderName || 'Друг').slice(0, 28),
        color: existing?.color || '#38bdf8',
        text,
        sos,
        loud,
        phone,
        lat: existing?.lat ?? null,
        lng: existing?.lng ?? null,
        piste: existing?.currentPiste || '',
        serverTime: Date.now()
      });
      return;
    }

    if (msg.type === 'rally_set' && msg.rally) {
      const rp = msg.rally;
      if (typeof rp.lat !== 'number' || typeof rp.lng !== 'number') return;
      const id = typeof rp.id === 'string' && rp.id ? rp.id.slice(0, 32) : crypto.randomUUID().slice(0, 12);
      const rally = {
        id,
        title: String(rp.title || 'Точка сбора').slice(0, 48),
        note: String(rp.note || '').slice(0, 120),
        etaText: String(rp.etaText || '').slice(0, 24),
        lat: rp.lat,
        lng: rp.lng,
        altitude: typeof rp.altitude === 'number' ? Math.round(rp.altitude) : null,
        authorName: String(rp.authorName || 'Друг').slice(0, 28),
        authorColor: typeof rp.authorColor === 'string' ? rp.authorColor.slice(0, 20) : '#ff5a1f',
        createdAt: Date.now()
      };
      if (room.rallyPoints.size >= 6) {
        const oldestKey = room.rallyPoints.keys().next().value;
        if (oldestKey) room.rallyPoints.delete(oldestKey);
      }
      room.rallyPoints.set(id, rally);
      broadcastRoom(room, {
        type: 'rally_update',
        rallyPoints: Array.from(room.rallyPoints.values()),
        latest: rally
      });
      return;
    }

    if (msg.type === 'rally_clear') {
      if (msg.id) room.rallyPoints.delete(String(msg.id));
      else room.rallyPoints.clear();
      broadcastRoom(room, {
        type: 'rally_update',
        rallyPoints: Array.from(room.rallyPoints.values())
      });
      return;
    }

    if (msg.type === 'clear_sos') {
      const targetId =
        typeof msg.targetRiderId === 'string' && msg.targetRiderId
          ? msg.targetRiderId.slice(0, 48)
          : ws.riderId;
      if (targetId && room.riders.has(targetId)) {
        const r = room.riders.get(targetId);
        r.sos = false;
        r.statusNote = 'SOS отключён ✅';
        r.updatedAt = Date.now();
        room.riders.set(targetId, r);
        broadcastRoom(room, { type: 'rider_update', rider: r, serverTime: r.updatedAt });
      }
      return;
    }

    if (msg.type === 'leave' && ws.riderId) {
      room.riders.delete(ws.riderId);
      broadcastRoom(room, serializeRoom(room));
      ws.riderId = null;
      return;
    }

    if (msg.type === 'kick' && typeof msg.targetRiderId === 'string') {
      const targetId = msg.targetRiderId.slice(0, 48);
      const byName = String(msg.byName || 'Участник').slice(0, 28);
      room.riders.delete(targetId);
      if (room.kickedIds) room.kickedIds.set(targetId, Date.now());
      broadcastRoom(room, {
        type: 'kicked',
        targetRiderId: targetId,
        byName,
        serverTime: Date.now()
      });
      for (const client of room.clients) {
        if (client.riderId === targetId) {
          client.riderId = null;
          try {
            client.close(4001, 'kicked');
          } catch {
            // ignore
          }
        }
      }
      broadcastRoom(room, serializeRoom(room));
    }
  });

  ws.on('close', () => {
    room.clients.delete(ws);
    if (ws.riderId && room.riders.has(ws.riderId)) {
      const r = room.riders.get(ws.riderId);
      r.online = false;
      room.riders.set(ws.riderId, r);
      broadcastRoom(room, { type: 'rider_update', rider: r, serverTime: Date.now() });
    }
  });
});

// Warm up Krasnaya Polyana live open/closed statuses immediately on boot
refreshLiveResortStatus(true)
  .then((d) => {
    const summary = d.resorts
      .map((r) => `${r.id}: ${r.openTrails} open / ${r.plannedTrails} planned / ${r.totalTrails} total`)
      .join(' | ');
    console.log('[liveStatus] Warmed:', summary);
  })
  .catch((e) => console.warn('[liveStatus] Warmup warning:', e.message));

// Background refresh every 10 minutes + WebSocket heartbeat every 20s
const liveTimer = setInterval(() => {
  refreshLiveResortStatus(true).catch(() => undefined);
}, 10 * 60 * 1000);

const hbTimer = setInterval(() => {
  const now = Date.now();
  for (const ws of wss.clients) {
    if (ws.isAlive === false) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    ws.ping();
  }
  for (const [code, room] of rooms.entries()) {
    if (room.clients.size === 0 && now - room.lastActivity > ROOM_TTL_MS) {
      rooms.delete(code);
    }
  }
}, 20000);

wss.on('close', () => {
  clearInterval(hbTimer);
  clearInterval(liveTimer);
});

server.listen(PORT, HOST, () => {
  console.log(`Ski Friend v2 listening on http://${HOST}:${PORT}`);
});
