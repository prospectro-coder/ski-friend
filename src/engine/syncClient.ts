import { wsUrl } from './apiOrigin';
import type { RallyPoint, RiderTelemetry, StatusPingEvent } from '../types';

export type SyncStatus = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';

export interface SyncCallbacks {
  onStatusChange: (status: SyncStatus) => void;
  onRoomState: (riders: RiderTelemetry[], rallyPoints: RallyPoint[]) => void;
  onRiderUpdate: (rider: RiderTelemetry) => void;
  onRallyUpdate: (rallyPoints: RallyPoint[], latest?: RallyPoint) => void;
  onStatusPing: (ping: StatusPingEvent) => void;
  onKicked?: (targetRiderId: string, byName: string) => void;
  onAck?: (serverTime: number, roomRiders: number) => void;
}

/**
 * Resilient Real-Time Friend GPS Sync Client:
 * - Connects over wss://<host>/ws?room=CODE
 * - Sends keepalive pings every 15s (crucial for iOS cellular NATs)
 * - Immediately broadcasts latest rider telemetry upon connect & app foreground restore
 */
export class FriendSyncClient {
  private roomCode = '';
  private adminStealth = false;
  private ws: WebSocket | null = null;
  private bc: BroadcastChannel | null = null;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private reconnectAttempt = 0;
  private destroyed = false;
  private sleeping = false;
  private latestTelemetry: RiderTelemetry | null = null;
  private callbacks: SyncCallbacks;

