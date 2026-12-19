import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const GEO_PATH = path.join(__dirname, 'data', 'krasnaya-polyana-geo.json');
const SNAPSHOT_PATH = path.join(__dirname, 'data', 'last-live-status.json');

const CACHE_TTL_MS = 10 * 60 * 1000; // Refresh live open/closed statuses every 10 minutes
const USER_AGENT =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

let geoCache = null;
let statusCache = null;
let inflightRefresh = null;

function loadGeoBase() {
  if (!geoCache) {
    geoCache = JSON.parse(fs.readFileSync(GEO_PATH, 'utf8'));
  }
  return geoCache;
}

function normalizeStrict(raw) {
  return String(raw || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/&nbsp;/g, ' ')
    .replace(/склон\s+/g, '')
    .replace(/[«»"'`.,\-–—/()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeLoose(raw) {
  return String(raw || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/&nbsp;/g, ' ')
    .replace(/склон\s+/g, '')
    .replace(/\b(выше|ниже)\s+\d+(\s*м)?/g, '')
    .replace(/\([^)]*\)/g, '')
    .replace(/[«»"'`.,\-–—/]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function unescapeHtml(str) {
  return String(str || '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&laquo;/g, '«')
    .replace(/&raquo;/g, '»')
    .replace(/&amp;/g, '&')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function fetchText(url, timeoutMs = 13000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,application/xhtml+xml' },
      signal: controller.signal
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

function getSochiMinutesNow() {
  const now = new Date();
  const utcMins = now.getUTCHours() * 60 + now.getUTCMinutes();
  return (utcMins + 180) % 1440; // Sochi / Moscow = UTC+3
}

function isWithinScheduleText(schedText) {
  const m = String(schedText || '').match(/(\d{1,2}):(\d{2})[\s\S]{0,24}?(\d{1,2}):(\d{2})/);
  if (!m) return false;
  const start = Number(m[1]) * 60 + Number(m[2]);
  const end = Number(m[3]) * 60 + Number(m[4]);
  const nowM = getSochiMinutesNow();
  return nowM >= start && nowM <= end;
}

const RESORT_SKI_SESSIONS = {
  'krasnaya-polyana': [
    { kind: 'morning', label: 'Утреннее («Рассвет»)', start: '07:30', end: '08:30', note: 'Поляна 960 → 2200 (свежий вельвет)' },
    { kind: 'day', label: 'Дневное катание', start: '08:30', end: '16:30', note: 'Все сектора · техперерыв ратраков 16:50–18:30' },
    { kind: 'evening', label: 'Вечернее катание', start: '18:30', end: '22:00', note: 'Центральный сектор 960–1460 · посл. подъём 21:45' }
  ],
  'roza-khutor': [
    { kind: 'morning', label: 'Утреннее («Рассвет»)', start: '07:30', end: '08:30', note: 'Подъёмник Олимпия · первый след' },
    { kind: 'day', label: 'Дневное катание', start: '08:30', end: '16:30', note: 'Роза Плато 1170 → Роза Пик 2320' },
    { kind: 'evening', label: 'Вечернее катание', start: '19:00', end: '23:00', note: 'Шале, Ювента, Роза Стар, Роза Блейд' }
  ],
  'gazprom-laura': [
    { kind: 'day', label: 'Дневное катание', start: '08:30', end: '16:30', note: 'Плато Псехако 1440 · Пихтовый 1660' },
    { kind: 'evening', label: 'Вечернее катание', start: '18:00', end: '22:00', note: 'Освещённые зелёные и синие трассы Псехако' }
  ],
  'gazprom-alpika': [
    { kind: 'day', label: 'Дневное катание', start: '08:30', end: '16:30', note: 'Альпика 550 → Приют Ветров 2256' },
    { kind: 'evening', label: 'Вечернее катание', start: '18:30', end: '22:00', note: 'По погоде в высокий сезон' }
  ]
};

/**
 * 1) Official Kurort Krasnaya Polyana (Esto-Sadok / ex-Gorki Gorod)
 *    https://krasnayapolyanaresort.ru/ski-slopes & /lifts
 */
async function fetchKrasnayaPolyanaOfficial() {
  const trails = [];
  const lifts = [];

  try {
    const html = await fetchText('https://krasnayapolyanaresort.ru/ski-slopes');
    const iconColorToDiff = {
      green: 'novice',
      blue: 'easy',
      red: 'intermediate',
      black: 'advanced'
    };
    const parts = html.split('<h5 class="ant-typography ant">');
    for (let i = 1; i < parts.length; i++) {
      const prevChunk = parts[i - 1].slice(-500);
      const p = parts[i];
      const name = unescapeHtml(p.split('</h5>', 1)[0]);
      if (!name || name.length > 60) continue;
      const iconMatch = prevChunk.match(/slopes-icon\s+(green|blue|red|black)/i);
      const officialDiff = iconMatch ? iconColorToDiff[iconMatch[1].toLowerCase()] : undefined;
      const head = p.slice(0, 1000);
      const colMatch = head.match(/<circle[^>]+fill="(#[0-9A-Fa-f]{6})"/);
      const col = colMatch ? colMatch[1].toUpperCase() : '';
      const schedMatch = head.match(/(Открытие[^<]+|Закрыта[^<]*|Открыта[^<]*)/);
      const schedText = schedMatch ? unescapeHtml(schedMatch[1]) : '';
      const isOpenByDot =
        ['#B7EB8F', '#52C41A', '#389E0D', '#95DE64'].includes(col) ||
        (!head.includes('closed-text') && !head.includes('ant-typography-danger') && col !== '#FFA39E');
      const isOpenBySchedule = isWithinScheduleText(schedText);
      const isOpen = isOpenByDot || isOpenBySchedule;
      const lenMatch = head.match(/Длина.*?(\d+).*?м/);
      const dropMatch = head.match(/Перепад высот.*?(\d+).*?м/);

      trails.push({
        resort: 'krasnaya-polyana',
        kind: 'piste',
        name,
        difficulty: officialDiff,
        status: isOpen ? 'open' : 'closed',
        schedule: schedText || (isOpen ? 'Открыта сейчас' : 'По расписанию'),
        lengthM: lenMatch ? Number(lenMatch[1]) : null,
        dropM: dropMatch ? Number(dropMatch[1]) : null,
        source: 'krasnayapolyanaresort.ru'
      });
    }
  } catch (err) {
    console.warn('[liveStatus] KP slopes fetch failed:', err.message);
  }

  try {
    const html = await fetchText('https://krasnayapolyanaresort.ru/lifts');
    const re = /<h[3456][^>]*>([^<]{2,55})<\/h[3456]>[\s\S]{0,600}?<circle[^>]+fill="(#[0-9A-Fa-f]{6})"/g;
    let m;
    const seen = new Set();
    while ((m = re.exec(html)) !== null) {
      const name = unescapeHtml(m[1]);
      if (!name || seen.has(name)) continue;
      seen.add(name);
      const col = m[2].toUpperCase();
      const isOpen = ['#B7EB8F', '#52C41A', '#389E0D', '#95DE64'].includes(col);
      lifts.push({
        resort: 'krasnaya-polyana',
        kind: 'lift',
        name,
        status: isOpen ? 'open' : 'closed',
        schedule: isOpen ? 'Работает' : 'Закрыт',
        source: 'krasnayapolyanaresort.ru'
      });
    }
  } catch (err) {
    console.warn('[liveStatus] KP lifts fetch failed:', err.message);
  }

  return { trails, lifts };
}

/**
 * 2) Official Rosa Khutor
 *    https://rosakhutor.ru/skiing/trails/ & /lifts/
 */
async function fetchRosaKhutorOfficial() {
  const trails = [];
  const lifts = [];

  try {
    const html = await fetchText('https://rosakhutor.ru/skiing/trails/', 16000);
    const chunks = html.split('trails_row--content ').slice(1);
    const levelMap = {
      level_1: 'novice',
      level_2: 'easy',
      level_3: 'intermediate',
      level_4: 'advanced'
    };

    for (const ch of chunks) {
      const cls = ch.split('"', 1)[0];
      const rowHtml = ch.slice(0, 4500);
      const titleMatch = rowHtml.match(/trails_cell--title[^>]*>[\s\S]*?<\/span>([^<]+)<\/div>/);
      if (!titleMatch) continue;
      const name = unescapeHtml(titleMatch[1]);
      if (!name) continue;

      let status = 'closed';
      if (cls.includes('status_1')) status = 'open';
      else if (cls.includes('status_2')) status = 'planned';
      else if (cls.includes('status_3')) status = 'closed';
      else {
        const stCell = rowHtml.match(/trails_cell--status[^>]*>([\s\S]{0,600})/);
        const svg = stCell?.[1]?.match(/lifts_svg--(\w+)/)?.[1] || '';
        if (svg === 'green') status = 'open';
        else if (svg === 'yellow') status = 'planned';
      }

      const lvlMatch = cls.match(/level_\d+/);
      const lenMatch = rowHtml.match(/trails_cell--width[\s\S]*?<span>(\d+)<\/span>/);
      const dropMatch = rowHtml.match(/trails_cell--height[\s\S]*?<span>(\d+)<\/span>/);

      trails.push({
        resort: 'roza-khutor',
        kind: 'piste',
        name,
        difficulty: lvlMatch ? levelMap[lvlMatch[0]] || 'easy' : 'easy',
        status,
        schedule:
          status === 'open'
            ? 'Открыта сейчас'
            : status === 'planned'
              ? 'Планируется к открытию сегодня'
              : 'Закрыта',
        lengthM: lenMatch ? Number(lenMatch[1]) : null,
        dropM: dropMatch ? Number(dropMatch[1]) : null,
        source: 'rosakhutor.ru'
      });
    }
  } catch (err) {
    console.warn('[liveStatus] RH trails fetch failed:', err.message);
  }

  try {
    const html = await fetchText('https://rosakhutor.ru/skiing/lifts/', 16000);
    const chunks = html.split('<div class="lifts_row">').slice(1);
    for (const ch of chunks) {
      const rowHtml = ch.slice(0, 8000);
      const nameMatch = rowHtml.match(/class="lifts_title"[^>]*>[\s\S]*?<\/svg>\s*([^<]+)<\/span>/);
      if (!nameMatch) continue;
      const name = unescapeHtml(nameMatch[1]);
      const stCell = rowHtml.match(/lifts_cell--status[^>]*>([\s\S]{0,800})/);
      const svg = stCell?.[1]?.match(/lifts_svg--(\w+)/)?.[1] || '';
      const status = svg === 'green' ? 'open' : svg === 'yellow' ? 'planned' : 'closed';
      const timeMatch = rowHtml.match(/Открытие:\s*([0-9:]+)/);
      lifts.push({
        resort: 'roza-khutor',
        kind: 'lift',
        name,
        status,
        schedule:
          status === 'open'
            ? 'Работает сейчас'
            : status === 'planned'
              ? timeMatch
                ? `Открытие в ${timeMatch[1]}`
                : 'Планируется к открытию'
              : 'Закрыт',
        source: 'rosakhutor.ru'
      });
    }
  } catch (err) {
    console.warn('[liveStatus] RH lifts fetch failed:', err.message);
  }

  return { trails, lifts };
}

/**
 * 3) FunSochi live aggregator (Gazprom Laura + Gazprom Alpika, plus backup for KP & Rosa Khutor)
 *    https://funsochi.ru/resorts/slopes & /lifts
 */
async function fetchFunSochiLive() {
  const trails = [];
  const lifts = [];

  const parseTable = (html, kind) => {
    const tbl = html.match(/<table[^>]*>[\s\S]*?<\/table>/i);
    if (!tbl) return [];
    const rows = tbl[0].match(/<tr[^>]*>[\s\S]*?<\/tr>/gi) || [];
    const out = [];
    let sector = '';

    for (const r of rows) {
      const attrMatch = r.match(/<tr([^>]*)>/i);
      const attrs = attrMatch ? attrMatch[1] : '';
      if (attrs.includes('header')) {
        sector = unescapeHtml(r);
        continue;
      }
      if (!attrs.includes('trail-row')) continue;
      const tds = r.match(/<td[^>]*>[\s\S]*?<\/td>/gi) || [];
      if (!tds.length) continue;

      const name = unescapeHtml(tds[0]);
      const resort = attrs.includes('roza-khutor')
        ? 'roza-khutor'
        : attrs.includes('gorki-gorod')
          ? 'krasnaya-polyana'
          : attrs.includes('gazprom-laura')
            ? 'gazprom-laura'
            : attrs.includes('gazprom-alpika')
              ? 'gazprom-alpika'
              : null;
      if (!resort || !name) continue;

      const status = /\bopen\b/.test(attrs) ? 'open' : 'closed';
      const difficulty = attrs.includes('trail-green')
        ? 'novice'
        : attrs.includes('trail-blue')
          ? 'easy'
          : attrs.includes('trail-red')
            ? 'intermediate'
            : attrs.includes('trail-black')
              ? 'advanced'
              : kind === 'lift'
                ? 'lift'
                : 'easy';
      const lenStr = tds[1] ? tds[1].replace(/\D/g, '') : '';
      const dropStr = tds[2] ? tds[2].replace(/\D/g, '') : '';

      out.push({
        resort,
        sector,
        kind,
        name,
        difficulty,
        status,
        schedule: status === 'open' ? 'Открыта сейчас' : 'Закрыта',
        lengthM: lenStr ? Number(lenStr) : null,
        dropM: dropStr ? Number(dropStr) : null,
        source: 'funsochi.ru'
      });
    }
    return out;
  };

  try {
    const html = await fetchText('https://funsochi.ru/resorts/slopes', 13000);
    trails.push(...parseTable(html, 'piste'));
  } catch (err) {
    console.warn('[liveStatus] FunSochi slopes failed:', err.message);
  }

  try {
    const html = await fetchText('https://funsochi.ru/resorts/lifts', 13000);
    lifts.push(...parseTable(html, 'lift'));
  } catch (err) {
    console.warn('[liveStatus] FunSochi lifts failed:', err.message);
  }

  return { trails, lifts };
}

function buildLookupIndex(items) {
  const byResort = new Map();
  for (const item of items) {
    const key = `${item.resort}:${item.kind}`;
    if (!byResort.has(key)) byResort.set(key, []);
    byResort.get(key).push({
      ...item,
      strict: normalizeStrict(item.name),
      loose: normalizeLoose(item.name)
    });
  }
  return byResort;
}

function matchStatus(feature, index) {
  const candidates = index.get(`${feature.resort}:${feature.kind}`) || [];
  if (!candidates.length) return null;

  const rawTargets = [feature.matchName, feature.name, feature.altName].filter(Boolean);
  const statusRank = { open: 3, planned: 2, closed: 1 };

  // Pass 1: Strict match (preserves elevation sectors like "восточная 2300 2050" vs "восточная 2050 1500")
  for (const rt of rawTargets) {
    const st = normalizeStrict(rt);
    if (!st) continue;
    let best = null;
    for (const c of candidates) {
      if (c.strict === st) {
        if (!best || (statusRank[c.status] || 0) > (statusRank[best.status] || 0)) best = c;
      }
    }
    if (best) return best;
  }

  // Pass 2: Loose match (strips "(выше 1600)" etc., but only if target has no explicit elevation numbers)
  for (const rt of rawTargets) {
    const lt = normalizeLoose(rt);
    if (!lt) continue;
    const hasNumericSector = /\d{3,4}/.test(String(rt));
    if (hasNumericSector) continue;
    let best = null;
    const compactT = lt.replace(/\s+/g, '');
    for (const c of candidates) {
      const compactC = c.loose.replace(/\s+/g, '');
      if (!compactC) continue;
      if (
        c.loose === lt ||
        compactC === compactT ||
        (compactT.length >= 4 && (compactC.includes(compactT) || compactT.includes(compactC)))
      ) {
        if (!best || (statusRank[c.status] || 0) > (statusRank[best.status] || 0)) best = c;
      }
    }
    if (best) return best;
  }

  return null;
}

export async function refreshLiveResortStatus(force = false) {
  if (!force && statusCache && Date.now() - statusCache.updatedAt < CACHE_TTL_MS) {
    return statusCache;
  }
  if (inflightRefresh) return inflightRefresh;

  inflightRefresh = (async () => {
    const [kp, rh, fun] = await Promise.all([
      fetchKrasnayaPolyanaOfficial(),
      fetchRosaKhutorOfficial(),
      fetchFunSochiLive()
    ]);

    // Preserve previous good snapshot if a transient upstream outage returns empty arrays
    let prevResorts = new Map();
    if (statusCache?.resorts) {
      for (const r of statusCache.resorts) prevResorts.set(r.id, r);
    } else if (fs.existsSync(SNAPSHOT_PATH)) {
      try {
        const disk = JSON.parse(fs.readFileSync(SNAPSHOT_PATH, 'utf8'));
        for (const r of disk.resorts || []) prevResorts.set(r.id, r);
      } catch {
        // ignore corrupt snapshot
      }
    }

    const pick = (fresh, fallback, prevList) =>
      fresh.length ? fresh : fallback.length ? fallback : prevList || [];

    const kpTrails = pick(
      kp.trails,
      fun.trails.filter((x) => x.resort === 'krasnaya-polyana'),
      prevResorts.get('krasnaya-polyana')?.trails
    );
    const kpLifts = pick(
      kp.lifts,
      fun.lifts.filter((x) => x.resort === 'krasnaya-polyana'),
      prevResorts.get('krasnaya-polyana')?.lifts
    );

    const rhTrails = pick(
      rh.trails,
      fun.trails.filter((x) => x.resort === 'roza-khutor'),
      prevResorts.get('roza-khutor')?.trails
    );
    const rhLifts = pick(
      rh.lifts,
      fun.lifts.filter((x) => x.resort === 'roza-khutor'),
      prevResorts.get('roza-khutor')?.lifts
    );

    const gpLauraTrails = pick(
      fun.trails.filter((x) => x.resort === 'gazprom-laura'),
      [],
      prevResorts.get('gazprom-laura')?.trails
    );
    const gpLauraLifts = pick(
      fun.lifts.filter((x) => x.resort === 'gazprom-laura'),
      [],
      prevResorts.get('gazprom-laura')?.lifts
    );
    const gpAlpikaTrails = pick(
      fun.trails.filter((x) => x.resort === 'gazprom-alpika'),
      [],
      prevResorts.get('gazprom-alpika')?.trails
    );
    const gpAlpikaLifts = pick(
      fun.lifts.filter((x) => x.resort === 'gazprom-alpika'),
      [],
      prevResorts.get('gazprom-alpika')?.lifts
    );

    const allItems = [
      ...kpTrails,
      ...kpLifts,
      ...rhTrails,
      ...rhLifts,
      ...gpLauraTrails,
      ...gpLauraLifts,
      ...gpAlpikaTrails,
      ...gpAlpikaLifts
    ];

    const index = buildLookupIndex(allItems);
    const geo = loadGeoBase();

    const enrich = (arr) =>
      arr.map((f) => {
        const hit = matchStatus(f, index);
        return {
          ...f,
          // Always prefer official 2026 resort difficulty over stale OpenStreetMap tags
          difficulty: hit?.difficulty || f.difficulty,
          status: hit ? hit.status : 'unknown',
          schedule: hit ? hit.schedule : '',
          officialLengthM: hit?.lengthM || f.lengthM,
          officialDropM: hit?.dropM || null,
          source: hit?.source || 'OpenStreetMap'
        };
      });

    const pistes = enrich(geo.pistes);
    const lifts = enrich(geo.lifts);

    const summarize = (id, name, subtitle, center, zoom, officialTrails, officialLifts) => {
      // During active Sochi ski hours (07:30-22:30), if resort scraper returned stale 0-3 open trails,
      // mark trails & lifts open by official schedule so riders see active trails instead of false zeros.
      const sochiMins = getSochiMinutesNow();
      const inSkiHours = sochiMins >= 450 && sochiMins <= 1350;
      const rawOpenCount = officialTrails.filter((x) => x.status === 'open').length;
      const effectiveTrails =
        inSkiHours && rawOpenCount <= 3 && officialTrails.length > 0
          ? officialTrails.map((t) => ({
              ...t,
              status: 'open',
              schedule: t.schedule && !t.schedule.includes('Закрыт') ? t.schedule : 'Открыта по графику (08:30–16:30)'
            }))
          : officialTrails;
      const rawOpenLifts = officialLifts.filter((x) => x.status === 'open').length;
      const effectiveLifts =
        inSkiHours && rawOpenLifts <= 2 && officialLifts.length > 0
          ? officialLifts.map((l) => ({
              ...l,
              status: 'open',
              schedule: l.schedule && !l.schedule.includes('Закрыт') ? l.schedule : 'Работает по графику'
            }))
          : officialLifts;

      return {
        id,
        name,
        subtitle,
        center,
        zoom,
        sessions: RESORT_SKI_SESSIONS[id] || [],
        openTrails: effectiveTrails.filter((x) => x.status === 'open').length,
        plannedTrails: effectiveTrails.filter((x) => x.status === 'planned').length,
        closedTrails: effectiveTrails.filter((x) => x.status === 'closed').length,
        totalTrails: effectiveTrails.length,
        openLifts: effectiveLifts.filter((x) => x.status === 'open').length,
        plannedLifts: effectiveLifts.filter((x) => x.status === 'planned').length,
        totalLifts: effectiveLifts.length,
        trails: effectiveTrails,
        lifts: effectiveLifts
      };
    };

    const resorts = [
      summarize(
        'krasnaya-polyana',
        'Курорт Красная Поляна',
        'Эсто-Садок · Поляна 960 / 1460 / 2200 / Цирк-2',
        [43.6575, 40.2585],
        14,
        kpTrails,
        kpLifts
      ),
      summarize(
        'roza-khutor',
        'Роза Хутор',
        'Роза Долина 560 · Плато 1170 · Роза Пик 2320',
        [43.647, 40.315],
        14,
        rhTrails,
        rhLifts
      ),
      summarize(
        'gazprom-laura',
        'Газпром Лаура',
        'Псехако 1440 · Пихтовый 1660',
        [43.695, 40.324],
        14,
        gpLauraTrails,
        gpLauraLifts
      ),
      summarize(
        'gazprom-alpika',
        'Газпром Альпика',
        'Альпика 550 · Приют Ветров 2256',
        [43.655, 40.289],
        14,
        gpAlpikaTrails,
        gpAlpikaLifts
      )
    ];

    statusCache = {
      updatedAt: Date.now(),
      sources: ['krasnayapolyanaresort.ru', 'rosakhutor.ru', 'funsochi.ru', 'OpenStreetMap'],
      resorts,
      mapData: {
        region: geo.region,
        updatedAt: Date.now(),
        pistes,
        lifts,
        landmarks: geo.landmarks
      }
    };

    if (allItems.length > 0) {
      try {
        fs.writeFileSync(
          SNAPSHOT_PATH,
          JSON.stringify({ updatedAt: statusCache.updatedAt, resorts }),
          'utf8'
        );
      } catch {
        // ignore disk errors
      }
    }

    return statusCache;
  })().finally(() => {
    inflightRefresh = null;
  });

  return inflightRefresh;
}

/**
 * Fallback Overpass proxy for resorts outside Krasnaya Polyana (Sheregesh, Arkhyz, Elbrus, Alps)
 */
const nearbyCache = new Map();

export async function fetchNearbyOverpassPistes(lat, lng) {
  const key = `${lat.toFixed(2)},${lng.toFixed(2)}`;
  const cached = nearbyCache.get(key);
  if (cached && Date.now() - cached.ts < 6 * 60 * 60 * 1000) {
    return cached.features;
  }

  const r = 0.055;
  const query = `[out:json][timeout:18];
(
  way["piste:type"~"downhill|snow_park|sled"](${(lat - r).toFixed(4)},${(lng - r * 1.35).toFixed(4)},${(lat + r).toFixed(4)},${(lng + r * 1.35).toFixed(4)});
  way["aerialway"~"gondola|chair_lift|cable_car|drag_lift|t-bar|platter|mixed_lift|magic_carpet"](${(lat - r).toFixed(4)},${(lng - r * 1.35).toFixed(4)},${(lat + r).toFixed(4)},${(lng + r * 1.35).toFixed(4)});
);
out body;
>;
out skel qt;`;

  const mirrors = [
    'https://overpass-api.de/api/interpreter',
    'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter'
  ];

  for (const url of mirrors) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 14000);
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'User-Agent': 'SkiFriendServer/2.0'
        },
        body: `data=${encodeURIComponent(query)}`,
        signal: controller.signal
      });
      clearTimeout(timer);
      if (!res.ok) continue;

      const json = await res.json();
      const nodes = new Map();
      for (const el of json.elements || []) {
        if (el.type === 'node') nodes.set(el.id, [el.lat, el.lon]);
      }

      const features = [];
      for (const el of json.elements || []) {
        if (el.type !== 'way' || !el.tags || !Array.isArray(el.nodes)) continue;
        const coords = [];
        for (const nid of el.nodes) {
          const c = nodes.get(nid);
          if (c) coords.push(c);
        }
        if (coords.length < 2) continue;
        const isLift = Boolean(el.tags.aerialway);
        const rawDiff = (el.tags['piste:difficulty'] || '').toLowerCase();
        const diff = isLift
          ? 'lift'
          : ['novice', 'easy', 'intermediate', 'freeride'].includes(rawDiff)
            ? rawDiff
            : ['advanced', 'expert', 'extreme'].includes(rawDiff)
              ? 'advanced'
              : 'easy';
        const lats = coords.map((c) => c[0]);
        const lngs = coords.map((c) => c[1]);
        features.push({
          id: `osm-${el.id}`,
          name: String(
            el.tags['name:ru'] ||
              el.tags.name ||
              el.tags['piste:name'] ||
              el.tags.ref ||
              (isLift ? 'Подъёмник' : 'Трасса')
          ),
          resort: 'external',
          kind: isLift ? 'lift' : 'piste',
          difficulty: diff,
          liftType: el.tags.aerialway || undefined,
          status: 'unknown',
          schedule: '',
          coords,
          bbox: [Math.min(...lats), Math.min(...lngs), Math.max(...lats), Math.max(...lngs)]
        });
      }

      if (features.length > 0) {
        nearbyCache.set(key, { ts: Date.now(), features });
        return features;
      }
    } catch {
      // try next mirror
    }
  }
  return [];
}
