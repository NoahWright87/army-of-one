/**
 * (PHASE25) Arrivals from saved soldier records, for views that play a finished run (the replay):
 * who comes in where and when, on which truck or boat. Mirrors the echo controller's
 * `pendingArrivals()` and `rides()`, but for every soldier, whatever happened to them.
 */
import type { SoldierRecord } from '../contracts/mission';
import type { MapDef } from '../sim/world/map';
import { arrivalOf } from '../sim/world/arrivals';
import type { RideView } from './run-in';

export interface RecordedArrival {
  id: string;
  spawnPointId: string;
  spawnTick: number;
  roleId?: SoldierRecord['roleId'];
  arrival?: SoldierRecord['arrival'];
  /** Where their recording starts (their arrival spot). */
  position?: { x: number; y: number };
}

export function recordedArrivals(soldiers: readonly SoldierRecord[]): {
  pending: RecordedArrival[];
  rides: RideView[];
} {
  const pending: RecordedArrival[] = [];
  const rides = new Map<string, RideView>();
  for (const s of soldiers) {
    const w = s.segments[0]?.waypoints[0];
    pending.push({
      id: s.id,
      spawnPointId: s.spawnPointId,
      spawnTick: s.spawnTick,
      ...(s.roleId ? { roleId: s.roleId } : {}),
      ...(s.arrival && w ? { arrival: s.arrival, position: { x: w.x, y: w.y } } : {}),
    });
    const t = s.arrival;
    if (t?.ride === undefined) continue;
    const key = `${s.spawnPointId}:${t.ride}`;
    if (rides.has(key)) continue;
    rides.set(key, {
      spawnPointId: s.spawnPointId,
      ride: t.ride,
      rideTick: t.rideTick ?? s.spawnTick,
      ...(t.seat === undefined && s.roleId ? { vehicleRoleId: s.roleId } : {}),
    });
  }
  return { pending, rides: [...rides.values()] };
}

/** ([D257]) The rides that stay on the battlefield (gliders), for looking back at a run. */
export function ridesThatStay(map: MapDef, soldiers: readonly SoldierRecord[]): RideView[] {
  const stay = new Set(
    map.spawnPoints.filter((sp) => arrivalOf(sp).kind === 'glider').map((sp) => sp.id),
  );
  if (!stay.size) return [];
  return recordedArrivals(soldiers).rides.filter((r) => stay.has(r.spawnPointId));
}
