import { packJson, unpackJson } from '../share';
import type { BattleSeat } from './battle';

export type Seat = 'host' | 'guest';
export const ROOM_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const CODE = /^[2-9A-HJ-NP-Z]{7}$/;
const KEY = 'army-of-one.party';
const LIMIT = 4_000_000;

interface Member {
  code: string;
  seat: Seat;
  token: string;
}

function workerOrigin(): string | undefined {
  const configured = import.meta.env.VITE_MULTIPLAYER_WORKER_URL;
  if (configured) return new URL(configured).origin;
  if (import.meta.env.VITE_MULTIPLAYER_PREVIEW === '1') return location.origin;
}

export function multiplayerAvailable(): boolean {
  return !!workerOrigin();
}

function storageKey() {
  return `${KEY}:${workerOrigin()}`;
}

export function partyCode(): string | undefined {
  return savedMember()?.code;
}

function savedMember(): Member | null {
  if (!multiplayerAvailable()) return null;
  try {
    const raw = sessionStorage.getItem(storageKey());
    return raw ? (JSON.parse(raw) as Member) : null;
  } catch {
    return null;
  }
}

export interface Envelope {
  scope: string;
  type: string;
  data?: unknown;
  sender?: BattleSeat;
}

/** The campaign map and its same-origin battle frame share one seat and connection. */
export function partyRoom(): PartyRoom {
  let owner: Window & { aooParty?: PartyRoom } = window;
  try {
    if (window.top?.location.origin === location.origin) owner = window.top;
  } catch {
    // A preview may be embedded under a different origin.
  }
  return (owner.aooParty ??= new PartyRoom());
}

export class PartyRoom {
  private member = savedMember();
  private socket: WebSocket | undefined;
  private online = false;
  private partner = false;
  private accepted = false;
  private retry: number | undefined;
  private incoming = Promise.resolve();
  private handlers = new Set<(message: Envelope) => void>();
  private watchers = new Set<() => void>();
  error = false;

  get code() {
    return this.member?.code;
  }
  get seat() {
    return this.member?.seat;
  }
  get connected() {
    return this.online;
  }
  get paired() {
    return this.online && this.partner;
  }

  watch(fn: () => void): () => void {
    this.watchers.add(fn);
    fn();
    return () => {
      this.watchers.delete(fn);
    };
  }

  subscribe(fn: (message: Envelope) => void): () => void {
    this.handlers.add(fn);
    return () => {
      this.handlers.delete(fn);
    };
  }

  host(): void {
    const bytes = crypto.getRandomValues(new Uint8Array(7));
    this.enter(
      Array.from(bytes, (byte) => ROOM_ALPHABET[byte % ROOM_ALPHABET.length]).join(''),
      'host',
    );
  }

  join(raw: string): void {
    const code = raw.trim().toUpperCase();
    if (!CODE.test(code)) {
      this.error = true;
      this.changed();
      return;
    }
    this.enter(code, 'guest');
  }

  private enter(code: string, seat: Seat): void {
    this.leave();
    this.member = { code, seat, token: crypto.randomUUID().replaceAll('-', '') };
    this.connect();
    this.changed();
  }

  leave(): void {
    clearTimeout(this.retry);
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send('leave');
    this.socket?.close();
    this.socket = undefined;
    this.member = null;
    this.partner = this.online = this.accepted = this.error = false;
    try {
      sessionStorage.removeItem(storageKey());
    } catch {
      /* this tab still works */
    }
    this.changed();
  }

  connect(): void {
    if (!this.member || this.socket) return;
    const { code, seat, token } = this.member;
    const url = new URL(`/api/rooms/${code}`, workerOrigin());
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    url.search = new URLSearchParams({ seat, token }).toString();
    const socket = new WebSocket(url);
    this.socket = socket;
    socket.onopen = () => {
      if (socket !== this.socket) return;
      this.online = this.accepted = true;
      this.error = false;
      try {
        sessionStorage.setItem(storageKey(), JSON.stringify(this.member));
      } catch {
        /* this tab still works */
      }
      this.changed();
    };
    socket.onmessage = ({ data }) => {
      if (socket !== this.socket || typeof data !== 'string') return;
      if (data === 'paired' || data === 'alone') {
        this.partner = data === 'paired';
        this.changed();
        return;
      }
      this.incoming = this.incoming
        .then(async () => {
          const message: Envelope = data.startsWith('~')
            ? await unpackJson(data.slice(1))
            : JSON.parse(data);
          if (socket === this.socket && message && typeof message.scope === 'string') {
            for (const fn of this.handlers) fn(message);
          }
        })
        .catch(() => {
          socket.close(1008, 'Invalid room message');
        });
    };
    socket.onclose = ({ code }) => {
      if (socket !== this.socket) return;
      this.socket = undefined;
      this.online = this.partner = false;
      this.error = true;
      if (code === 4001) {
        this.leave();
        this.error = true;
      } else if (this.accepted || savedMember()?.token === token) {
        this.retry = window.setTimeout(() => this.connect(), 1500);
      } else this.member = null;
      this.changed();
    };
  }

  send(scope: string, type: string, data?: unknown, sender?: BattleSeat): void {
    this.sendWire(this.socket, JSON.stringify({ scope, type, data, sender }));
  }

  /** Only used at life boundaries. Live controls take the uncompressed path. */
  async sendPacked(scope: string, type: string, data: unknown, sender?: BattleSeat): Promise<void> {
    const socket = this.socket;
    this.sendWire(socket, '~' + (await packJson({ scope, type, data, sender })));
  }

  private sendWire(socket: WebSocket | undefined, payload: string): void {
    if (!socket || socket !== this.socket || socket.readyState !== WebSocket.OPEN) return;
    if (payload.length > LIMIT || socket.bufferedAmount > LIMIT * 2) {
      socket.close(1009, 'Room data too large');
      return;
    }
    socket.send(payload);
  }

  private changed(): void {
    for (const fn of this.watchers) fn();
  }
}
