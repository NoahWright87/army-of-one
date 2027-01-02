/** A squad's `fireZone`: ground its machine guns keep under fire. */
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

  it('a heavy one shoots at whoever it sees, and sprays round where it lost them', () => {
    const m = map('gunner');
    m.mountedGuns = [{ id: 'mg', kind: 'hmg', position: { x: 1000, y: 426 }, facing: Math.PI / 2 }];
    m.squads![0]!.members[0]!.gun = 'mg';
    m.walls = [{ x: 200, y: 1600, w: 500, h: 40 }];
    const w = createWorld(m, { ...T, soldier: { ...T.soldier, maxHp: 1e6 } });
    const id = spawnSoldier(w, 'a', { position: { x: 1300, y: 400 + meters(31) } });
    const me = w.state.soldiers.find((s) => s.id === id)!;
    const gun = w.state.soldiers.find((s) => s.team === 'enemy')!;
    const at = Math.atan2(me.y - gun.y, me.x - gun.x);
    const off = (seconds: number) => {
      const out: number[] = [];
      for (let t = 0; t < seconds * 60; t++)
        for (const e of step(w, new Map()))
          if (e.kind === 'shotFired' && e.weapon === 'mg')
            out.push(Math.abs(wrapAngle(gun.facing - at)));
      return out;
    };
    const inSight = off(5);
    expect(inSight.length).toBeGreaterThan(15);
    expect(Math.max(...inSight.slice(10))).toBeLessThan(0.15);
    Object.assign(me, { x: 450, y: 1700 }); // behind the wall
    off(1); // until its next look round, it follows the jump
    const lost = off(8);
    expect(lost.length).toBeGreaterThan(15);
    expect(Math.max(...lost)).toBeLessThan(0.2); // still round the old spot
  });

  it('mortars do not shell at random: someone on their side has to see you', () => {
    expect(watch('mortar', far).fired).toBe(0);
    const spotted = (spotter: boolean) => {
      const m = map('mortar');
      const at = { x: 1000, y: 400 + meters(24) };
      if (spotter)
        m.squads!.push({
          id: 'lookout', // another squad altogether
          members: [{ role: 'rifleman', position: { x: 1300, y: at.y }, facing: Math.PI }],
          order: { kind: 'guard' },
          hold: true,
        });
      const w = createWorld(m, { ...T, soldier: { ...T.soldier, maxHp: 1e6 } });
      spawnSoldier(w, 'a', { position: at });
      let near = 0;
      for (let t = 0; t < 900; t++)
        for (const e of step(w, new Map()))
          if (e.kind === 'grenadeExploded' && e.mortar && Math.hypot(e.x - at.x, e.y - at.y) < 250)
            near++;
      return near;
    };
    expect(spotted(false)).toBe(0);
    expect(spotted(true)).toBeGreaterThan(0);
  });

  it('a machine gun placed looking away covers it all the same', () => {
    const w = createWorld(map('gunner', -Math.PI / 2), T);
    spawnSoldier(w, 'a', { position: far });
    let fired = 0;
    for (let t = 0; t < 600; t++)
      for (const e of step(w, new Map())) if (e.kind === 'shotFired') fired++;
    expect(fired).toBeGreaterThanOrEqual(2);
  });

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
