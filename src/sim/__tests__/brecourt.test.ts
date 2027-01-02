/** Brécourt Manor: the map must hold together and play as the battle did. */
import { describe, expect, it } from 'vitest';
import type { SoldierRecord } from '../../contracts/mission';
import { missionOrDefault } from '../../content/maps';
import { BRECOURT_DOC, MISSION_BRECOURT as MAP } from '../../content/maps/brecourt';
import { DEFAULT_TUNING } from '../../content/tuning';
import { meters } from '../../content/units';
import { validateBlock } from '../../gen/block';
import { planArrival } from '../../timeline/arrivals';
import { damageObjective } from '../combat/damage';
import { hashState } from '../core/hash';
import { IDLE_INPUT } from '../entities/soldier';
import { createWorld, spawnSoldier, step } from '../sim';
import { canArriveAs } from '../world/arrivals';
import { findPath, isWalkable } from '../world/nav';
import { arrivalPlacement } from '../world/spawn-points';

const T = DEFAULT_TUNING;
const spawn = (id: string) => MAP.spawnPoints.find((s) => s.id === id)!;

/** The spots `n` soldiers deployed one after another at `id` come down on. */
function landings(id: string, n: number) {
  const w = createWorld(MAP, T);
  const here: SoldierRecord[] = [];
  return Array.from({ length: n }, (_, i) => {
    const plan = planArrival(spawn(id), 0, here, 120)!;
    here.push({
      id: `S${i + 1}`,
      ordinal: i + 1,
      spawnPointId: id,
      spawnTick: plan.entryTick,
      arrival: plan.arrival,
      segments: [],
    });
    return arrivalPlacement(w, id, plan.arrival, 'rifleman').position!;
  });
}

describe('brecourt manor', () => {
  it('is playable by id, validates, and its ground opens in the editor', () => {
    expect(missionOrDefault('brecourt').id).toBe('brecourt');
    expect(validateBlock(BRECOURT_DOC)).toEqual([]);
    expect(() => createWorld(MAP, T)).not.toThrow();
    expect(MAP.turrets ?? []).toEqual([]);
  });

  it('every enemy, waypoint, spawn and flag is on open ground you can reach', () => {
    const w = createWorld(MAP, T);
    const spots: [string, { x: number; y: number }][] = [
      ...MAP.squads!.flatMap((s) =>
        [...s.members.map((m) => m.position), ...('route' in s.order ? s.order.route : [])].map(
          (p, i): [string, typeof p] => [`${s.id}#${i}`, p],
        ),
      ),
      ...MAP.spawnPoints.map((s): [string, typeof s.position] => [s.id, s.position]),
      ...MAP.capturePoints!.map((c): [string, typeof c.position] => [c.id, c.position]),
    ];
    const bad = spots.filter(([, p]) => {
      const end = findPath(w, spawn('orchard').position, p)?.at(-1);
      return !isWalkable(w, p) || !end || Math.hypot(end.x - p.x, end.y - p.y) > 24;
    });
    expect(bad.map(([id]) => id)).toEqual([]);
  });

  it('you land on open ground, close to the fight but not on top of anyone', () => {
    const w = createWorld(MAP, T);
    const foes = MAP.squads!.flatMap((s) => [
      ...s.members.map((m) => m.position),
      ...('route' in s.order ? s.order.route : []),
    ]);
    for (const id of ['orchard', 'west'])
      for (const p of landings(id, 40)) {
        expect(isWalkable(w, p), id).toBe(true);
        const near = Math.min(...foes.map((f) => Math.hypot(f.x - p.x, f.y - p.y)));
        expect(near, id).toBeGreaterThan(meters(9));
        expect(near, id).toBeLessThan(meters(32));
      }
  });

  it('nothing on wheels or tracks comes', () => {
    for (const s of MAP.spawnPoints.filter((p) => p.kind === 'initial'))
      expect(canArriveAs(s, 'rifleman')).toBe(true);
    expect(MAP.roles!.length).toBeGreaterThan(0);
    expect(MAP.roles!.every((r) => !/tank|truck|sidecar/.test(r))).toBe(true);
  });

  it.each([
    ['behind the guns', 40],
    ['in front of them', 20],
  ])('walking up the field %s gets you shot within seconds', (_, col) => {
    const w = createWorld(MAP, T);
    const id = spawnSoldier(w, 'orchard', { position: { x: col * 64, y: 65 * 64 } });
    const run = new Map([[id, { ...IDLE_INPUT, move: { x: 0, y: -1 }, aim: -Math.PI / 2 }]]);
    let hitAt = -1;
    for (let i = 0; i < 600 && hitAt < 0; i++)
      if (step(w, run).some((e) => e.kind === 'damaged' && e.target === id)) hitAt = i / 60;
    expect(hitAt).toBeGreaterThan(0.3);
    expect(hitAt).toBeLessThan(8);
  });

  it('holding the first gun brings Dog Company; wrecking the second wakes the manor', () => {
    const w = createWorld(MAP, T);
    const killer = spawnSoldier(w, 'orchard');
    expect(spawn('dog').capturePointId).toBe('cp-first-gun');
    const before = w.state.soldiers.length;
    damageObjective(w, 0, 999, killer, 'grenade');
    step(w, new Map());
    expect(w.state.soldiers.length).toBe(before);
    damageObjective(w, 1, 999, killer, 'grenade');
    step(w, new Map());
    expect(w.state.soldiers.length).toBe(before + 4);
  });

  it('is won by wrecking all four guns, and nothing else is needed', () => {
    const w = createWorld(MAP, T);
    const killer = spawnSoldier(w, 'orchard');
    expect(w.state.objectives).toHaveLength(4);
    for (const [i, o] of w.state.objectives.entries()) {
      expect(w.state.missionComplete).toBeNull();
      damageObjective(w, i, o.hp, killer, 'grenade');
    }
    expect(w.state.missionComplete?.by).toBe(killer);
  });

  it('ten seconds of battle run the same twice', () => {
    const play = () => {
      const w = createWorld(MAP, T);
      for (const [n, p] of landings('orchard', 5).entries())
        spawnSoldier(w, 'orchard', { id: `S${n + 1}`, position: p });
      const go = new Map(
        [1, 2, 3, 4, 5].map((n) => [`S${n}`, { ...IDLE_INPUT, move: { x: 0, y: -1 } }]),
      );
      for (let i = 0; i < 600; i++) step(w, go);
      return hashState(w.state);
    };
    expect(play()).toBe(play());
  }, 30_000);
});
