import React, { useMemo } from 'react';
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  Download,
  Gauge,
  Map as MapIcon,
  Mountain,
  Play,
  Route,
  Trash2
} from 'lucide-react';
import {
  buildGpxXml,
  difficultyColor,
  formatDistanceRu,
  formatDurationRu
} from '../engine/geo';
import type { SkiSession } from '../types';

interface TracksViewProps {
  currentSession: SkiSession | null;
  savedSessions: SkiSession[];
  viewingSessionId: string | null;
  isRecording: boolean;
  onStartRecording: () => void;
  onSelectSessionToMap: (session: SkiSession) => void;
  onDeleteSession: (id: string) => void;
}

const ElevationSpeedChart: React.FC<{ session: SkiSession }> = ({ session }) => {
  const chartData = useMemo(() => {
    const pts = session.points;
    if (pts.length < 3) return null;

    const step = Math.max(1, Math.floor(pts.length / 90));
    const sampled = pts.filter((_, idx) => idx % step === 0 || idx === pts.length - 1);

    const alts = sampled.map((p) => p.altitude).filter((a): a is number => a !== null);
    const minAlt = alts.length ? Math.min(...alts) : 960;
    const maxAlt = alts.length ? Math.max(...alts) : 2200;
    const altSpan = Math.max(40, maxAlt - minAlt);
    const maxSpd = Math.max(30, ...sampled.map((p) => p.speedKmh));

    const W = 340;
    const H = 132;
    const padX = 6;
    const padY = 12;

    const altPts = sampled.map((p, i) => {
      const x = padX + (i / Math.max(1, sampled.length - 1)) * (W - padX * 2);
      const a = p.altitude ?? minAlt;
      const y = H - padY - ((a - minAlt) / altSpan) * (H - padY * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });

    const spdPts = sampled.map((p, i) => {
      const x = padX + (i / Math.max(1, sampled.length - 1)) * (W - padX * 2);
      const y = H - padY - (p.speedKmh / maxSpd) * (H - padY * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });

    const areaPath = `M ${padX},${H - padY} L ${altPts.join(' L ')} L ${W - padX},${H - padY} Z`;

    return {
      W,
      H,
      minAlt: Math.round(minAlt),
      maxAlt: Math.round(maxAlt),
      maxSpd: Math.round(maxSpd),
      altLine: altPts.join(' '),
      areaPath,
      spdLine: spdPts.join(' ')
    };
  }, [session]);

  if (!chartData) {
    return (
      <div style={{ fontSize: 13, color: 'var(--text-muted)', padding: '8px 0' }}>
        График высоты и скорости появится после начала записи движения по склону.
      </div>
    );
  }

  return (
    <div>
      <svg
        viewBox={`0 0 ${chartData.W} ${chartData.H}`}
        preserveAspectRatio="none"
        style={{ width: '100%', height: 140, display: 'block' }}
      >
        <defs>
          <linearGradient id="altGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.38" />
            <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        <path d={chartData.areaPath} fill="url(#altGrad)" />
        <polyline
          points={chartData.altLine}
          fill="none"
          stroke="#38bdf8"
          strokeWidth="2.4"
          strokeLinejoin="round"
        />
        <polyline
          points={chartData.spdLine}
          fill="none"
          stroke="#ff5a1f"
          strokeWidth="2.2"
          strokeDasharray="4 3"
          strokeLinejoin="round"
        />
      </svg>
      <div
        className="tabular"
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          fontSize: 11,
          color: 'var(--text-muted)',
          marginTop: 4
        }}
      >
        <span style={{ color: '#38bdf8', fontWeight: 700 }}>
          ▬ Высота: {chartData.minAlt}–{chartData.maxAlt} м
        </span>
        <span style={{ color: '#ff5a1f', fontWeight: 700 }}>
          ┄ Пик скорости: {chartData.maxSpd} км/ч
        </span>
      </div>
    </div>
  );
};

