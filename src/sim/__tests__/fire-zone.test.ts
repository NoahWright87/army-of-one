/** ([D256]) A squad's `fireZone`: ground its machine guns and mortars keep under fire. */
import { describe, expect, it } from 'vitest';
import { DEFAULT_TUNING as T } from '../../content/tuning';
import { meters } from '../../content/units';
import type { RoleId } from '../../contracts/mission';
import { wrapAngle } from '../core/vec';
import { createWorld, spawnSoldier, step } from '../sim';
import type { MapDef } from '../world/map';

const ZONE = { x: 0, y: 800, w: 2000, h: 1600 };
const map = (role: RoleId, facing = Math.PI / 2): MapDef => ({
  id: 'zone',
  nameKey: 'map.breach.name',
  width: 2000,
  height: 2600,
  walls: [],
  water: [],
  spawnPoints: [
    { id: 'a', nameKey: 'spawn.start', position: { x: 1000, y: 2500 }, facing: 0, kind: 'initial' },
  ],
  squads: [
    {
      id: 'guns',
      members: [{ role, position: { x: 1000, y: 400 }, facing }],
      order: { kind: 'guard' },
      hold: true,
      fireZone: ZONE,
    },
  ],
});

/** One of ours stands at `at` for ten seconds: what the enemy did about it. */
function watch(role: RoleId, at: { x: number; y: number }) {
  const w = createWorld(map(role), T);
  spawnSoldier(w, 'a', { position: at });
  const gun = w.state.soldiers.find((s) => s.team === 'enemy')!;
  const aims: number[] = [];
  let fired = 0;
  let hash = '';
  for (let t = 0; t < 600; t++) {
    for (const e of step(w, new Map())) {
      if (e.kind === 'shotFired' && e.weapon === 'mg') {
        fired++;
        aims.push(gun.facing);
      }
      if (e.kind === 'grenadeThrown') fired++;
    }
    if (t % 60 === 0) hash += `${gun.facing.toFixed(6)},`;
  }
  return { fired, aims, hash, spread: Math.max(...aims) - Math.min(...aims) };
}

describe('fire zones', () => {
  const far = { x: 300, y: 2300 }; // on the ground they watch, well out of sight

  it('a machine gun sweeps the ground from side to side while someone is on it', () => {
    const seen = watch('gunner', far);
    expect(seen.fired).toBeGreaterThan(40);
    expect(seen.spread).toBeGreaterThan(0.8);
    expect(watch('gunner', far).hash).toBe(seen.hash);
  });

  it('mortars shell it too', () => {
    expect(watch('mortar', far).fired).toBeGreaterThanOrEqual(2);
  });

  it.each(['gunner', 'mortar'] as const)(
    'a %s placed looking away covers it all the same',
    (role) => {
      const w = createWorld(map(role, -Math.PI / 2), T);
      spawnSoldier(w, 'a', { position: far });
      let fired = 0;
      for (let t = 0; t < 600; t++)
        for (const e of step(w, new Map()))
          if (e.kind === 'shotFired' || e.kind === 'grenadeThrown') fired++;
      expect(fired).toBeGreaterThanOrEqual(2);
    },
  );

  it('nobody there: silence', () => {
    expect(watch('gunner', { x: 1000, y: 2500 }).fired).toBe(0);
    expect(watch('mortar', { x: 1000, y: 2500 }).fired).toBe(0);
  });

  it('someone in sight takes the gun off everybody else: one soldier can be the distraction', () => {
    const bait = { x: 1000 + meters(6), y: 400 + meters(8) };
    const w = createWorld(map('gunner'), { ...T, soldier: { ...T.soldier, maxHp: 1e6 } });
    spawnSoldier(w, 'a', { position: bait });
    spawnSoldier(w, 'a', { position: far });
    const gun = w.state.soldiers.find((s) => s.team === 'enemy')!;
    const want = Math.atan2(bait.y - gun.y, bait.x - gun.x);
    let shots = 0;
    for (let t = 0; t < 600; t++) {
      for (const e of step(w, new Map())) {
        if (t < 180 || e.kind !== 'shotFired' || e.weapon !== 'mg') continue;
        shots++;
        expect(Math.abs(wrapAngle(gun.facing - want))).toBeLessThan(0.3);
      }
    }
    expect(shots).toBeGreaterThan(20);
  });
});
