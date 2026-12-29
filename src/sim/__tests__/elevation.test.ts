/** High ground ([D292]): further sight and range, and less cover and hiding for whoever is below. */
import { describe, expect, it } from 'vitest';
import { DEFAULT_TUNING } from '../../content/tuning';
import { findMap } from '../../content/maps';
import { gunRange } from '../combat/guns';
import { castRay } from '../combat/shots';
import { getSoldier } from '../sim';
import { climbSpeed, heightAt, heightOver, heightShare } from '../world/elevation';
import { visibilityFrom, worldSight } from '../world/concealment';
import { arena, idle, run, soldierAt, world } from './helpers';

const T = DEFAULT_TUNING.elevation;
const hill = { rect: { x: 50, y: 300, w: 400, h: 400 } };
const top = { x: 250, y: 500 };

describe('high ground', () => {
  it('a hill rises from its edge to a flat top; raised ground is high to its edge', () => {
    const map = { hills: [hill], raisedGround: [{ x: 600, y: 300, w: 100, h: 100 }] };
    expect(heightAt(map, T, { x: 40, y: 500 })).toBe(0);
    const side = heightAt(map, T, { x: 50 + T.slope / 2, y: 500 });
    expect(side).toBeCloseTo(T.hill / 2);
    expect(heightAt(map, T, top)).toBe(T.hill);
    expect(heightShare(map, T, { x: 601, y: 301 })).toBe(1);
    expect(heightOver(map, T, top, { x: 800, y: 800 })).toBe(1);
    expect(heightOver(map, T, { x: 800, y: 800 }, top)).toBe(0); // none for the one below
  });

  it('you walk up it from any side, and guns reach further from the top, whoever you are', () => {
    const w = world(arena({ hills: [hill] }), { ai: { enabled: false } });
    const id = soldierAt(w, { x: 480, y: 500 });
    const s = getSoldier(w, id)!;
    const below = gunRange(w, 'rifle', s, Math.PI, s);
    run(w, 90, { [id]: { ...idle(Math.PI), move: { x: -1, y: 0 } } });
    expect(heightShare(w.map, T, s)).toBe(1);
    expect(gunRange(w, 'rifle', s, Math.PI, s)).toBeCloseTo(below * T.range);
  });

  it('cover below stops fewer shots; the same cover stops as much as ever uphill', () => {
    const stopped = (from: { x: number; y: number }, hills: boolean) => {
      const w = world(
        arena({
          ...(hills ? { hills: [hill] } : {}),
          cover: [{ id: 'c', material: 'sandbags', rect: { x: 620, y: 440, w: 20, h: 120 } }],
        }),
      );
      const foe = soldierAt(w, { x: 680, y: 500 }, { team: 'enemy' });
      let n = 0;
      for (let i = 0; i < 300; i++) {
        const hit = castRay(w, from, 0, 700, 'player', { coverKey: `t@${i}` });
        if (hit.target?.kind !== 'soldier' || hit.target.id !== foe) n++;
      }
      return n / 300;
    };
    const flat = stopped(top, false);
    expect(flat).toBeGreaterThan(0.2);
    expect(stopped(top, true)).toBeLessThan(flat * 0.6);
  });

  it('bushes and smoke hide less from above', () => {
    const w = world(
      arena({
        hills: [hill],
        concealment: [{ id: 'b', kind: 'bush', rect: { x: 600, y: 440, w: 120, h: 120 } }],
      }),
    );
    const foe = { x: 660, y: 500 };
    const see = (from: { x: number; y: number }) =>
      visibilityFrom(from, foe, 0.3, w.map.concealment, [], worldSight(w.tuning), {
        map: w.map,
        tick: 0,
      });
    expect(see(top)).toBeGreaterThan(see({ x: 500, y: 500 }));
  });

  it('the sniper range has a hill to stand on and foes to shoot', () => {
    const map = findMap('sniper-range')!;
    const w = world(map);
    expect(map.hills).toHaveLength(1);
    expect(w.state.soldiers.filter((s) => s.team === 'enemy')).toHaveLength(4);
  });

  it('slows you up the slope, less at a slant, not along it, down it or on top ([D297])', () => {
    const map = { hills: [hill] };
    const side = { x: 50 + T.slope / 2, y: 500 };
    const at = (p: { x: number; y: number }, x: number, y: number) =>
      climbSpeed(map, T, p, { x, y });
    expect(at(side, 1, 0)).toBeCloseTo(T.uphillSpeed);
    expect(at(side, 1, 1)).toBeGreaterThan(T.uphillSpeed);
    expect(at(side, 1, 1)).toBeLessThan(1);
    expect(at(side, 0, 1)).toBe(1);
    expect(at(side, -1, 0)).toBe(1);
    expect(at(top, 1, 0)).toBe(1);
    // Towers are climbed by ladder, not walked up.
    expect(climbSpeed({}, T, side, { x: 1, y: 0 })).toBe(1);
    const walk = (roleId: string, hills: (typeof hill)[]) => {
      const w = world(arena({ hills }), { ai: { enabled: false } });
      const s = getSoldier(w, soldierAt(w, { x: 480, y: 500 }, { roleId: roleId as never }))!;
      s.facing = Math.PI;
      let n = 0;
      while (s.x > 330 && n++ < 1000)
        run(w, 1, { [s.id]: { ...idle(Math.PI), move: { x: -1, y: 0 } } });
      return n;
    };
    for (const role of ['rifleman', 'truck'])
      expect(walk(role, [hill])).toBeGreaterThan(walk(role, []) * 1.3);
  });
});
