/* global WebSocketPair */
import { DurableObject } from 'cloudflare:workers';

export default {
  fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/health') return Response.json({ ok: true });
    const code = /^\/api\/rooms\/([2-9A-HJ-NP-Z]{7})$/.exec(url.pathname)?.[1];
    const seat = url.searchParams.get('seat');
    const token = url.searchParams.get('token');
    if (!code || !/^[a-f0-9]{32}$/.test(token ?? '') || (seat !== 'host' && seat !== 'guest')) {
      return new Response(null, { status: 404 });
    }
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response(null, { status: 426 });
    }
    const origin = request.headers.get('Origin');
    const pages = env.PAGES_ORIGIN ? new URL(env.PAGES_ORIGIN).origin : undefined;
    const production = env.PRODUCTION_ORIGIN ? new URL(env.PRODUCTION_ORIGIN).origin : undefined;
    if (origin !== url.origin && origin !== pages && origin !== production) {
      return new Response(null, { status: 403 });
    }
    return env.ROOM.getByName(code).fetch(request);
  },
};

const ROOM_TTL = 10 * 60_000;

export class Room extends DurableObject {
  traffic = new WeakMap();

  async fetch(request) {
    const url = new URL(request.url);
    const seat = url.searchParams.get('seat');
    const token = url.searchParams.get('token');
    const host = await this.ctx.storage.get('host');
    if (seat === 'guest' && !host) return new Response(null, { status: 404 });
    const prior = seat === 'host' ? host : await this.ctx.storage.get('guest');
    if (prior && prior !== token) return new Response(null, { status: 409 });
    // Only the original tab's secret may reclaim its seat across navigation.
    await this.ctx.storage.put(seat, token);
    await this.ctx.storage.setAlarm(Date.now() + ROOM_TTL);
    this.socket(seat)?.close(1000, 'Seat reconnected');
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server, [seat]);
    if (this.partner(server)) {
      server.send('paired');
      this.partner(server).send('paired');
    } else server.send('alone');
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(socket, message) {
    if (message === 'leave') {
      const seat = this.ctx.getTags(socket)[0];
      if (seat === 'host') {
        await this.ctx.storage.deleteAll();
        this.partner(socket)?.close(4001, 'Host left');
      } else {
        await this.ctx.storage.delete('guest');
      }
      socket.close(1000, 'Left room');
      return;
    }
    const second = Math.floor(Date.now() / 1000);
    let traffic = this.traffic.get(socket);
    if (traffic?.second !== second) {
      traffic = { second, count: 0, bytes: 0 };
      this.traffic.set(socket, traffic);
    }
    if (
      typeof message !== 'string' ||
      message.length > 4_000_000 ||
      ++traffic.count > 120 ||
      (traffic.bytes += message.length) > 8_000_000
    ) {
      socket.close(1008, 'Invalid or excessive room traffic');
      return;
    }
    if (message.startsWith('{') || message.startsWith('~')) this.partner(socket)?.send(message);
  }

  async alarm() {
    if (this.socket('host') || this.socket('guest')) {
      await this.ctx.storage.setAlarm(Date.now() + ROOM_TTL);
    } else {
      await this.ctx.storage.deleteAll();
    }
  }

  async webSocketClose(socket) {
    const seat = this.ctx.getTags(socket)[0];
    if (this.socket(seat)) return;
    this.partner(socket)?.send('alone');
    // Room credentials last just long enough for a navigation or incidental disconnect.
    if (!this.socket('host') && !this.socket('guest')) {
      await this.ctx.storage.setAlarm(Date.now() + ROOM_TTL);
    }
  }

  socket(seat) {
    return this.ctx.getWebSockets(seat).find((socket) => socket.readyState === WebSocket.OPEN);
  }

  partner(socket) {
    return this.socket(this.ctx.getTags(socket)[0] === 'host' ? 'guest' : 'host');
  }
}
