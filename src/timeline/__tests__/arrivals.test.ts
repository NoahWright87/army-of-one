import { describe, expect, it } from 'vitest';

import type { RoleId, SoldierRecord } from '../../contracts/mission';
import { secondsToTicks } from '../../sim/core/time';
import { arrivalSpot, canArriveAs, spreadIndex } from '../../sim/world/arrivals';
import type { ArrivalKind, SpawnPointDef } from '../../sim/world/map';
import { planArrival } from '../arrivals';

const sp = (kind: ArrivalKind, width?: number): SpawnPointDef => ({
  id: 'p',
  nameKey: 'p',
  position: { x: 1000, y: 1000 },
  facing: -Math.PI / 2,
  kind: 'initial',
  arrival: {
    kind,
    path: [{ x: 1000, y: 1600 }],
    vehicleGapSeconds: 2,
    disembarkSeconds: 0.5,
    ...(width !== undefined ? { width } : {}),
  },
});

const INTERVAL = secondsToTicks(2);

/** Deploys `roles` one after another, each fitting around the ones before ([D211]). */
function deployAll(point: SpawnPointDef, roles: RoleId[]): SoldierRecord[] {
  const out: SoldierRecord[] = [];
  roles.forEach((roleId, i) => {
    const plan = planArrival(point, 0, out, INTERVAL, roleId);
    if (!plan) throw new Error(`${roleId} can't arrive`);
    out.push({
      id: `S${i + 1}`,
      ordinal: i + 1,
      spawnPointId: point.id,
      spawnTick: plan.entryTick,
      roleId,
      arrival: plan.arrival,
      segments: [],
    });
  });
  return out;
}

describe('arrival schedule ([D211])', () => {
  it("the owner's example: tank, soldier, soldier, sidecar, soldier", () => {
    const r = deployAll(sp('road'), ['tank', 'rifleman', 'rifleman', 'sidecar', 'rifleman']);
    expect(r.map((s) => s.spawnTick / 60)).toEqual([0, 2, 2.5, 4, 3]);
    // The three soldiers share one truck, front to back.
    expect(r.filter((s) => s.roleId === 'rifleman').map((s) => s.arrival)).toEqual([
      { spot: 1, ride: 1, rideTick: 120, seat: 0 },
      { spot: 1, ride: 1, rideTick: 120, seat: 1 },
      { spot: 1, ride: 1, rideTick: 120, seat: 2 },
    ]);
  });

  it('a full truck sends the next soldier on a new one at the next vehicle slot', () => {
    const r = deployAll(sp('road'), Array<RoleId>(5).fill('rifleman'));
    expect(r.map((s) => s.spawnTick / 60)).toEqual([0, 0.5, 1, 1.5, 2]);
    expect(r[4]!.arrival).toEqual({ spot: 1, ride: 1, rideTick: 120, seat: 0 });
  });

  it('boats seat six; a vehicle takes a boat to itself; no tank by boat ([D212])', () => {
    const beach = sp('beach');
    const r = deployAll(beach, [...Array<RoleId>(6).fill('rifleman'), 'truck', 'rifleman']);
    expect(r.slice(0, 6).every((s) => s.arrival?.ride === 0)).toBe(true);
    expect(r[6]!.arrival).toEqual({ spot: 1, ride: 1, rideTick: 120 });
    expect(r[7]!.arrival).toMatchObject({ ride: 2, rideTick: 240, seat: 0 });
    expect(canArriveAs(beach, 'tank')).toBe(false);
    expect(canArriveAs(beach, 'sidecar')).toBe(true);
  });

  it('parachutes take infantry only, at the spawn gap ([D212])', () => {
    const drop = sp('parachute');
    expect(planArrival(drop, 0, [], INTERVAL, 'tank')).toBeNull();
    expect(planArrival(drop, 0, [], INTERVAL, 'sidecar')).toBeNull();
    const r = deployAll(drop, ['rifleman', 'sniper', 'rifleman']);
    expect(r.map((s) => s.spawnTick)).toEqual([0, INTERVAL, 2 * INTERVAL]);
    expect(r.map((s) => s.arrival)).toEqual([{ spot: 0 }, { spot: 1 }, { spot: 2 }]);
  });

  it('echoes never move: a new soldier fits around them', () => {
    const point = sp('road');
    const before = deployAll(point, ['rifleman', 'tank']);
    const plan = planArrival(point, 0, before, INTERVAL, 'rifleman')!;
    expect(plan.entryTick).toBe(30); // seat 1 of the first truck
    expect(before.map((s) => s.spawnTick)).toEqual([0, 120]);
  });
});

describe('spread spots ([D213], [D214])', () => {
  it('jumps back and forth, using every place once per round', () => {
    const order = Array.from({ length: 10 }, (_, k) => spreadIndex(k, 10));
    expect(order).toEqual([0, 7, 4, 1, 8, 5, 2, 9, 6, 3]);
    for (const n of [1, 2, 3, 5, 7, 12]) {
      const seen = new Set(Array.from({ length: n }, (_, k) => spreadIndex(k, n)));
      expect(seen.size).toBe(n);
    }
  });

  it('parachutists land apart inside the circle', () => {
    const drop = sp('parachute', 200);
    const spots = Array.from({ length: 8 }, (_, k) => arrivalSpot(drop, { spot: k }).pos);
    for (const p of spots) expect(Math.hypot(p.x - 1000, p.y - 1000)).toBeLessThanOrEqual(200);
    for (let i = 1; i < spots.length; i++) {
      const d = Math.hypot(spots[i]!.x - spots[i - 1]!.x, spots[i]!.y - spots[i - 1]!.y);
      expect(d).toBeGreaterThan(40);
    }
  });

  it('boats land along the beach, each ride in its own place', () => {
    const beach = sp('beach', 1500);
    const xs = [0, 1, 2, 3].map(
      (ride) => arrivalSpot(beach, { spot: ride, ride, seat: 0 }, 'rifleman').pos.x,
    );
    expect(new Set(xs).size).toBe(4);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(300);
  });
});
