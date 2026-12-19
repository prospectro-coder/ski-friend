import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const SIDESTORE_DIR = path.resolve(__dirname, '../sidestore');
export const IPA_FILENAME = 'SkiFriend.ipa';
export const IPA_VERSION = '2.11.0';
export const IPA_BUILD = '2110';

function getIpaInfo() {
  const ipaPath = path.join(SIDESTORE_DIR, IPA_FILENAME);
  if (!fs.existsSync(ipaPath)) {
    return { exists: false, path: ipaPath, size: 0, date: '2026-12-18', sha256: '' };
  }
  const stat = fs.statSync(ipaPath);
  const hash = crypto.createHash('sha256').update(fs.readFileSync(ipaPath)).digest('hex');
  return {
    exists: true,
    path: ipaPath,
    size: stat.size,
    date: stat.mtime.toISOString().slice(0, 10),
    sha256: hash
  };
}

export function buildSideStoreSourceJson(origin) {
  const ipa = getIpaInfo();
  const base = origin.replace(/\/$/, '');

  return {
    name: 'Ski Friend Official Source',
    subtitle: 'Трекер склонов, трасс Красной Поляны и живой GPS с друзьями',
    description:
      'Официальный источник Ski Friend для SideStore и AltStore. Нативная сборка для iPhone с полноценным фоновым GPS (CoreLocation) при заблокированном экране в кармане.',
    iconURL: `${base}/icon-512.png`,
    headerURL: `${base}/screen-map.png`,
    website: base,
    tintColor: '#0EA5E9',
    featuredApps: ['io.skifriend.app'],
    apps: [
      {
        name: 'Ski Friend',
        bundleIdentifier: 'io.skifriend.app',
        developerName: 'Ski Friend Team',
        subtitle: 'Трассы Красной Поляны, скорость и живой GPS с друзьями',
        localizedDescription:
          'Нативное iOS-приложение для лыжников и сноубордистов.\n\n• Полные векторные карты спусков Эсто-Садка / Красной Поляны (Курорт Красная Поляна, Роза Хутор, Газпром Лаура и Альпика) с живым статусом открытых трасс и канаток.\n• Настоящий фоновый GPS при заблокированном экране iPhone в кармане куртки.\n• Двусторонний живой радар друзей в группе дня по короткому коду/ссылке, разница по высоте (▲/▼), точки сбора и SOS.\n• Запись трека с фильтром Калмана, авторазделение спусков и подъёмников, экспорт GPX.',
        iconURL: `${base}/icon-512.png`,
        tintColor: '#0EA5E9',
        category: 'sports',
        screenshotURLs: [`${base}/screen-map.png`, `${base}/screen-slopes.png`],
        versions: [
          {
            version: IPA_VERSION,
            buildVersion: IPA_BUILD,
            date: ipa.date,
            localizedDescription:
              'Релиз 2.2.0: нативный фоновый CoreLocation GPS при заблокированном экране, живые статусы открытых трасс Красной Поляны (336 трасс и 70 канаток), плавный зум +/-, двусторонний GPS-радар друзей.',
            downloadURL: `${base}/sidestore/${IPA_FILENAME}`,
            size: ipa.size || 6500000,
            minOSVersion: '15.0',
            ...(ipa.sha256 ? { sha256: ipa.sha256 } : {})
          }
        ],
        appPermissions: {
          entitlements: [],
          privacy: {
            NSLocationWhenInUseUsageDescription:
              'Точный GPS для отображения вашей позиции на карте трасс, скорости и поиска друзей на склоне.',
            NSLocationAlwaysAndWhenInUseUsageDescription:
              'Фоновый доступ к GPS для записи трека и передачи вашей геопозиции друзьям при заблокированном экране iPhone.'
          }
        }
      }
    ],
    news: [
      {
        title: 'Ski Friend v2.2.0 для SideStore',
        identifier: 'skifriend-v220',
        caption: 'Нативный фоновый GPS + актуальные открытые трассы Красной Поляны',
        date: ipa.date,
        tintColor: '#0EA5E9',
        appID: 'io.skifriend.app',
        notify: false
      }
    ]
  };
}

