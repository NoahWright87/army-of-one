/**
 * (PHASE25, [D211], [D212]) When and how the next reinforcement arrives at a spawn point, given
 * who already did. Recorded soldiers never move ([D211]: echoes are fixed): a new one takes a free
 * seat on an earlier ride, front to back, or the next vehicle slot, or the next spawn slot.
 */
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

interface Ride {
  tick: Tick;
  own: boolean;
  /** Seats taken (they fill front to back, so the next seat is this). */
  taken: number;
}

/**
 * The next arrival at `sp` for `roleId`, or null if that role can't arrive there ([D212]: no
 * vehicles by parachute, no Tank by boat). `openTick`: when the point opens (after any staging);
 * only soldiers who arrived from then on count. `intervalTicks`: the mission's spawn gap.
 */
export function planArrival(
  sp: SpawnPointDef,
  openTick: Tick,
  soldiers: readonly SoldierRecord[],
  intervalTicks: Tick,
  roleId?: RoleId,
): ArrivalPlan | null {
  if (!canArriveAs(sp, roleId)) return null;
  const a = arrivalOf(sp);
  const here = soldiers
    .filter((s) => s.spawnPointId === sp.id && s.spawnTick >= openTick)
    .sort((p, q) => p.spawnTick - q.spawnTick || compareIds(p.id, q.id));
  const how = ridesAs(sp, roleId);

  if (how === 'none') {
    const gap = a.intervalSeconds !== undefined ? secondsToTicks(a.intervalSeconds) : intervalTicks;
    let last = -Infinity;
    for (const s of here) last = Math.max(last, s.spawnTick);
    const entryTick = Math.max(openTick + here.length * gap, last + gap);
    return { entryTick, arrival: { spot: here.length } };
  }

  // Rides so far, by number. A soldier recorded without a ticket (an older save) had a ride
  // of their own at their spawn tick.
  const rides = new Map<number, Ride>();
  let lastRideTick = -Infinity;
  let nextRide = 0;
  for (const s of here) {
    const t = s.arrival;
    if (t?.ride === undefined) {
      lastRideTick = Math.max(lastRideTick, s.spawnTick);
      continue;
    }
    const tick = t.rideTick ?? s.spawnTick;
    const r = rides.get(t.ride) ?? { tick, own: t.seat === undefined, taken: 0 };
    if (t.seat !== undefined) r.taken = Math.max(r.taken, t.seat + 1);
    rides.set(t.ride, r);
    lastRideTick = Math.max(lastRideTick, tick);
    nextRide = Math.max(nextRide, t.ride + 1);
  }
  nextRide = Math.max(nextRide, here.filter((s) => s.arrival?.ride === undefined).length);

  if (how === 'seat') {
    // The earliest ride that still has a seat.
    let best: { ride: number; r: Ride } | null = null;
    for (const [ride, r] of rides) {
      if (r.own || r.taken >= a.seats) continue;
      if (!best || r.tick < best.r.tick || (r.tick === best.r.tick && ride < best.ride))
        best = { ride, r };
    }
    if (best) {
      const seat = best.r.taken;
      return {
        entryTick: best.r.tick + seat * secondsToTicks(a.disembarkSeconds),
        arrival: { spot: best.ride, ride: best.ride, rideTick: best.r.tick, seat },
      };
    }
  }
  const slot = Math.max(openTick, lastRideTick + secondsToTicks(a.vehicleGapSeconds));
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