  constructor(callbacks: SyncCallbacks) {
    this.callbacks = callbacks;
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.handleOnline);
      document.addEventListener('visibilitychange', this.handleVisibility);
    }
  }

  private handleOnline = (): void => {
    if (!this.sleeping && this.roomCode && (!this.ws || this.ws.readyState !== WebSocket.OPEN)) {
      this.reconnectAttempt = 0;
      this.openSocket();
    }
  };

  private handleVisibility = (): void => {
    if (!this.sleeping && document.visibilityState === 'visible' && this.roomCode) {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
        this.reconnectAttempt = 0;
        this.openSocket();
      } else if (this.latestTelemetry) {
        this.sendTelemetry(this.latestTelemetry);
      }
    }
  };

  connect(roomCode: string, adminStealth = false): void {
    const clean = roomCode.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
    if (!clean) return;

    this.disconnect(false);
    this.destroyed = false;
    this.roomCode = clean;
    this.adminStealth = adminStealth;
    this.reconnectAttempt = 0;

    if (typeof BroadcastChannel !== 'undefined') {
      try {
        this.bc = new BroadcastChannel(`ski-friend-${clean}`);
        this.bc.onmessage = (ev) => this.handleIncoming(ev.data);
      } catch {
        this.bc = null;
      }
    }

    this.openSocket();
  }

  private buildWsUrl(): string {
    return wsUrl(this.roomCode, this.adminStealth);
  }

  private startKeepAlive(): void {
    this.stopKeepAlive();
    this.pingTimer = window.setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ type: 'ping' }));
      }
    }, 15000);
  }

  private stopKeepAlive(): void {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private openSocket(): void {
    if (!this.roomCode || this.destroyed || this.sleeping) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    this.callbacks.onStatusChange(this.reconnectAttempt === 0 ? 'connecting' : 'reconnecting');

    try {
      const ws = new WebSocket(this.buildWsUrl());
      this.ws = ws;

      ws.onopen = () => {
        this.reconnectAttempt = 0;
        this.callbacks.onStatusChange('connected');
        this.startKeepAlive();
        if (this.latestTelemetry && !this.adminStealth) {
          this.rawSend({ type: 'hello', rider: this.latestTelemetry });
        }
      };

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(String(event.data));
          this.handleIncoming(data);
        } catch {
          // ignore
        }
      };

      ws.onerror = () => {
        // handled by close
      };

      ws.onclose = () => {
        this.stopKeepAlive();
        this.ws = null;
        if (!this.destroyed && this.roomCode) {
          this.callbacks.onStatusChange('reconnecting');
          const delay = Math.min(12000, 1000 * Math.pow(1.5, this.reconnectAttempt++));
          this.reconnectTimer = window.setTimeout(() => this.openSocket(), delay);
        }
      };
    } catch {
      this.callbacks.onStatusChange('reconnecting');
    }
  }

  private handleIncoming(msg: Record<string, unknown>): void {
    if (!msg || typeof msg.type !== 'string') return;
    if (msg.type === 'ack') {
      this.callbacks.onAck?.(Number(msg.serverTime || Date.now()), Number(msg.roomRiders || 1));
    } else if (msg.type === 'room_state') {
      this.callbacks.onRoomState(
        Array.isArray(msg.riders) ? (msg.riders as RiderTelemetry[]) : [],
        Array.isArray(msg.rallyPoints) ? (msg.rallyPoints as RallyPoint[]) : []
      );
    } else if (msg.type === 'rider_update' && msg.rider) {
      this.callbacks.onRiderUpdate(msg.rider as RiderTelemetry);
    } else if (msg.type === 'rally_update') {
      this.callbacks.onRallyUpdate(
        Array.isArray(msg.rallyPoints) ? (msg.rallyPoints as RallyPoint[]) : [],
        msg.latest as RallyPoint | undefined
      );
    } else if (msg.type === 'kicked' && typeof msg.targetRiderId === 'string') {
      this.callbacks.onKicked?.(msg.targetRiderId, String(msg.byName || 'Участник'));
    } else if (msg.type === 'status_ping') {
      this.callbacks.onStatusPing({
        id: `${msg.riderId}-${msg.serverTime || Date.now()}`,
        riderId: String(msg.riderId || ''),
        riderName: String(msg.riderName || 'Друг'),
        color: String(msg.color || '#38bdf8'),
        text: String(msg.text || ''),
        sos: Boolean(msg.sos),
        loud: Boolean(msg.loud),
        phone: typeof msg.phone === 'string' ? msg.phone : '',
        lat: typeof msg.lat === 'number' ? msg.lat : null,
        lng: typeof msg.lng === 'number' ? msg.lng : null,
        piste: String(msg.piste || ''),
        timestamp: Number(msg.serverTime || Date.now())
      });
    }
  }

  private rawSend(payload: Record<string, unknown>): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  sendTelemetry(rider: RiderTelemetry): void {
    if (this.adminStealth) return;
    this.latestTelemetry = rider;
    this.rawSend({ type: 'telemetry', rider });
    if (this.bc) {
      try {
        this.bc.postMessage({ type: 'rider_update', rider });
      } catch {
        // ignore
      }
    }
  }

  sendStatusPing(
    riderId: string,
    riderName: string,
    color: string,
    text: string,
    sos = false,
    loud = false,
    phone = ''
  ): void {
    const payload = {
      type: 'status_ping',
      riderId,
      riderName,
      color,
      text,
      sos,
      loud,
      phone,
      serverTime: Date.now()
    };
    this.rawSend(payload);
    if (this.bc) {
      try {
        this.bc.postMessage(payload);
      } catch {
        // ignore
      }
    }
  }

  setRallyPoint(rally: Omit<RallyPoint, 'id' | 'createdAt'>): void {
    const full: RallyPoint = {
      ...rally,
      id: `rp-${Date.now().toString(36)}`,
      createdAt: Date.now()
    };
    this.rawSend({ type: 'rally_set', rally: full });
    if (this.bc) {
      try {
        this.bc.postMessage({ type: 'rally_update', rallyPoints: [full], latest: full });
      } catch {
        // ignore
      }
    }
  }

  clearRallyPoint(id?: string): void {
    this.rawSend({ type: 'rally_clear', id });
  }

  /**
   * Modem Deep-Sleep Mode (for OLED Alert):
   * Pauses 15s WebSocket keepalive & closes persistent socket so iPhone LTE modem enters RRC Idle.
   * Restores persistent socket cleanly when waking up.
   */
  setSleepMode(sleep: boolean): void {
    if (this.sleeping === sleep) return;
    this.sleeping = sleep;
    if (sleep) {
      this.stopKeepAlive();
      if (this.reconnectTimer !== null) {
        clearTimeout(this.reconnectTimer);
        this.reconnectTimer = null;
      }
      if (this.ws) {
        try {
          this.ws.onclose = null;
          this.ws.close();
        } catch {
          // ignore
        }
        this.ws = null;
      }
    } else if (this.roomCode && !this.destroyed) {
      this.reconnectAttempt = 0;
      this.openSocket();
    }
  }

  clearSos(targetRiderId?: string): void {
    this.rawSend({ type: 'clear_sos', targetRiderId });
  }

  leaveRoom(): void {
    this.rawSend({ type: 'leave' });
    this.disconnect(false);
  }

  kickRider(targetRiderId: string, byName: string): void {
    this.rawSend({ type: 'kick', targetRiderId, byName });
  }

  disconnect(destroyListeners = true): void {
    this.stopKeepAlive();
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.onclose = null;
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    if (this.bc) {
      try {
        this.bc.close();
      } catch {
        // ignore
      }
      this.bc = null;
    }
    this.roomCode = '';
    this.callbacks.onStatusChange('disconnected');

    if (destroyListeners && typeof window !== 'undefined') {
      this.destroyed = true;
      window.removeEventListener('online', this.handleOnline);
      document.removeEventListener('visibilitychange', this.handleVisibility);
    }
  }
}