export function renderIosInstallHtml(origin) {
  const ipa = getIpaInfo();
  const base = origin.replace(/\/$/, '');
  const sourceUrl = `${base}/sidestore/source.json`;
  const sidestoreDeepLink = `sidestore://source?url=${encodeURIComponent(sourceUrl)}`;
  const altstoreDeepLink = `altstore://source?url=${encodeURIComponent(sourceUrl)}`;
  const sizeMb = ipa.exists ? `${(ipa.size / (1024 * 1024)).toFixed(1)} МБ` : '';

  return `<!DOCTYPE html>
<html lang="ru">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <title>Ski Friend для iPhone — SideStore / AltStore</title>
  <meta name="theme-color" content="#071321" />
  <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
  <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100dvh;
      background: radial-gradient(circle at 50% 0%, #0f2c4e 0%, #071321 55%);
      color: #f3f8ff;
      font-family: -apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI', sans-serif;
      padding: calc(20px + env(safe-area-inset-top, 0px)) 16px calc(36px + env(safe-area-inset-bottom, 0px));
    }
    .wrap { max-width: 480px; margin: 0 auto; display: flex; flex-direction: column; gap: 14px; }
    .hero { display: flex; align-items: center; gap: 16px; padding: 18px; border-radius: 22px; background: rgba(13, 30, 50, 0.88); border: 1px solid rgba(56, 189, 248, 0.32); }
    .hero img { width: 72px; height: 72px; border-radius: 18px; box-shadow: 0 10px 24px rgba(0,0,0,0.45); }
    h1 { margin: 0; font-size: 23px; font-weight: 900; }
    .sub { margin: 4px 0 0; font-size: 13px; color: #93b0cf; line-height: 1.4; }
    .badge { display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 999px; font-size: 12px; font-weight: 800; margin-top: 8px; }
    .badge.ok { background: rgba(34,197,94,0.18); color: #4ade80; border: 1px solid rgba(34,197,94,0.45); }
    .badge.wait { background: rgba(245,158,11,0.18); color: #fbbf24; border: 1px solid rgba(245,158,11,0.45); }
    .card { padding: 16px; border-radius: 20px; background: rgba(13, 30, 50, 0.86); border: 1px solid rgba(148, 197, 255, 0.18); display: flex; flex-direction: column; gap: 10px; }
    .card h2 { margin: 0; font-size: 16px; font-weight: 800; }
    .btn { display: flex; align-items: center; justify-content: center; gap: 8px; min-height: 52px; padding: 0 16px; border-radius: 15px; font-size: 15px; font-weight: 800; text-decoration: none; border: 1px solid transparent; cursor: pointer; }
    .btn-primary { background: linear-gradient(135deg, #0ea5e9, #2563eb); color: #fff; }
    .btn-orange { background: linear-gradient(135deg, #ff5a1f, #ea580c); color: #fff; }
    .btn-ghost { background: rgba(148, 163, 184, 0.14); border-color: rgba(148, 197, 255, 0.24); color: #f3f8ff; }
    .btn-disabled { opacity: 0.55; pointer-events: none; }
    .code-box { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; background: rgba(4, 12, 22, 0.7); border: 1px solid rgba(148, 197, 255, 0.2); border-radius: 12px; padding: 10px 12px; color: #7dd3fc; word-break: break-all; }
    .step { display: flex; gap: 10px; font-size: 13.5px; line-height: 1.45; color: #cbd5e1; }
    .num { width: 26px; height: 26px; border-radius: 8px; background: rgba(56,189,248,0.2); color: #38bdf8; font-weight: 900; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="hero">
      <img src="/icon-192.png" alt="Ski Friend" />
      <div>
        <h1>Ski Friend v${IPA_VERSION}</h1>
        <p class="sub">Нативная версия для iPhone с фоновым GPS в кармане — установка бесплатно (\$0) через SideStore</p>
        ${
          ipa.exists
            ? `<div class="badge ok">● IPA готов к установке · ${sizeMb}</div>`
            : `<div class="badge wait">● Источник готов · ждём сборку SkiFriend.ipa</div>`
        }
      </div>
    </div>

    <div class="card">
      <h2>1. Добавить репозиторий в SideStore / AltStore</h2>
      <a class="btn btn-primary" href="${sidestoreDeepLink}">Добавить в SideStore (1 тап)</a>
      <a class="btn btn-ghost" href="${altstoreDeepLink}">Добавить в AltStore</a>
      <a class="btn btn-orange ${ipa.exists ? '' : 'btn-disabled'}" href="/sidestore/${IPA_FILENAME}">
        ${ipa.exists ? `Скачать ${IPA_FILENAME} напрямую (${sizeMb})` : 'SkiFriend.ipa ещё не загружен на сервер'}
      </a>
      <div class="code-box" id="src-url">${sourceUrl}</div>
      <button class="btn btn-ghost" onclick="navigator.clipboard?.writeText('${sourceUrl}').then(() => this.textContent = 'Ссылка источника скопирована!')">
        Скопировать ссылку источника вручную
      </button>
    </div>

    <div class="card">
      <h2>2. Как установить на iPhone за \$0</h2>
      <div class="step"><div class="num">1</div><div>Если ещё нет <b>SideStore</b>, поставь его по инструкции на <a href="https://sidestore.io" style="color:#38bdf8" target="_blank">sidestore.io</a> (1 раз через ПК/Mac за 3 минуты, дальше компьютер не нужен).</div></div>
      <div class="step"><div class="num">2</div><div>Нажми <b>«Добавить в SideStore»</b> выше → в каталоге появится <b>Ski Friend</b> → нажми <b>FREE</b>.</div></div>
      <div class="step"><div class="num">3</div><div>После установки зайди в <b>Настройки iPhone → Основные → VPN и управление устройством → Доверять</b> и выдай Ski Friend доступ к геолокации <b>«Всегда» + «Точная геопозиция»</b>.</div></div>
    </div>

    <a class="btn btn-ghost" href="/">← Вернуться в веб-версию Ski Friend</a>
  </div>
</body>
</html>`;
}

export function serveIpaFile(req, res) {
  const ipa = getIpaInfo();
  if (!ipa.exists) {
    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(
      req.method === 'HEAD'
        ? undefined
        : JSON.stringify({
            error: 'SkiFriend.ipa not uploaded yet',
            hint: 'Run GitHub Actions workflow (.github/workflows/build-ios-ipa.yml) or scripts/build-ipa.sh to publish SkiFriend.ipa'
          })
    );
    return;
  }
  res.writeHead(200, {
    'Content-Type': 'application/octet-stream',
    'Content-Length': ipa.size,
    'Content-Disposition': `attachment; filename="${IPA_FILENAME}"`,
    'Cache-Control': 'no-cache'
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  fs.createReadStream(ipa.path).pipe(res);
}
