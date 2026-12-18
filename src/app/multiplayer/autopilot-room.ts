import { BATTLE_SEATS, type BattleRoom, type BattleSeat } from './battle';
import type { Envelope, PartyRoom } from './room';
import { LocalBattleClock } from './local-clock';

const KEY = 'army-of-one.party-autopilots';
export const PARTY_MAX_PLAYERS = BATTLE_SEATS.length;

export interface PartyAutopilots {
  count: number;
  primary: boolean;
}

export function autopilotCount(raw: number, humans = 1): number {
  return Number.isFinite(raw)
    ? Math.max(0, Math.min(PARTY_MAX_PLAYERS - humans, Math.floor(raw)))
    : 0;
}

export function partyAutopilots(): PartyAutopilots {
  try {
    const value = JSON.parse(sessionStorage.getItem(KEY) ?? '{}');
    return { count: autopilotCount(Number(value.count)), primary: value.primary === true };
  } catch {
    return { count: 0, primary: false };
  }
}

export function setPartyAutopilots(settings: PartyAutopilots): void {
  sessionStorage.setItem(KEY, JSON.stringify(settings));
}

type NetworkRoom = Pick<
  PartyRoom,
  'seat' | 'paired' | 'subscribe' | 'send' | 'sendPacked' | 'watch' | 'connect'
>;

/** Local seats use the same message protocol as remote players, without a socket or renderer. */
export function autopilotRooms(scope: string, count: number, network?: NetworkRoom) {
  const own = network?.seat ?? 'host';
  const humans = network ? 2 : 1;
  const members = BATTLE_SEATS.slice(0, humans + autopilotCount(count, humans));
  const bots = own === 'host' ? members.slice(humans) : [];
  const endpoints = new Map<BattleSeat, Set<(message: Envelope) => void>>();
  const localClock = new LocalBattleClock();
  let disposed = false;

  const deliverNow = (message: Envelope) => {
    if (disposed) return;
    for (const [seat, listeners] of endpoints) {
      if (seat === message.sender) continue;
      for (const listener of listeners) listener(structuredClone(message));
    }
  };
  const deliver = (message: Envelope) => {
    queueMicrotask(() => deliverNow(message));
  };
  const unsubscribe = network?.subscribe((message) => {
    if (message.scope !== scope) return;
    // The host alone provides local AI seats. A guest cannot send as one of them.
    const sender = own === 'host' ? 'guest' : (message.sender ?? 'host');
    deliver({ ...message, sender });
  });

  function endpoint(seat: BattleSeat): BattleRoom {
    const listeners = new Set<(message: Envelope) => void>();
    endpoints.set(seat, listeners);
    return {
      seat,
      members,
      local: !network,
      localClock,
      get paired() {
        return network?.paired ?? true;
      },
      watch: (fn) => network?.watch(fn) ?? (fn(), () => {}),
      subscribe(fn) {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
      connect: () => network?.connect(),
      send(messageScope, type, data) {
        if (disposed) return;
        if (type === 'end') deliverNow({ scope: messageScope, type, data, sender: seat });
        else if (type !== 'input') deliver({ scope: messageScope, type, data, sender: seat });
        network?.send(messageScope, type, data, seat);
      },
      sendLocalInput(messageScope, data) {
        deliverNow({ scope: messageScope, type: 'input', data, sender: seat });
      },
      async sendPacked(messageScope, type, data) {
        if (disposed) return;
        if (type === 'finish') deliverNow({ scope: messageScope, type, data, sender: seat });
        else deliver({ scope: messageScope, type, data, sender: seat });
        await network?.sendPacked(messageScope, type, data, seat);
      },
    };
  }

  return {
    primary: endpoint(own),
    bots: bots.map(endpoint),
    dispose() {
      disposed = true;
      unsubscribe?.();
      endpoints.clear();
    },
  };
}
