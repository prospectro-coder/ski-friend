import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  Battery,
  BellRing,
  CheckCircle2,
  Compass,
  Copy,
  Flag,
  LocateFixed,
  LogOut,
  MapPin,
  Maximize2,
  Navigation,
  PhoneCall,
  QrCode,
  Radio,
  Share2,
  ShieldAlert,
  Trash2,
  UserMinus,
  UserPlus,
  Users
} from 'lucide-react';
import { publicShareUrl } from '../engine/apiOrigin';
import {
  bearingDegrees,
  compassDirectionRu,
  difficultyColor,
  formatDistanceRu,
  formatRelativeTimeRu,
  haversineMeters
} from '../engine/geo';
import type { SyncStatus } from '../engine/syncClient';
import type { RallyPoint, RiderTelemetry, UserProfile } from '../types';

interface FriendsViewProps {
  profile: UserProfile;
  roomCode: string;
  syncStatus: SyncStatus;
  gpsActive: boolean;
  gpsError: string;
  lastServerAckAt: number | null;
  myPosition: {
    lat: number;
    lng: number;
    altitude: number | null;
    speedKmh: number;
    accuracy: number | null;
    pisteName: string;
  } | null;
  friends: RiderTelemetry[];
  rallyPoints: RallyPoint[];
  isAdminStealth?: boolean;
  mySosActive?: boolean;
  onCancelMySos?: () => void;
  onEnableGps: () => void;
  onToggleShareGps: () => void;
  onCreateRoom: () => Promise<void>;
  onJoinRoom: (code: string) => void;
  onLeaveRoom: () => void;
  onKickFriend: (friend: RiderTelemetry) => void;
  onLocateFriend: (friend: RiderTelemetry) => void;
  onFitAllFriends: () => void;
  onSendPing: (text: string, sos?: boolean, loud?: boolean) => void;
  onStartDropRally: () => void;
  onLocateRally: (rally: RallyPoint) => void;
  onDeleteRally: (id: string) => void;
}

const QUICK_PINGS = [
  { label: '🏂 Еду вниз', text: 'Еду вниз по трассе 🏂', sos: false },
  { label: '🚡 На подъёмнике', text: 'Поднимаюсь на канатке 🚡', sos: false },
  { label: '⏱ Жду внизу', text: 'Жду вас у нижней станции ⏱', sos: false },
  { label: '☕ Пью чай', text: 'Зашёл погреться, пью чай ☕', sos: false }
];

