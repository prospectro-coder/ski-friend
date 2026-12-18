import React from 'react';
import { BellRing, MapPin, PhoneCall, ShieldAlert, VolumeX } from 'lucide-react';
import type { StatusPingEvent } from '../types';

interface IncomingAlertModalProps {
  alert: StatusPingEvent;
  distanceText?: string | null;
  onLocate: () => void;
  onDismiss: () => void;
}

export const IncomingAlertModal: React.FC<IncomingAlertModalProps> = ({
  alert,
  distanceText,
  onLocate,
  onDismiss
}) => {
  const cleanPhone = (alert.phone || '').replace(/[^\d+]/g, '');

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        background: 'rgba(12, 10, 18, 0.94)',
        backdropFilter: 'blur(10px)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20,
        textAlign: 'center'
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 360,
          borderRadius: 24,
          padding: '24px 20px',
          background: alert.sos
            ? 'linear-gradient(180deg, rgba(185,28,28,0.34), rgba(15,23,42,0.96))'
            : 'linear-gradient(180deg, rgba(234,88,12,0.32), rgba(15,23,42,0.96))',
          border: `2px solid ${alert.sos ? '#ef4444' : '#f97316'}`,
          boxShadow: `0 0 40px ${alert.sos ? 'rgba(239,68,68,0.45)' : 'rgba(249,115,22,0.4)'}`,
          display: 'flex',
          flexDirection: 'column',
          gap: 16
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
          <div
            style={{
              width: 60,
              height: 60,
              borderRadius: '50%',
              background: alert.sos ? '#ef4444' : '#f97316',
              color: '#fff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}
          >
            {alert.sos ? <ShieldAlert size={32} /> : <BellRing size={30} />}
          </div>
          <div
            style={{
              fontSize: 12,
              fontWeight: 900,
              letterSpacing: '0.08em',
              color: alert.sos ? '#fca5a5' : '#fdba74',
              textTransform: 'uppercase'
            }}
          >
            {alert.sos ? '🆘 ЭКСТРЕННЫЙ SOS-СИГНАЛ' : '🔔 ГРОМКОЕ ОПОВЕЩЕНИЕ ГРУППЫ'}
          </div>
          <div style={{ fontSize: 22, fontWeight: 900, color: '#fff' }}>{alert.riderName}</div>
        </div>

        <div
          style={{
            padding: '14px 16px',
            borderRadius: 16,
            background: 'rgba(0,0,0,0.35)',
            border: '1px solid rgba(255,255,255,0.12)',
            fontSize: 16,
            fontWeight: 700,
            color: '#f8fafc',
            lineHeight: 1.4
          }}
        >
          {alert.text || 'Вызывает всю группу на связь!'}
        </div>

        {(alert.piste || distanceText) && (
          <div style={{ fontSize: 13, color: '#cbd5e1', fontWeight: 600 }}>
            {alert.piste ? `📍 ${alert.piste}` : ''}
            {alert.piste && distanceText ? ' · ' : ''}
            {distanceText ? `${distanceText} от тебя` : ''}
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 4 }}>
          {cleanPhone && (
            <a
              href={`tel:${cleanPhone}`}
              onClick={onDismiss}
              className="btn btn-full"
              style={{
                background: '#22c55e',
                color: '#052e16',
                fontWeight: 900,
                fontSize: 16,
                minHeight: 52,
                textDecoration: 'none'
              }}
            >
              <PhoneCall size={20} /> Позвонить ({alert.phone})
            </a>
          )}

          {alert.lat !== null && alert.lng !== null && (
            <button
              className="btn btn-primary btn-full"
              style={{ minHeight: 50, fontSize: 15 }}
              onClick={onLocate}
            >
              <MapPin size={19} /> Показать на карте
            </button>
          )}

          <button
            className="btn btn-full"
            style={{
              background: 'rgba(255,255,255,0.12)',
              color: '#fff',
              border: '1px solid rgba(255,255,255,0.2)',
              minHeight: 52,
              fontSize: 15,
              fontWeight: 800
            }}
            onClick={onDismiss}
          >
            <VolumeX size={19} /> Выключить звук · Принято
          </button>
        </div>
      </div>
    </div>
  );
};
