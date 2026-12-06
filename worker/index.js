/* global WebSocketPair */
import { DurableObject } from 'cloudflare:workers';

export default {
  fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/health') return Response.json({ ok: true });
    const room = /^\/api\/rooms\/([a-f0-9]{32})$/.exec(url.pathname)?.[1];
    const seat = url.searchParams.get('seat');
    if (!room || (seat !== 'host' && seat !== 'guest')) {
      return new Response(null, { status: 404 });
    }
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response(null, { status: 426 });
    }
    if (request.headers.get('Origin') !== url.origin) {
      return new Response(null, { status: 403 });
    }
    return env.ROOM.getByName(room).fetch(request);
  },
};

export class Room extends DurableObject {
  traffic = new WeakMap();

  fetch(request) {
    const seat = new URL(request.url).searchParams.get('seat');
    if (this.socket(seat)) return new Response(null, { status: 409 });
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server, [seat]);
    const partner = this.partner(server);
    if (partner) {
      server.send('paired');
      partner.send('paired');
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(socket, message) {
    const seat = this.ctx.getTags(socket)[0];
    const second = Math.floor(Date.now() / 1000);
    let traffic = this.traffic.get(socket);
    if (traffic?.second !== second) {
      traffic = { second, count: 0, bytes: 0 };
      this.traffic.set(socket, traffic);
    }
    if (
      typeof message !== 'string' ||
      message.length > (seat === 'host' ? 256_000 : 2_048) ||
      ++traffic.count > 120 ||
      (traffic.bytes += message.length) > 1_500_000
    ) {
      socket.close(1008, 'Invalid or excessive room traffic');
      return;
    }
    this.partner(socket)?.send(message);
  }

  webSocketClose(socket) {
    this.partner(socket)?.close(1000, 'Teammate left');
  }

  webSocketError(socket) {
    this.partner(socket)?.close(1011, 'Room connection ended');
  }

  socket(seat) {
    return this.ctx.getWebSockets(seat).find((socket) => socket.readyState === WebSocket.OPEN);
  }

  partner(socket) {
    return this.socket(this.ctx.getTags(socket)[0] === 'host' ? 'guest' : 'host');
  }
}
