import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BatteryCharging,
  CheckCircle2,
  CloudDownload,
  Download,
  Info,
  LocateFixed,
  Lock,
  Moon,
  Mountain,
  Radio,
  RefreshCw,
  Smartphone,
  Sun,
  User
} from 'lucide-react';
import { apiUrl, getApiOrigin, isNativeCapacitorApp } from '../engine/apiOrigin';
import { RESORT_PRESETS } from '../engine/pistes';
import { AVATAR_COLORS } from '../engine/storage';
import { APP_BUILD_LABEL, APP_VERSION } from '../version';
import type { ResortPreset, UserProfile } from '../types';

interface SettingsViewProps {
  profile: UserProfile;
  isStandalone: boolean;
  wakeLockSupported: boolean;
  wakeLockActive: boolean;
  gpsActive: boolean;
  gpsError: string;
  myPosition: {
    lat: number;
    lng: number;
    altitude: number | null;
    accuracy: number | null;
  } | null;
  pisteCount: number;
  liftCount: number;
  offlineCacheProgress: { done: number; total: number } | null;
  onUpdateProfile: (patch: Partial<UserProfile>) => void;
  onForceRequestGps: () => void;
  onOpenInstallGuide: () => void;
  onOpenPocketMode: () => void;
  onSelectResort: (resort: ResortPreset) => void;
  onPrecacheOffline: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  profile,
  isStandalone,
  wakeLockSupported,
  wakeLockActive,
  gpsActive,
  gpsError,
  myPosition,
  pisteCount,
  liftCount,
  offlineCacheProgress,
  onUpdateProfile,
  onForceRequestGps,
  onOpenInstallGuide,
  onOpenPocketMode,
  onSelectResort,
  onPrecacheOffline
}) => {
  const [serverVersion, setServerVersion] = useState<string>('');
  const [updatingApp, setUpdatingApp] = useState<boolean>(false);
  const isNativeIos = isNativeCapacitorApp();

  useEffect(() => {
    fetch(apiUrl('/api/health'), { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.version) setServerVersion(String(d.version));
      })
      .catch(() => undefined);
  }, []);

  const handleForceAppUpdate = async () => {
    setUpdatingApp(true);
    try {
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.update().catch(() => undefined)));
      }
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(
          keys.filter((k) => k.startsWith('ski-friend-shell')).map((k) => caches.delete(k))
        );
      }
    } catch {
      // ignore
    }
    window.location.reload();
  };

  const accuracyM = myPosition?.accuracy ? Math.round(myPosition.accuracy) : null;
  const isCoarseLocation = accuracyM !== null && accuracyM > 120;

  return (
    <div className="panel-stage">
      <div className="panel-inner">
        <div className="panel-header">
          <div>
            <h1 className="panel-title">iPhone и настройки</h1>
            <p className="panel-sub">Точный GPS, профиль, офлайн-карты и версия приложения</p>
          </div>
          <span className="chip tabular" style={{ fontSize: 12 }}>
            v{APP_VERSION}
          </span>
        </div>

        {/* Forced Precise GPS Request & Diagnostics Card */}
        <div
          className="card"
          style={{
            borderColor: isCoarseLocation
              ? 'rgba(245,158,11,0.55)'
              : accuracyM !== null && accuracyM <= 35
                ? 'rgba(34,197,94,0.45)'
                : 'rgba(56,189,248,0.4)',
            display: 'flex',
            flexDirection: 'column',
            gap: 10
          }}
        >
          <div className="card-title-row" style={{ marginBottom: 0 }}>
            <h2 className="card-title">
              <LocateFixed size={18} color="var(--accent)" /> Точное позиционирование (GPS)
            </h2>
            {accuracyM !== null && (
              <span
                className="chip tabular"
                style={{
                  fontSize: 11,
                  padding: '4px 9px',
                  background: isCoarseLocation ? 'rgba(245,158,11,0.18)' : 'rgba(34,197,94,0.16)',
                  borderColor: isCoarseLocation ? 'rgba(245,158,11,0.5)' : 'rgba(34,197,94,0.45)',
                  color: isCoarseLocation ? 'var(--amber)' : '#4ade80'
                }}
              >
                ±{accuracyM} м
              </span>
            )}
          </div>

          <div style={{ fontSize: 12.5, color: 'var(--text-muted)', lineHeight: 1.45 }}>
            {myPosition ? (
              isCoarseLocation ? (
                <div style={{ color: 'var(--amber)', display: 'flex', gap: 6, alignItems: 'flex-start' }}>
                  <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
                  <span>
                    Получена приблизительная позиция (±{accuracyM} м). На iPhone проверь: <b>Настройки → Конфиденциальность → Службы геолокации → Веб-сайты Safari → «Точная геопозиция: Вкл»</b>.
                  </span>
                </div>
              ) : (
                <div style={{ color: '#4ade80', display: 'flex', gap: 6, alignItems: 'center', fontWeight: 700 }}>
                  <CheckCircle2 size={15} />
                  <span className="tabular">
                    Точный GPS работает: {myPosition.lat.toFixed(5)}, {myPosition.lng.toFixed(5)}
                    {myPosition.altitude !== null ? ` · ${Math.round(myPosition.altitude)} м` : ''}
                  </span>
                </div>
              )
            ) : gpsActive ? (
              <span>Ищу спутники GPS (высокая точность)… выйди ближе к окну или открытому небу.</span>
            ) : (
              <span>
                Safari на iPhone показывает системный запрос доступа к GPS только после нажатия кнопки. Нажми ниже, чтобы принудительно запросить точный GPS.
              </span>
            )}
          </div>

          {gpsError && (
            <div style={{ fontSize: 12, color: 'var(--amber)', fontWeight: 600 }}>⚠️ {gpsError}</div>
          )}

          <button className="btn btn-primary btn-full" onClick={onForceRequestGps}>
            <LocateFixed size={18} /> Запросить точный GPS сейчас
          </button>
        </div>

        {/* Install on iPhone Home Screen Card */}
        <div
          className="card"
          style={{
            background: 'linear-gradient(135deg, rgba(14,165,233,0.22), rgba(37,99,235,0.16))',
            borderColor: 'rgba(56,189,248,0.45)'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <img
              src="/apple-touch-icon.png"
              alt="Ski Friend"
              style={{
                width: 60,
                height: 60,
                borderRadius: 15,
                boxShadow: '0 8px 20px rgba(0,0,0,0.4)',
                flexShrink: 0
              }}
            />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 800, fontSize: 16 }}>
                {isStandalone ? 'Ski Friend установлен на iPhone' : 'Иконка на рабочий стол iPhone'}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 3, lineHeight: 1.4 }}>
                {isStandalone
                  ? 'Запущено в полноэкранном режиме приложения с офлайн-кэшем трасс.'
                  : 'Открой в Safari → «Поделиться» → «На экран „Домой“» — запустится как нативное приложение без рамок браузера.'}
              </div>
            </div>
          </div>
          {!isStandalone && !isNativeIos && (
            <button
              className="btn btn-primary btn-full"
              style={{ marginTop: 12 }}
              onClick={onOpenInstallGuide}
            >
              <Smartphone size={18} /> Пошаговая инструкция для iPhone
            </button>
          )}
        </div>

        {/* Native iOS Background GPS via SideStore + OLED Pocket Mode */}
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="card-title-row" style={{ marginBottom: 0 }}>
            <h2 className="card-title">
              <Lock size={18} color="var(--orange)" /> Работа в кармане и в фоне (iOS)
            </h2>
            {isNativeIos && (
              <span className="chip" style={{ fontSize: 11, color: '#4ade80', borderColor: 'rgba(34,197,94,0.45)' }}>
                Нативное iOS ✅
              </span>
            )}
          </div>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted)', lineHeight: 1.45 }}>
            {isNativeIos
              ? 'Запущена нативная iOS-версия с фоновым CoreLocation: GPS и передача позиции друзьям продолжают работать даже при заблокированном экране в кармане.'
              : 'В Safari iOS отключает GPS при блокировке экрана. Для катания в кармане включи OLED-режим ниже или поставь нативный Ski Friend бесплатно через SideStore.'}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: isNativeIos ? '1fr' : '1fr 1fr', gap: 8 }}>
            <button className="btn btn-ghost" onClick={onOpenPocketMode}>
              <Lock size={16} /> Режим кармана OLED
            </button>
            {!isNativeIos && (
              <a
                className="btn btn-orange"
                href={`${getApiOrigin()}/ios`}
                style={{ textDecoration: 'none' }}
              >
                <Download size={16} /> SideStore (.ipa)
              </a>
            )}
          </div>
        </div>

        {/* Rider Profile */}
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="card-title-row" style={{ marginBottom: 0 }}>
            <h2 className="card-title">
              <User size={18} color="var(--accent)" /> Профиль райдера
            </h2>
          </div>

          <div>
            <label style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 700 }}>
              Имя на карте у друзей
            </label>
            <input
              className="field-input"
              style={{ marginTop: 6 }}
              value={profile.name}
              maxLength={24}
              onChange={(e) => onUpdateProfile({ name: e.target.value })}
            />
          </div>

          <div>
            <label style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 700 }}>
              Телефон (для кнопки «Позвонить» в оповещениях)
            </label>
            <input
              className="field-input"
              type="tel"
              placeholder="+7 999 123-45-67"
              style={{ marginTop: 6 }}
              value={profile.phone || ''}
              maxLength={24}
              onChange={(e) => onUpdateProfile({ phone: e.target.value })}
            />
          </div>

          <div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 700, marginBottom: 6 }}>
              Снаряд
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <button
                className={`btn ${profile.gear === 'snowboard' ? 'btn-primary' : 'btn-ghost'}`}
                onClick={() => onUpdateProfile({ gear: 'snowboard' })}
              >
                🏂 Сноуборд
              </button>
              <button
                className={`btn ${profile.gear === 'ski' ? 'btn-primary' : 'btn-ghost'}`}
                onClick={() => onUpdateProfile({ gear: 'ski' })}
              >
                🎿 Лыжи
              </button>
            </div>
          </div>

          <div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 700, marginBottom: 8 }}>
              Цвет маркера на карте
            </div>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              {AVATAR_COLORS.map((c) => (
                <button
                  key={c}
                  onClick={() => onUpdateProfile({ color: c })}
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: 12,
                    background: c,
                    border: profile.color === c ? '3px solid #ffffff' : '2px solid transparent',
                    boxShadow: profile.color === c ? '0 0 0 2px var(--accent)' : 'none',
                    cursor: 'pointer'
                  }}
                  aria-label={c}
                />
              ))}
            </div>
          </div>
        </div>

        {/* GPS, Battery & Sun Glare */}
        <div className="card">
          <div className="card-title-row">
            <h2 className="card-title">
              <BatteryCharging size={18} color="var(--green)" /> GPS, батарея и склон
            </h2>
          </div>

          <div className="toggle-row">
            <div>
              <div style={{ fontWeight: 700, fontSize: 14, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Radio size={15} color="var(--green)" /> Передавать мой GPS друзьям
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                Друзья в группе видят твою точку и скорость в реальном времени
              </div>
            </div>
            <button
              className={`switch ${profile.shareGpsWithFriends ? 'on' : ''}`}
              onClick={() =>
                onUpdateProfile({ shareGpsWithFriends: !profile.shareGpsWithFriends })
              }
              aria-label="Передавать мой GPS друзьям"
            />
          </div>

          <div className="toggle-row">
            <div>
              <div style={{ fontWeight: 700, fontSize: 14, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Sun size={15} color="var(--amber)" /> Режим яркого солнца
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                Максимальный контраст против снежных бликов
              </div>
            </div>
            <button
              className={`switch ${profile.sunMode ? 'on' : ''}`}
              onClick={() => onUpdateProfile({ sunMode: !profile.sunMode })}
              aria-label="Режим яркого солнца"
            />
          </div>

          <div className="toggle-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
            <div>
              <div style={{ fontWeight: 700, fontSize: 14 }}>Режим трекинга Lite / OLED (FAST / SLOW)</div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                {profile.trackingSpeedMode === 'slow'
                  ? 'SLOW: локальный трек пишется раз в 5с, а на сервер уходит пакетом с хвостом трека раз в 15с (3м на месте)'
                  : 'FAST (по умолчанию): плавный локальный трек (1–2с), отправка друзьям пакетом каждые 5с'}
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <button
                className={`btn btn-sm ${profile.trackingSpeedMode === 'fast' ? 'btn-primary' : 'btn-ghost'}`}
                onClick={() =>
                  onUpdateProfile({ trackingSpeedMode: 'fast', batteryMode: 'accurate' })
                }
              >
                ⚡ FAST (5 сек)
              </button>
              <button
                className={`btn btn-sm ${profile.trackingSpeedMode === 'slow' ? 'btn-primary' : 'btn-ghost'}`}
                style={
                  profile.trackingSpeedMode === 'slow'
                    ? { background: '#16a34a', borderColor: '#22c55e', color: '#fff' }
                    : undefined
                }
                onClick={() =>
                  onUpdateProfile({ trackingSpeedMode: 'slow', batteryMode: 'eco' })
                }
              >
                🔋 SLOW (15 сек)
              </button>
            </div>
          </div>

          <div className="toggle-row">
            <div>
              <div style={{ fontWeight: 700, fontSize: 14 }}>Эко-батарея GPS (мороз)</div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                {profile.batteryMode === 'eco'
                  ? 'Отправка раз в 4 сек — экономит заряд на холоде'
                  : 'Точный режим 1 Гц — мгновенное обновление на карте'}
              </div>
            </div>
            <button
              className={`switch ${profile.batteryMode === 'eco' ? 'on' : ''}`}
              onClick={() =>
                onUpdateProfile({
                  batteryMode: profile.batteryMode === 'eco' ? 'accurate' : 'eco'
                })
              }
              aria-label="Эко-батарея"
            />
          </div>

          <div className="toggle-row">
            <div>
              <div style={{ fontWeight: 700, fontSize: 14, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Moon size={15} color="var(--purple)" /> Тихие часы после {profile.quietStartHour}:00
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                Автопауза передачи GPS вечером (приватность после катания)
              </div>
            </div>
            <button
              className={`switch ${profile.quietHoursEnabled ? 'on' : ''}`}
              onClick={() => onUpdateProfile({ quietHoursEnabled: !profile.quietHoursEnabled })}
              aria-label="Тихие часы"
            />
          </div>

          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 10, lineHeight: 1.45 }}>
            <b>iPhone PWA:</b> Wake Lock{' '}
            {wakeLockSupported
              ? wakeLockActive
                ? 'активен (экран не уснёт)'
                : 'готов'
              : 'поддерживается на iOS 18.4+'}
            .
          </div>
        </div>

        {/* Resorts & Offline Map Cache */}
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="card-title-row" style={{ marginBottom: 0 }}>
            <h2 className="card-title">
              <Mountain size={18} color="var(--accent)" /> Курорты и офлайн-кэш
            </h2>
            <span className="tabular" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              <b>{pisteCount}</b> трасс · <b>{liftCount}</b> канаток
            </span>
          </div>

          <div className="chip-row">
            {RESORT_PRESETS.map((r) => (
              <button key={r.id} className="chip" onClick={() => onSelectResort(r)}>
                🏔 {r.name}
              </button>
            ))}
          </div>

          <button className="btn btn-ghost btn-full" onClick={onPrecacheOffline}>
            <CloudDownload size={18} color="var(--accent)" />
            {offlineCacheProgress
              ? `Кэширование: ${offlineCacheProgress.done}/${offlineCacheProgress.total} тайлов…`
              : 'Сохранить карту курорта офлайн (на Wi-Fi)'}
          </button>
        </div>

        {/* App Version & Force Cache Refresh Card */}
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="card-title-row" style={{ marginBottom: 0 }}>
            <h2 className="card-title">
              <Info size={18} color="var(--accent)" /> Версия приложения
            </h2>
            <span
              className="chip tabular"
              style={{
                background: 'rgba(56,189,248,0.16)',
                borderColor: 'rgba(56,189,248,0.45)',
                color: 'var(--accent)'
              }}
            >
              v{APP_VERSION}
            </span>
          </div>

          <div className="tabular" style={{ fontSize: 12.5, color: 'var(--text-muted)', lineHeight: 1.5 }}>
            <div>
              Сборка на устройстве: <b style={{ color: 'var(--text)' }}>Ski Friend v{APP_VERSION}</b> ({APP_BUILD_LABEL})
            </div>
            <div>
              Версия на сервере:{' '}
              <b style={{ color: serverVersion === APP_VERSION ? '#4ade80' : 'var(--amber)' }}>
                {serverVersion ? `v${serverVersion}` : 'проверка…'}
              </b>
              {serverVersion && serverVersion !== APP_VERSION ? ' — доступно обновление!' : serverVersion ? ' (актуальная)' : ''}
            </div>
          </div>

          <button
            className="btn btn-ghost btn-full"
            onClick={handleForceAppUpdate}
            disabled={updatingApp}
          >
            <RefreshCw size={16} className={updatingApp ? 'spin' : ''} />
            {updatingApp ? 'Обновляю приложение…' : 'Проверить и обновить версию'}
          </button>
        </div>
      </div>
    </div>
  );
};