export const TracksView: React.FC<TracksViewProps> = ({
  currentSession,
  savedSessions,
  viewingSessionId,
  isRecording,
  onStartRecording,
  onSelectSessionToMap,
  onDeleteSession
}) => {
  const activeSession = useMemo(() => {
    if (viewingSessionId) {
      if (currentSession?.id === viewingSessionId) return currentSession;
      const found = savedSessions.find((s) => s.id === viewingSessionId);
      if (found) return found;
    }
    return currentSession || savedSessions[0] || null;
  }, [currentSession, savedSessions, viewingSessionId]);

  const handleExportGpx = (session: SkiSession) => {
    const xml = buildGpxXml(session);
    const blob = new Blob([xml], { type: 'application/gpx+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ski-friend-${session.dateIso}-${session.id.slice(-4)}.gpx`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  return (
    <div className="panel-stage">
      <div className="panel-inner">
        <div className="panel-header">
          <div>
            <h1 className="panel-title">Треки и спуски</h1>
            <p className="panel-sub">Реальные GPS-заезды, скорость, перепад высот и экспорт GPX</p>
          </div>
          {activeSession && activeSession.points.length > 1 && (
            <button className="btn btn-ghost btn-sm" onClick={() => handleExportGpx(activeSession)}>
              <Download size={15} /> GPX
            </button>
          )}
        </div>

        {!activeSession ? (
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ fontSize: 16, fontWeight: 800 }}>Пока нет записанных треков</div>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)', lineHeight: 1.5 }}>
              Нажми «Начать запись трека» перед выходом на склон — приложение запишет точный GPS-трек с фильтром Калмана, раскрасит его по скорости, автоматически отделит спуски от подъёмников и определит названия пройденных трасс.
            </p>
            {!isRecording && (
              <button className="btn btn-primary btn-full" onClick={onStartRecording}>
                <Play size={18} fill="currentColor" /> Начать запись трека
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="card-title-row" style={{ marginBottom: 0 }}>
                <div>
                  <div style={{ fontSize: 17, fontWeight: 800 }}>{activeSession.resortName}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    {activeSession.dateIso} · {activeSession.points.length} точек GPS
                  </div>
                </div>
                <button
                  className="btn btn-primary btn-sm"
                  onClick={() => onSelectSessionToMap(activeSession)}
                >
                  <MapIcon size={15} /> На карте
                </button>
              </div>

              <div className="stats-grid-4 tabular">
                <div className="stat-tile">
                  <div className="stat-tile-val" style={{ color: 'var(--orange)' }}>
                    {activeSession.maxSpeedKmh.toFixed(1)}
                    <span style={{ fontSize: 13, fontWeight: 700, marginLeft: 4 }}>км/ч</span>
                  </div>
                  <div className="stat-tile-lbl">
                    <Gauge size={12} style={{ verticalAlign: '-2px' }} /> Макс. скорость
                  </div>
                </div>
                <div className="stat-tile">
                  <div className="stat-tile-val" style={{ color: 'var(--accent)' }}>
                    {Math.round(activeSession.totalVerticalDropM)}
                    <span style={{ fontSize: 13, fontWeight: 700, marginLeft: 4 }}>м</span>
                  </div>
                  <div className="stat-tile-lbl">
                    <Mountain size={12} style={{ verticalAlign: '-2px' }} /> Сброс высоты
                  </div>
                </div>
                <div className="stat-tile">
                  <div className="stat-tile-val">
                    {formatDistanceRu(activeSession.totalDistanceM)}
                  </div>
                  <div className="stat-tile-lbl">
                    <Route size={12} style={{ verticalAlign: '-2px' }} /> Дистанция
                  </div>
                </div>
                <div className="stat-tile">
                  <div className="stat-tile-val">
                    {activeSession.downhillCount}
                    <span style={{ fontSize: 14, color: 'var(--text-muted)', fontWeight: 700 }}>
                      {' '}
                      / {activeSession.liftCount} 🚡
                    </span>
                  </div>
                  <div className="stat-tile-lbl">
                    <Activity size={12} style={{ verticalAlign: '-2px' }} /> Спуски / Подъёмы
                  </div>
                </div>
              </div>
            </div>

            <div className="card">
              <div className="card-title-row">
                <h2 className="card-title">Профиль высоты и скорости</h2>
              </div>
              <ElevationSpeedChart session={activeSession} />
            </div>

            <div className="card">
              <div className="card-title-row">
                <h2 className="card-title">Спуски и подъёмники ({activeSession.runs.length})</h2>
              </div>
              {activeSession.runs.length === 0 ? (
                <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                  Первый сегмент спуска или подъёмника появится после начала движения по склону (от 45 м).
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {[...activeSession.runs].reverse().map((run) => (
                    <div key={run.id} className="run-row">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                        <div
                          style={{
                            width: 36,
                            height: 36,
                            borderRadius: 12,
                            background:
                              run.kind === 'downhill'
                                ? 'rgba(56,189,248,0.16)'
                                : 'rgba(168,85,247,0.18)',
                            color: run.kind === 'downhill' ? 'var(--accent)' : 'var(--purple)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0
                          }}
                        >
                          {run.kind === 'downhill' ? (
                            <ArrowDownRight size={19} />
                          ) : (
                            <ArrowUpRight size={19} />
                          )}
                        </div>
                        <div style={{ minWidth: 0 }}>
                          <div
                            style={{
                              fontWeight: 800,
                              fontSize: 14,
                              display: 'flex',
                              alignItems: 'center',
                              gap: 6
                            }}
                          >
                            <span
                              className="diff-dot"
                              style={{ background: difficultyColor(run.pisteDifficulty) }}
                            />
                            <span
                              style={{
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis'
                              }}
                            >
                              {run.kind === 'downhill' ? `Спуск #${run.number}` : `Подъём #${run.number}`} ·{' '}
                              {run.pisteName}
                            </span>
                          </div>
                          <div
                            className="tabular"
                            style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}
                          >
                            {formatDistanceRu(run.distanceM)} ·{' '}
                            {run.kind === 'downhill'
                              ? `▼ ${run.verticalDropM} м`
                              : `▲ +${run.verticalGainM} м`}{' '}
                            · {formatDurationRu(run.endTime - run.startTime)}
                          </div>
                        </div>
                      </div>
                      <div className="tabular" style={{ textAlign: 'right', flexShrink: 0 }}>
                        <div style={{ fontWeight: 900, fontSize: 16 }}>
                          {Math.round(run.maxSpeedKmh)} <span style={{ fontSize: 11 }}>км/ч</span>
                        </div>
                        <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                          ср. {Math.round(run.avgSpeedKmh)}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}

        {savedSessions.length > 0 && (
          <div className="card">
            <div className="card-title-row">
              <h2 className="card-title">История дней ({savedSessions.length})</h2>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {savedSessions.map((s) => (
                <div
                  key={s.id}
                  className="run-row"
                  style={{ borderColor: activeSession?.id === s.id ? 'var(--accent)' : undefined }}
                >
                  <div
                    style={{ flex: 1, minWidth: 0, cursor: 'pointer' }}
                    onClick={() => onSelectSessionToMap(s)}
                  >
                    <div style={{ fontWeight: 800, fontSize: 14 }}>{s.resortName}</div>
                    <div
                      className="tabular"
                      style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}
                    >
                      {s.dateIso} · {formatDistanceRu(s.totalDistanceM)} · макс{' '}
                      {Math.round(s.maxSpeedKmh)} км/ч · ▼ {Math.round(s.totalVerticalDropM)} м
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button className="btn btn-ghost btn-sm" onClick={() => handleExportGpx(s)}>
                      <Download size={14} />
                    </button>
                    <button
                      className="btn btn-ghost btn-sm"
                      onClick={() => onDeleteSession(s.id)}
                      title="Удалить"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