export const FriendsView: React.FC<FriendsViewProps> = ({
  profile,
  roomCode,
  syncStatus,
  gpsActive,
  gpsError,
  lastServerAckAt,
  myPosition,
  friends,
  rallyPoints,
  isAdminStealth = false,
  mySosActive = false,
  onCancelMySos,
  onEnableGps,
  onToggleShareGps,
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
  onKickFriend,
  onLocateFriend,
  onFitAllFriends,
  onSendPing,
  onStartDropRally,
  onLocateRally,
  onDeleteRally
}) => {
  const [joinInput, setJoinInput] = useState('');
  const [showQr, setShowQr] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [copied, setCopied] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [confirmKickId, setConfirmKickId] = useState<string | null>(null);
  const [alertText, setAlertText] = useState('');
  const [nowTick, setNowTick] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 4000);
    return () => clearInterval(id);
  }, []);

  const shareUrl = useMemo(() => {
    if (!roomCode) return '';
    return publicShareUrl(roomCode);
  }, [roomCode]);

  useEffect(() => {
    if (!showQr || !shareUrl) return;
    QRCode.toDataURL(shareUrl, {
      width: 240,
      margin: 2,
      color: { dark: '#071321', light: '#ffffff' }
    })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(''));
  }, [showQr, shareUrl]);

  const sortedFriends = useMemo(() => {
    return [...friends].sort((a, b) => {
      if (a.sos !== b.sos) return a.sos ? -1 : 1;
      if (myPosition && a.lat !== null && a.lng !== null && b.lat !== null && b.lng !== null) {
        const da = haversineMeters(myPosition.lat, myPosition.lng, a.lat, a.lng);
        const db = haversineMeters(myPosition.lat, myPosition.lng, b.lat, b.lng);
        return da - db;
      }
      return b.updatedAt - a.updatedAt;
    });
  }, [friends, myPosition]);

  const handleShare = async () => {
    if (!shareUrl) return;
    const text = `Заходи в мою группу Ski Friend, чтобы видеть друг друга на склоне! Код: ${roomCode}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Ski Friend — Друзья на склоне', text, url: shareUrl });
        return;
      } catch {
        // cancelled
      }
    }
    try {
      await navigator.clipboard.writeText(`${text}\n${shareUrl}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      // ignore
    }
  };

  const handleCopyCode = async () => {
    if (!roomCode) return;
    try {
      await navigator.clipboard.writeText(shareUrl || roomCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      // ignore
    }
  };

  const isVisibleToFriends =
    Boolean(roomCode) && syncStatus === 'connected' && gpsActive && Boolean(myPosition) && profile.shareGpsWithFriends;

  return (
    <div className="panel-stage">
      <div className="panel-inner">
        <div className="panel-header">
          <div>
            <h1 className="panel-title">Друзья и GPS-радар</h1>
            <p className="panel-sub">Живая геопозиция в обе стороны — видишь друзей, и они видят тебя</p>
          </div>
          {roomCode && (
            <button className="btn btn-ghost btn-sm" onClick={onLeaveRoom} title="Выйти из группы">
              <LogOut size={16} />
            </button>
          )}
        </div>

        {/* Own Live GPS Visibility Card */}
        {isAdminStealth && (
          <div
            className="card"
            style={{
              background: 'linear-gradient(135deg, rgba(168,85,247,0.18), rgba(15,23,42,0.85))',
              borderColor: 'rgba(168,85,247,0.45)',
              display: 'flex',
              flexDirection: 'column',
              gap: 4
            }}
          >
            <div style={{ fontWeight: 900, fontSize: 14, color: '#d8b4fe' }}>
              👁 Админ-режим (невидимка с компьютера)
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.4 }}>
              Ты видишь всех пользователей в общей группе <b>{roomCode || 'SKI-ALL'}</b>, но тебя никто не видит и ты не добавляешься в список участников.
            </div>
          </div>
        )}

        {mySosActive && onCancelMySos && (
          <div
            className="card"
            style={{
              background: 'rgba(220,38,38,0.18)',
              borderColor: 'rgba(239,68,68,0.6)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10
            }}
          >
            <div style={{ fontWeight: 900, fontSize: 15, color: '#fca5a5' }}>
              🆘 Твой SOS-сигнал сейчас активен
            </div>
            <button
              className="btn btn-full"
              style={{ background: '#22c55e', color: '#052e16', fontWeight: 900, minHeight: 48 }}
              onClick={onCancelMySos}
            >
              <CheckCircle2 size={18} /> Выключить мой SOS-сигнал
            </button>
          </div>
        )}
        <div
          className="card"
          style={{
            borderColor: isVisibleToFriends
              ? 'rgba(34,197,94,0.45)'
              : gpsActive
                ? 'rgba(56,189,248,0.4)'
                : 'rgba(245,158,11,0.45)',
            display: 'flex',
            flexDirection: 'column',
            gap: 10
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
              <div className="friend-avatar" style={{ background: profile.color }}>
                {profile.gear === 'ski' ? '🎿' : '🏂'}
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 800, fontSize: 15, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span>Ты ({profile.name})</span>
                  {isVisibleToFriends && <CheckCircle2 size={15} color="var(--green)" />}
                </div>
                <div className="tabular" style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                  {myPosition ? (
                    <>
                      GPS ±{Math.round(myPosition.accuracy || 10)} м
                      {myPosition.altitude !== null ? ` · ${Math.round(myPosition.altitude)} м` : ''}
                      {myPosition.pisteName ? ` · ${myPosition.pisteName}` : ''}
                    </>
                  ) : gpsActive ? (
                    'Определяю спутники GPS…'
                  ) : (
                    'GPS ещё не включён'
                  )}
                </div>
              </div>
            </div>

            {!gpsActive ? (
              <button className="btn btn-primary btn-sm" onClick={onEnableGps}>
                <LocateFixed size={15} /> Включить GPS
              </button>
            ) : (
              <button
                className={`switch ${profile.shareGpsWithFriends ? 'on' : ''}`}
                onClick={onToggleShareGps}
                title="Передавать мою позицию друзьям"
                aria-label="Передавать мою позицию друзьям"
              />
            )}
          </div>

          <div
            className="tabular"
            style={{
              fontSize: 12,
              padding: '8px 11px',
              borderRadius: 12,
              background: isVisibleToFriends
                ? 'rgba(34,197,94,0.14)'
                : 'rgba(148,163,184,0.12)',
              color: isVisibleToFriends ? '#4ade80' : 'var(--text-muted)',
              fontWeight: 700
            }}
          >
            {isVisibleToFriends
              ? `✅ Друзья в группе ${roomCode} видят тебя на карте${
                  lastServerAckAt ? ` (сигнал: ${formatRelativeTimeRu(lastServerAckAt, nowTick)})` : ''
                }`
              : !gpsActive
                ? 'Нажми «Включить GPS», чтобы твоя точка появилась на карте у друзей'
                : !roomCode
                  ? 'GPS работает. Создай группу дня ниже или введи код друга — и вы сразу увидите друг друга.'
                  : !profile.shareGpsWithFriends
                    ? 'Передача твоей геопозиции на паузе (переключатель справа)'
                    : 'Подключение к серверу группы…'}
          </div>

          {gpsError && (
            <div style={{ fontSize: 12, color: 'var(--amber)', fontWeight: 600 }}>⚠️ {gpsError}</div>
          )}
        </div>

        {/* Zero-Config Day Group Card */}
        {!roomCode ? (
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="card-title-row" style={{ marginBottom: 0 }}>
              <h2 className="card-title">
                <Users size={18} color="var(--accent)" /> Группа дня (без регистрации)
              </h2>
            </div>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)', lineHeight: 1.45 }}>
              Создай группу в 1 тап и отправь ссылку друзьям в Telegram или WhatsApp. Как только друг откроет ссылку и нажмёт «Включить GPS», вы мгновенно увидите друг друга на карте трасс.
            </p>
            <button className="btn btn-primary btn-full" onClick={onCreateRoom}>
              <UserPlus size={19} /> Создать группу и включить GPS
            </button>

            <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
              <input
                className="field-input"
                placeholder="Код группы друга (напр. KP-482)"
                value={joinInput}
                onChange={(e) => setJoinInput(e.target.value.toUpperCase())}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && joinInput.trim()) {
                    onJoinRoom(joinInput.trim());
                    setJoinInput('');
                  }
                }}
              />
              <button
                className="btn btn-ghost"
                disabled={!joinInput.trim()}
                onClick={() => {
                  if (joinInput.trim()) {
                    onJoinRoom(joinInput.trim());
                    setJoinInput('');
                  }
                }}
              >
                Войти
              </button>
            </div>
          </div>
        ) : (
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="card-title-row" style={{ marginBottom: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Radio
                  size={18}
                  color={syncStatus === 'connected' ? 'var(--green)' : 'var(--amber)'}
                />
                <div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 700 }}>
                    КОД ГРУППЫ ДНЯ
                  </div>
                  <div className="tabular" style={{ fontSize: 24, fontWeight: 900, letterSpacing: '0.06em' }}>
                    {roomCode}
                  </div>
                </div>
              </div>
              <span
                className="chip"
                style={{
                  background:
                    syncStatus === 'connected'
                      ? 'rgba(34,197,94,0.16)'
                      : 'rgba(245,158,11,0.18)',
                  borderColor:
                    syncStatus === 'connected' ? 'rgba(34,197,94,0.45)' : 'rgba(245,158,11,0.45)'
                }}
              >
                <span className={`status-dot ${syncStatus === 'connected' ? 'live' : 'warn'}`} />
                {syncStatus === 'connected'
                  ? 'Онлайн'
                  : syncStatus === 'reconnecting'
                    ? 'Переподкл…'
                    : 'Связь…'}
              </span>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr auto auto', gap: 8 }}>
              <button className="btn btn-primary" onClick={handleShare}>
                <Share2 size={17} /> Позвать друзей
              </button>
              <button className="btn btn-ghost" onClick={handleCopyCode} title="Скопировать ссылку">
                <Copy size={17} /> {copied ? 'OK!' : ''}
              </button>
              <button
                className="btn btn-ghost"
                onClick={() => setShowQr((v) => !v)}
                title="QR-код для подъёмника"
              >
                <QrCode size={18} />
              </button>
            </div>

            {!confirmLeave ? (
              <button
                className="btn btn-ghost btn-full"
                style={{
                  color: '#f87171',
                  borderColor: 'rgba(248,113,113,0.32)',
                  background: 'rgba(239,68,68,0.08)'
                }}
                onClick={() => setConfirmLeave(true)}
              >
                <LogOut size={16} /> Выйти из группы
              </button>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <button
                  className="btn"
                  style={{ background: '#dc2626', color: '#fff', fontWeight: 800 }}
                  onClick={() => {
                    setConfirmLeave(false);
                    onLeaveRoom();
                  }}
                >
                  <LogOut size={15} /> Да, выйти
                </button>
                <button className="btn btn-ghost" onClick={() => setConfirmLeave(false)}>
                  Отмена
                </button>
              </div>
            )}

            {showQr && qrDataUrl && (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 8,
                  padding: 14,
                  borderRadius: 16,
                  background: '#ffffff',
                  color: '#071321'
                }}
              >
                <img src={qrDataUrl} alt="QR-код группы" style={{ width: 200, height: 200 }} />
                <div style={{ fontSize: 12, fontWeight: 700, textAlign: 'center' }}>
                  Друг наводит камеру iPhone → открывает Safari → вы сразу на одной карте
                </div>
              </div>
            )}
          </div>
        )}

        {/* Live Friends Roster */}
        {roomCode && (
          <div className="card">
            <div className="card-title-row">
              <h2 className="card-title">
                <Compass size={18} color="var(--accent)" /> Друзья в группе ({sortedFriends.length})
              </h2>
              {sortedFriends.length > 0 && (
                <button className="btn btn-ghost btn-sm" onClick={onFitAllFriends}>
                  <Maximize2 size={14} /> Все на карте
                </button>
              )}
            </div>

            {sortedFriends.length === 0 ? (
              <div style={{ fontSize: 13, color: 'var(--text-muted)', lineHeight: 1.5 }}>
                Ждём подключения друзей по коду <b>{roomCode}</b>. Нажми «Позвать друзей» выше и отправь ссылку — как только друг зайдёт, его живая геопозиция, высота, скорость и трасса сразу появятся здесь и на карте.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {sortedFriends.map((f) => {
                  const dist =
                    myPosition && f.lat !== null && f.lng !== null
                      ? haversineMeters(myPosition.lat, myPosition.lng, f.lat, f.lng)
                      : null;
                  const bearing =
                    myPosition && f.lat !== null && f.lng !== null
                      ? bearingDegrees(myPosition.lat, myPosition.lng, f.lat, f.lng)
                      : null;
                  const altDiff =
                    myPosition && myPosition.altitude !== null && f.altitude !== null
                      ? Math.round(f.altitude - myPosition.altitude)
                      : null;
                  const stale = !f.online || nowTick - f.updatedAt > 90000;

                  return (
                    <div key={f.id} className={`friend-card ${f.sos ? 'sos' : ''}`}>
                      <div className="friend-head">
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                          <div className="friend-avatar" style={{ background: f.color }}>
                            {f.gear === 'ski' ? '🎿' : '🏂'}
                          </div>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              <span style={{ fontWeight: 800, fontSize: 16 }}>{f.name}</span>
                              {f.sos && (
                                <span
                                  style={{
                                    fontSize: 11,
                                    fontWeight: 900,
                                    padding: '2px 7px',
                                    borderRadius: 6,
                                    background: '#e11d48',
                                    color: '#fff'
                                  }}
                                >
                                  SOS
                                </span>
                              )}
                            </div>
                            <div
                              style={{
                                fontSize: 12,
                                color: stale ? 'var(--amber)' : 'var(--text-muted)',
                                display: 'flex',
                                alignItems: 'center',
                                gap: 6,
                                marginTop: 2
                              }}
                            >
                              <span>
                                {f.lat === null
                                  ? 'GPS ещё не включён'
                                  : stale
                                    ? `Последний сигнал: ${formatRelativeTimeRu(f.updatedAt, nowTick)}`
                                    : formatRelativeTimeRu(f.updatedAt, nowTick)}
                              </span>
                              {f.battery !== null && (
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                                  <Battery size={12} /> {f.battery}%
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                          {f.phone && f.phone.replace(/[^\d+]/g, '') && (
                            <a
                              href={`tel:${f.phone.replace(/[^\d+]/g, '')}`}
                              className="btn btn-sm"
                              style={{
                                background: 'rgba(34,197,94,0.18)',
                                border: '1px solid rgba(34,197,94,0.45)',
                                color: '#4ade80',
                                textDecoration: 'none'
                              }}
                              title={`Позвонить ${f.name}`}
                            >
                              <PhoneCall size={14} />
                            </a>
                          )}
                          <button
                            className="btn btn-primary btn-sm"
                            onClick={() => onLocateFriend(f)}
                            disabled={f.lat === null}
                          >
                            <Navigation size={14} /> Найти
                          </button>
                          {confirmKickId === f.id ? (
                            <div style={{ display: 'flex', gap: 4 }}>
                              <button
                                className="btn btn-sm"
                                style={{ background: '#dc2626', color: '#fff', fontWeight: 800 }}
                                onClick={() => {
                                  setConfirmKickId(null);
                                  onKickFriend(f);
                                }}
                              >
                                Да
                              </button>
                              <button
                                className="btn btn-ghost btn-sm"
                                onClick={() => setConfirmKickId(null)}
                              >
                                Нет
                              </button>
                            </div>
                          ) : (
                            <button
                              className="btn btn-ghost btn-sm"
                              style={{ color: '#f87171', borderColor: 'rgba(248,113,113,0.3)' }}
                              onClick={() => setConfirmKickId(f.id)}
                              title={`Выгнать ${f.name} из группы`}
                            >
                              <UserMinus size={14} />
                            </button>
                          )}
                        </div>
                      </div>

                      {(f.currentPiste || f.statusNote) && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                          {f.currentPiste && (
                            <div
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 6,
                                fontSize: 13,
                                fontWeight: 700
                              }}
                            >
                              <span
                                className="diff-dot"
                                style={{ background: difficultyColor(f.currentDifficulty) }}
                              />
                              <span>
                                {f.state === 'lift' ? 'Подъёмник: ' : 'Трасса: '}
                                {f.currentPiste}
                              </span>
                            </div>
                          )}
                          {f.statusNote && (
                            <div style={{ fontSize: 13, color: 'var(--accent)' }}>«{f.statusNote}»</div>
                          )}
                        </div>
                      )}

                      <div className="friend-stats-grid tabular">
                        <div className="mini-stat">
                          <span className="mini-stat-val">
                            {dist !== null ? formatDistanceRu(dist) : '—'}
                          </span>
                          <span className="mini-stat-lbl">
                            {bearing !== null ? `Курс ${compassDirectionRu(bearing)}` : 'Дистанция'}
                          </span>
                        </div>
                        <div className="mini-stat">
                          <span
                            className="mini-stat-val"
                            style={{
                              color:
                                altDiff === null
                                  ? 'inherit'
                                  : altDiff > 20
                                    ? 'var(--amber)'
                                    : altDiff < -20
                                      ? 'var(--green)'
                                      : 'inherit'
                            }}
                          >
                            {altDiff !== null
                              ? `${altDiff > 0 ? '▲ +' : altDiff < 0 ? '▼ ' : ''}${altDiff} м`
                              : f.altitude !== null
                                ? `${Math.round(f.altitude)} м`
                                : '—'}
                          </span>
                          <span className="mini-stat-lbl">
                            {altDiff !== null
                              ? altDiff > 25
                                ? 'Выше тебя'
                                : altDiff < -25
                                  ? 'Ниже (съезд)'
                                  : 'На уровне'
                              : 'Высота'}
                          </span>
                        </div>
                        <div className="mini-stat">
                          <span className="mini-stat-val">{Math.round(f.speedKmh)} км/ч</span>
                          <span className="mini-stat-lbl">
                            {f.state === 'lift'
                              ? 'Подъёмник'
                              : f.state === 'downhill'
                                ? 'Спуск'
                                : 'Стоит'}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Loud Group Alert (Sound + Vibration + Call button for everyone in room) */}
        {roomCode && (
          <div
            className="card"
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
              borderColor: 'rgba(249,115,22,0.45)',
              background: 'linear-gradient(180deg, rgba(249,115,22,0.12), rgba(15,23,42,0.75))'
            }}
          >
            <div className="card-title-row" style={{ marginBottom: 0 }}>
              <h2 className="card-title" style={{ color: '#fb923c' }}>
                <BellRing size={18} /> Громкое оповещение группе
              </h2>
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.4 }}>
              У всех друзей с открытым приложением сразу зазвучит резкая сирена, сработает вибрация и появится кнопка «Позвонить».
            </div>
            <input
              className="field-input"
              placeholder="Сообщение (напр. Жду у гондолы, перезвони!)"
              maxLength={100}
              value={alertText}
              onChange={(e) => setAlertText(e.target.value)}
            />
            <button
              className="btn btn-orange btn-full"
              style={{ minHeight: 50, fontSize: 15, fontWeight: 900 }}
              onClick={() => {
                const msg = alertText.trim() || 'Срочно выходите на связь! 🔔';
                onSendPing(msg, false, true);
                setAlertText('');
              }}
            >
              <BellRing size={18} /> Запустить оповещение всем (звук + вибро)
            </button>
          </div>
        )}

        {/* Quick Glove-Friendly Status Pings */}
        {roomCode && (
          <div className="card">
            <div className="card-title-row">
              <h2 className="card-title">Быстрый статус группе (под перчатку)</h2>
            </div>
            <div className="ping-grid">
              {QUICK_PINGS.map((p) => (
                <button
                  key={p.label}
                  className="ping-btn"
                  onClick={() => onSendPing(p.text, p.sos, false)}
                >
                  {p.label}
                </button>
              ))}
              {mySosActive && onCancelMySos ? (
                <button
                  className="ping-btn"
                  style={{
                    gridColumn: '1 / -1',
                    background: 'rgba(34,197,94,0.18)',
                    borderColor: 'rgba(34,197,94,0.5)',
                    color: '#4ade80',
                    fontWeight: 900
                  }}
                  onClick={onCancelMySos}
                >
                  <CheckCircle2 size={18} /> Выключить мой SOS-сигнал
                </button>
              ) : (
                <button
                  className="ping-btn sos-btn"
                  onClick={() => onSendPing('Нужна помощь! Мои координаты на карте 🆘', true, true)}
                >
                  <ShieldAlert size={18} /> Алерт / SOS — ультра-эко (15с / 5м)
                </button>
              )}
            </div>
          </div>
        )}

        {/* Rally Points */}
        <div className="card">
          <div className="card-title-row">
            <h2 className="card-title">
              <Flag size={18} color="var(--orange)" /> Точки сбора ({rallyPoints.length})
            </h2>
            <button className="btn btn-orange btn-sm" onClick={onStartDropRally}>
              <MapPin size={15} /> Поставить на карте
            </button>
          </div>
          {rallyPoints.length === 0 ? (
            <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
              Поставь общий пин на карте — например, «Обед на Поляне 1460 в 13:30», чтобы вся компания видела точку встречи.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {rallyPoints.map((rp) => {
                const dist = myPosition
                  ? haversineMeters(myPosition.lat, myPosition.lng, rp.lat, rp.lng)
                  : null;
                return (
                  <div key={rp.id} className="run-row">
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 800, fontSize: 14, color: 'var(--orange)' }}>
                        📍 {rp.title} {rp.etaText ? `· ${rp.etaText}` : ''}
                      </div>
                      {rp.note && (
                        <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                          {rp.note}
                        </div>
                      )}
                      <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
                        От {rp.authorName}
                        {dist !== null ? ` · ${formatDistanceRu(dist)} от тебя` : ''}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button className="btn btn-ghost btn-sm" onClick={() => onLocateRally(rp)}>
                        <Navigation size={15} />
                      </button>
                      <button
                        className="btn btn-ghost btn-sm"
                        onClick={() => onDeleteRally(rp.id)}
                        title="Убрать точку"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
