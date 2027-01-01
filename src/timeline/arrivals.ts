/**
 * When and how the next reinforcement arrives at a spawn point, given
 * who already did. Recorded soldiers never move (echoes are fixed): a new one takes the earliest
 * gap between them that their class's spawn timer allows, or a free seat on a ride.
 */
import { rosterKey } from '../content/loadouts';
import type { ArrivalTicket, RoleId, SoldierRecord } from '../contracts/mission';
import { compareIds } from '../sim/core/ids';
import { secondsToTicks, type Tick } from '../sim/core/time';
import { arrivalOf, canArriveAs, ridesAs } from '../sim/world/arrivals';
import type { SpawnPointDef } from '../sim/world/map';

export interface ArrivalPlan {
  /** First tick under control: touchdown, the end of the run, or off the ride. */
  entryTick: Tick;
  arrival: ArrivalTicket;
}

/** One spawn point's timers. */
export interface ArrivalTimers {
  ticks(roleId: RoleId | undefined): Tick;
  /** Everyone is ready when the point opens; else each class waits its timer once first. */
  startReady: boolean;
}

export type Arrived = Pick<SoldierRecord, 'id' | 'spawnPointId' | 'spawnTick'> &
  Partial<Pick<SoldierRecord, 'roleId' | 'arrival'>>;

interface Ride {
  tick: Tick;
  own: boolean;
  /** Seats taken. */
  seats: Set<number>;
}

/** Something already there: a new arrival keeps `before` ticks ahead of it or `after` behind. */
interface Taken {
  tick: Tick;
  before: Tick;
  after: Tick;
}

const clashes = (t: Tick, x: Taken) => t > x.tick - x.before && t < x.tick + x.after;

/** The earliest tick from `from` on that clashes with nothing in `taken` (any order). */
function earliest(from: Tick, taken: readonly Taken[]): Tick {
  const sorted = [...taken].sort((a, b) => a.tick - b.tick);
  let t = from;
  for (let moved = true; moved;) {
    moved = false;
    for (const x of sorted) {
      if (!clashes(t, x)) continue;
      t = x.tick + x.after;
      moved = true;
    }
  }
  return t;
}

/** When `roleId` is first ready here, and the others of its class to keep a timer away from. */
function classTimer(
  openTick: Tick,
  here: readonly Arrived[],
  roleId: RoleId | undefined,
  timers: ArrivalTimers | undefined,
): { ready: Tick; sameClass: Taken[] } {
  if (!timers) return { ready: openTick, sameClass: [] };
  const key = rosterKey(roleId);
  const timer = timers.ticks(roleId);
  return {
    ready: openTick + (timers.startReady ? 0 : timer),
    // Both ways: sending this one mustn't make a later echo come too soon either.
    sameClass: here
      .filter((s) => rosterKey(s.roleId) === key)
      .map((s) => ({ tick: s.spawnTick, before: timer, after: timers.ticks(s.roleId) })),
  };
}

/** Whether `roleId` can come here at exactly `tick`, as far as its class's timer goes. */
export function timerUp(
  sp: SpawnPointDef,
  openTick: Tick,
  soldiers: readonly Arrived[],
  roleId: RoleId | undefined,
  timers: ArrivalTimers | undefined,
  tick: Tick,
): boolean {
  if (!canArriveAs(sp, roleId)) return false;
  const here = soldiers.filter((s) => s.spawnPointId === sp.id && s.spawnTick >= openTick);
  const { ready, sameClass } = classTimer(openTick, here, roleId, timers);
  return tick >= ready && !sameClass.some((x) => clashes(tick, x));
}

/**
 * The next arrival at `sp` for `roleId`, or null if that role can't arrive there (no
 * vehicles by parachute, no Tank by boat). `openTick`: when the point opens (after any staging);
 * only soldiers who arrived from then on count. `intervalTicks`: the mission's spawn gap.
 * Without `timers` only the gaps count.
 */
export function planArrival(
  sp: SpawnPointDef,
  openTick: Tick,
  soldiers: readonly Arrived[],
  intervalTicks: Tick,
  roleId?: RoleId,
  timers?: ArrivalTimers,
  /** Not before this, whatever is free (joining a battle that's under way). */
  notBefore: Tick = openTick,
): ArrivalPlan | null {
  if (!canArriveAs(sp, roleId)) return null;
  const a = arrivalOf(sp);
  const here = soldiers
    .filter((s) => s.spawnPointId === sp.id && s.spawnTick >= openTick)
    .sort((p, q) => p.spawnTick - q.spawnTick || compareIds(p.id, q.id));
  const how = ridesAs(sp, roleId);

  const { ready, sameClass } = classTimer(openTick, here, roleId, timers);
  const from = Math.max(ready, notBefore);

  if (how === 'none') {
    const gap = a.intervalSeconds !== undefined ? secondsToTicks(a.intervalSeconds) : intervalTicks;
    const slots = here.map((s) => ({ tick: s.spawnTick, before: gap, after: gap }));
    return {
      entryTick: earliest(from, [...slots, ...sameClass]),
      arrival: { spot: here.length },
    };
  }

  // Rides so far, by number. A soldier recorded without a ticket (an older save) had a ride
  // of their own at their spawn tick.
  const rides = new Map<number, Ride>();
  const rideTicks: Tick[] = [];
  let nextRide = here.filter((s) => s.arrival?.ride === undefined).length;
  for (const s of here) {
    const t = s.arrival;
    if (t?.ride === undefined) {
      rideTicks.push(s.spawnTick);
      continue;
    }
    let r = rides.get(t.ride);
    if (!r) {
      r = { tick: t.rideTick ?? s.spawnTick, own: t.seat === undefined, seats: new Set() };
      rides.set(t.ride, r);
      rideTicks.push(r.tick);
    }
    if (t.seat !== undefined) r.seats.add(t.seat);
    nextRide = Math.max(nextRide, t.ride + 1);
  }
  const gap = secondsToTicks(a.vehicleGapSeconds);
  const slot = earliest(from, [
    ...rideTicks.map((tick) => ({ tick, before: gap, after: gap })),
    ...sameClass,
  ]);

  if (how === 'seat') {
    // Fill a ride that's there by then before sending another, the earliest first.
    const step = secondsToTicks(a.disembarkSeconds);
    const open = [...rides]
      .filter(([, r]) => !r.own && r.tick <= slot)
      .sort(([p, x], [q, y]) => x.tick - y.tick || p - q);
    for (const [ride, r] of open) {
      for (let seat = 0; seat < a.seats; seat++) {
        const entryTick = r.tick + seat * step;
        if (r.seats.has(seat) || entryTick < from) continue;
        if (sameClass.some((x) => clashes(entryTick, x))) continue;
        return { entryTick, arrival: { spot: ride, ride, rideTick: r.tick, seat } };
      }
    }
  }
  return {
    entryTick: slot,
    arrival: {
      spot: nextRide,
      ride: nextRide,
      rideTick: slot,
      ...(how === 'seat' ? { seat: 0 } : {}),
    },
  };
}
