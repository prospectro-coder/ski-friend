import React, { useMemo, useState } from 'react';
import { CheckCircle2, Clock, MapPin, Mountain, RefreshCw, XCircle } from 'lucide-react';
import { difficultyColor, formatRelativeTimeRu } from '../engine/geo';
import type { KrasnayaPolyanaPayload, OfficialStatusItem, PisteFeature } from '../types';

interface SlopesViewProps {
  bundle: KrasnayaPolyanaPayload | null;
  pistes: PisteFeature[];
  lifts: PisteFeature[];
  loading: boolean;
  onRefresh: () => void;
  onShowResortOnMap: (resortId: string, center: [number, number], zoom: number) => void;
  onShowItemOnMap: (resortId: string, name: string, kind: 'piste' | 'lift') => void;
}

export const SlopesView: React.FC<SlopesViewProps> = ({
  bundle,
  loading,
  onRefresh,
  onShowResortOnMap,
  onShowItemOnMap
}) => {
  const [selectedResortId, setSelectedResortId] = useState<string>('krasnaya-polyana');
  const [statusFilter, setStatusFilter] = useState<'open' | 'all'>('open');
  const [kindTab, setKindTab] = useState<'piste' | 'lift'>('piste');

  const activeResort = useMemo(() => {
    if (!bundle?.resorts?.length) return null;
    return bundle.resorts.find((r) => r.id === selectedResortId) || bundle.resorts[0];
  }, [bundle, selectedResortId]);

  const displayedItems = useMemo<OfficialStatusItem[]>(() => {
    if (!activeResort) return [];
    const list = kindTab === 'piste' ? activeResort.trails : activeResort.lifts;
    const filtered =
      statusFilter === 'open'
        ? list.filter((x) => x.status === 'open' || x.status === 'planned')
        : list;
    const order = { open: 0, planned: 1, closed: 2, unknown: 3 };
    return [...filtered].sort((a, b) => (order[a.status] ?? 3) - (order[b.status] ?? 3));
  }, [activeResort, kindTab, statusFilter]);

  return (
    <div className="panel-stage">
      <div className="panel-inner">
        <div className="panel-header">
          <div>
            <h1 className="panel-title">Трассы Красной Поляны</h1>
            <p className="panel-sub">
              Эсто-Садок · актуальный статус из официальных источников
              {bundle?.updatedAt ? ` · ${formatRelativeTimeRu(bundle.updatedAt)}` : ''}
            </p>
          </div>
          <button
            className="btn btn-ghost btn-sm"
            onClick={onRefresh}
            disabled={loading}
            title="Обновить статус"
          >
            <RefreshCw size={16} className={loading ? 'spin' : ''} />
          </button>
        </div>

        {/* 4 Resort Summary Cards (Esto-Sadok / Krasnaya Polyana Cluster) */}
        {bundle?.resorts && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            {bundle.resorts.map((r) => {
              const selected = r.id === activeResort?.id;
              return (
                <button
                  key={r.id}
                  onClick={() => setSelectedResortId(r.id)}
                  style={{
                    textAlign: 'left',
                    padding: 13,
                    borderRadius: 18,
                    border: selected
                      ? '1.5px solid var(--accent)'
                      : '1px solid var(--border)',
                    background: selected
                      ? 'rgba(56, 189, 248, 0.14)'
                      : 'var(--bg-card)',
                    color: 'var(--text)',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6
                  }}
                >
                  <div style={{ fontWeight: 800, fontSize: 14, lineHeight: 1.2 }}>{r.name}</div>
                  <div className="tabular" style={{ display: 'flex', flexWrap: 'wrap', gap: 6, fontSize: 11, fontWeight: 700 }}>
                    {r.openTrails > 0 && (
                      <span style={{ color: 'var(--green)' }}>● {r.openTrails} откр.</span>
                    )}
                    {r.plannedTrails > 0 && (
                      <span style={{ color: 'var(--amber)' }}>● {r.plannedTrails} план.</span>
                    )}
                    {r.openTrails === 0 && r.plannedTrails === 0 && (
                      <span style={{ color: 'var(--text-muted)' }}>0 трасс откр.</span>
                    )}
                    <span style={{ color: 'var(--text-muted)' }}>
                      · 🚡 {r.openLifts + r.plannedLifts}/{r.totalLifts}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {/* Active Resort Live Board */}
        {activeResort && (
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 }}>
              <div>
                <div style={{ fontWeight: 800, fontSize: 17 }}>{activeResort.name}</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                  {activeResort.subtitle}
                </div>
              </div>
              <button
                className="btn btn-primary btn-sm"
                onClick={() =>
                  onShowResortOnMap(activeResort.id, activeResort.center, activeResort.zoom)
                }
              >
                <MapPin size={14} /> Карта
              </button>
            </div>

            {/* Filter pills */}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                className={`chip ${kindTab === 'piste' ? 'selected' : ''}`}
                onClick={() => setKindTab('piste')}
              >
                <Mountain size={14} /> Трассы ({activeResort.openTrails + activeResort.plannedTrails}/{activeResort.totalTrails})
              </button>
              <button
                className={`chip ${kindTab === 'lift' ? 'selected' : ''}`}
                onClick={() => setKindTab('lift')}
              >
                🚡 Канатки ({activeResort.openLifts + activeResort.plannedLifts}/{activeResort.totalLifts})
              </button>
              <button
                className={`chip ${statusFilter === 'open' ? 'selected' : ''}`}
                onClick={() => setStatusFilter((v) => (v === 'open' ? 'all' : 'open'))}
              >
                {statusFilter === 'open' ? 'Только открытые / план' : 'Показаны все'}
              </button>
            </div>

            {/* Trail / Lift Rows */}
            {displayedItems.length === 0 ? (
              <div style={{ fontSize: 13, color: 'var(--text-muted)', padding: '6px 0' }}>
                По выбранному фильтру сейчас нет открытых {kindTab === 'piste' ? 'трасс' : 'подъёмников'}. Нажми «Только открытые / план», чтобы увидеть полный список курорта.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {displayedItems.map((item, idx) => (
                  <button
                    key={`${item.name}-${idx}`}
                    className="run-row"
                    style={{
                      width: '100%',
                      textAlign: 'left',
                      color: 'var(--text)',
                      cursor: 'pointer'
                    }}
                    onClick={() => onShowItemOnMap(activeResort.id, item.name, item.kind)}
                  >
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div
                        style={{
                          fontWeight: 800,
                          fontSize: 14,
                          display: 'flex',
                          alignItems: 'center',
                          gap: 7
                        }}
                      >
                        {item.kind === 'piste' ? (
                          <span
                            className="diff-dot"
                            style={{ background: difficultyColor(item.difficulty || 'easy') }}
                          />
                        ) : (
                          <span>🚡</span>
                        )}
                        <span
                          style={{
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap'
                          }}
                        >
                          {item.name}
                        </span>
                      </div>
                      <div
                        className="tabular"
                        style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 3 }}
                      >
                        {item.schedule || (item.status === 'open' ? 'Открыта' : 'Закрыта')}
                        {item.lengthM ? ` · ${item.lengthM} м` : ''}
                        {item.dropM ? ` · ▼${item.dropM} м` : ''}
                      </div>
                    </div>

                    <div style={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: 5 }}>
                      {item.status === 'open' ? (
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            fontSize: 12,
                            fontWeight: 800,
                            color: 'var(--green)'
                          }}
                        >
                          <CheckCircle2 size={15} /> Открыта
                        </span>
                      ) : item.status === 'planned' ? (
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            fontSize: 12,
                            fontWeight: 800,
                            color: 'var(--amber)'
                          }}
                        >
                          <Clock size={15} /> По графику
                        </span>
                      ) : (
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            fontSize: 12,
                            fontWeight: 700,
                            color: 'var(--text-muted)'
                          }}
                        >
                          <XCircle size={15} /> Закрыта
                        </span>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            )}

            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
              Источники данных в реальном времени: {bundle?.sources.join(' · ')}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
