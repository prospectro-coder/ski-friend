import React, { useState } from 'react';
import { Flag, LocateFixed, PlusSquare, Share, Smartphone, Users, X } from 'lucide-react';
import { AVATAR_COLORS } from '../engine/storage';
import type { GearType } from '../types';

interface InstallSheetProps {
  onClose: () => void;
}

export const InstallSheet: React.FC<InstallSheetProps> = ({ onClose }) => {
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet-card" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <img
              src="/apple-touch-icon.png"
              alt="Ski Friend"
              style={{ width: 52, height: 52, borderRadius: 13 }}
            />
            <div>
              <div style={{ fontWeight: 800, fontSize: 18 }}>Установить Ski Friend</div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                На рабочий стол iPhone за 10 секунд
              </div>
            </div>
          </div>
          <button className="btn btn-ghost btn-sm" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="run-row">
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <div
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 11,
                  background: 'rgba(56,189,248,0.18)',
                  color: 'var(--accent)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontWeight: 900,
                  flexShrink: 0
                }}
              >
                1
              </div>
              <div style={{ fontSize: 14, lineHeight: 1.35 }}>
                Открой эту страницу в <b>Safari</b> на iPhone и нажми кнопку{' '}
                <span style={{ color: 'var(--accent)', fontWeight: 700 }}>
                  <Share size={14} style={{ verticalAlign: '-2px' }} /> Поделиться
                </span>{' '}
                внизу экрана.
              </div>
            </div>
          </div>

          <div className="run-row">
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <div
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 11,
                  background: 'rgba(56,189,248,0.18)',
                  color: 'var(--accent)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontWeight: 900,
                  flexShrink: 0
                }}
              >
                2
              </div>
              <div style={{ fontSize: 14, lineHeight: 1.35 }}>
                Пролистай меню вниз и выбери{' '}
                <span style={{ color: 'var(--accent)', fontWeight: 700 }}>
                  <PlusSquare size={14} style={{ verticalAlign: '-2px' }} /> На экран «Домой»
                </span>
                .
              </div>
            </div>
          </div>

          <div className="run-row">
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <div
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 11,
                  background: 'rgba(34,197,94,0.2)',
                  color: 'var(--green)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontWeight: 900,
                  flexShrink: 0
                }}
              >
                3
              </div>
              <div style={{ fontSize: 14, lineHeight: 1.35 }}>
                Нажми <b>«Добавить»</b> — иконка <b>Ski Friend</b> появится на рабочем столе iPhone и будет запускаться на весь экран без рамок Safari.
              </div>
            </div>
          </div>
        </div>

        <button className="btn btn-primary btn-full" onClick={onClose}>
          <Smartphone size={18} /> Понятно, сделаю!
        </button>
      </div>
    </div>
  );
};

interface RallySheetProps {
  lat: number;
  lng: number;
  onConfirm: (title: string, note: string, etaText: string) => void;
  onClose: () => void;
}

const RALLY_PRESETS = [
  'Обед на Поляне 1460 ☕',
  'Сбор у канатки 🚡',
  'Встреча на Поляне 2200 🏔',
  'Ждём внизу трассы ⏱'
];

export const RallySheet: React.FC<RallySheetProps> = ({ lat, lng, onConfirm, onClose }) => {
  const [title, setTitle] = useState('Обед на Поляне 1460 ☕');
  const [note, setNote] = useState('');
  const [etaText, setEtaText] = useState('13:30');

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet-card" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 800, fontSize: 17 }}>
            <Flag size={18} color="var(--orange)" /> Новая точка сбора
          </div>
          <button className="btn btn-ghost btn-sm" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="chip-row">
          {RALLY_PRESETS.map((p) => (
            <button
              key={p}
              className={`chip ${title === p ? 'selected' : ''}`}
              onClick={() => setTitle(p)}
            >
              {p}
            </button>
          ))}
        </div>

        <input
          className="field-input"
          placeholder="Название точки"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 110px', gap: 8 }}>
          <input
            className="field-input"
            placeholder="Комментарий (напр. у кассы)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <input
            className="field-input tabular"
            placeholder="13:30"
            value={etaText}
            onChange={(e) => setEtaText(e.target.value)}
          />
        </div>

        <div className="tabular" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
          Координаты пина: {lat.toFixed(5)}, {lng.toFixed(5)}
        </div>

        <button
          className="btn btn-orange btn-full"
          disabled={!title.trim()}
          onClick={() => onConfirm(title.trim(), note.trim(), etaText.trim())}
        >
          Отправить точку группе
        </button>
      </div>
    </div>
  );
};

interface JoinGroupSheetProps {
  roomCode: string;
  initialName: string;
  initialGear: GearType;
  initialColor: string;
  onConfirm: (name: string, gear: GearType, color: string) => void;
  onClose: () => void;
}

export const JoinGroupSheet: React.FC<JoinGroupSheetProps> = ({
  roomCode,
  initialName,
  initialGear,
  initialColor,
  onConfirm,
  onClose
}) => {
  const [name, setName] = useState(initialName || '');
  const [gear, setGear] = useState<GearType>(initialGear);
  const [color, setColor] = useState(initialColor);

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet-card" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              style={{
                width: 44,
                height: 44,
                borderRadius: 14,
                background: 'rgba(56,189,248,0.18)',
                color: 'var(--accent)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}
            >
              <Users size={22} />
            </div>
            <div>
              <div style={{ fontWeight: 800, fontSize: 18 }}>Группа {roomCode}</div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                Включи GPS, чтобы видеть друзей и чтобы они видели тебя
              </div>
            </div>
          </div>
          <button className="btn btn-ghost btn-sm" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div>
          <label style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 700 }}>
            Как подписать тебя на карте?
          </label>
          <input
            className="field-input"
            style={{ marginTop: 6 }}
            placeholder="Например: Роман или Дима"
            value={name}
            maxLength={24}
            onChange={(e) => setName(e.target.value)}
          />
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <button
            className={`btn ${gear === 'snowboard' ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => setGear('snowboard')}
          >
            🏂 Сноуборд
          </button>
          <button
            className={`btn ${gear === 'ski' ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => setGear('ski')}
          >
            🎿 Лыжи
          </button>
        </div>

        <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
          {AVATAR_COLORS.map((c) => (
            <button
              key={c}
              onClick={() => setColor(c)}
              style={{
                width: 34,
                height: 34,
                borderRadius: 11,
                background: c,
                border: color === c ? '3px solid #ffffff' : '2px solid transparent',
                cursor: 'pointer'
              }}
              aria-label={c}
            />
          ))}
        </div>

        <button
          className="btn btn-primary btn-full"
          style={{ minHeight: 54, fontSize: 16 }}
          onClick={() => onConfirm(name.trim() || 'Райдер', gear, color)}
        >
          <LocateFixed size={20} /> Включить GPS и войти в группу
        </button>
      </div>
    </div>
  );
};
