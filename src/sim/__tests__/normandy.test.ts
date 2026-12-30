/** "Normandy" ([D255]): Utah Beach. The map must hold together and play as the battle did. */
import { describe, expect, it } from 'vitest';
import { missionOrDefault } from '../../content/maps';
import { MISSION_NORMANDY as MAP, NORMANDY, NORMANDY_DOC } from '../../content/maps/normandy';
import { DEFAULT_TUNING } from '../../content/tuning';
import { meters } from '../../content/units';
import { validateBlock } from '../../gen/block';
import { planArrival } from '../../timeline/arrivals';
import type { SoldierRecord } from '../../contracts/mission';
import { damageObjective } from '../combat/damage';
import { blastCover, damageCover } from '../world/cover';
import { hashState } from '../core/hash';
import { IDLE_INPUT } from '../entities/soldier';
import type { World } from '../state';
import { createWorld, spawnSoldier, step } from '../sim';
import { arrivalPlacement } from '../world/spawn-points';
import { canArriveAs } from '../world/arrivals';
import { findPath, isWalkable } from '../world/nav';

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
/** Shoots one oil drum by the wall and waits for the bang. */
function blowHole(w: World) {
  damageCover(w, 'nor-drum-4-2', 500, 'rifle', 'S1');
  for (let i = 0; i < 30; i++) step(w, new Map());
}
const spread = (v: number[]) => Math.max(...v) - Math.min(...v);

describe('normandy', () => {
  it('is playable by id, validates, and its ground opens in the editor', () => {
    expect(missionOrDefault('normandy').id).toBe('normandy');
    expect(validateBlock(NORMANDY_DOC)).toEqual([]);
    expect(() => createWorld(MAP, T)).not.toThrow();
  });

  it('every enemy, spawn and flag stands on open ground you can reach from the beach', () => {
    const w = createWorld(MAP, T);
    for (const g of w.state.gates) g.open = true;
    blowHole(w);
    const from = spawn('green').position;
    const spots: [string, { x: number; y: number }][] = [
      ...MAP.squads!.flatMap((s) =>
        s.members.map((m, i): [string, typeof m.position] => [`${s.id}#${i}`, m.position]),
      ),
      ...MAP.spawnPoints.map((s): [string, typeof s.position] => [s.id, s.position]),
      ...MAP.capturePoints!.map((c): [string, typeof c.position] => [c.id, c.position]),
    ];
    const bad = spots.filter(([, p]) => {
      const end = findPath(w, from, p)?.at(-1);
      return !isWalkable(w, p) || !end || Math.hypot(end.x - p.x, end.y - p.y) > 24;
    });
    expect(bad.map(([id]) => id)).toEqual([]);
  });

  it('boats land along the whole beach, not in one place', () => {
    const x = landings('red', 48).map((p) => p.x);
    expect(spread(x)).toBeGreaterThan(1000);
    expect(Math.max(...x)).toBeLessThan(Math.min(...landings('green', 48).map((p) => p.x)));
  });

  it('paratroopers scatter over open fields: no roof, flag or enemy anywhere near', () => {
    const at = landings('drop', 60);
    expect(spread(at.map((p) => p.x))).toBeGreaterThan(meters(45));
    expect(spread(at.map((p) => p.y))).toBeGreaterThan(meters(45));
    const things = [
      ...MAP.capturePoints!.map((c) => c.position),
      ...MAP.squads!.flatMap((s) => [
        ...s.members.map((m) => m.position),
        ...(s.order.kind === 'patrol' ? s.order.route : []),
      ]),
      ...MAP.roofs!.map((r) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 })),
    ];
    const nearest = Math.min(
      ...at.flatMap((p) => things.map((q) => Math.hypot(p.x - q.x, p.y - q.y))),
    );
    expect(nearest).toBeGreaterThan(T.ai.sightRange);
  });

  it('keeps its fights apart: each strongpoint is out of sight and earshot of the next', () => {
    const middle = (id: string) => {
      const m = MAP.squads!.find((s) => s.id === `nor-sq-${id}`)!.members;
      return {
        x: m.reduce((n, p) => n + p.position.x, 0) / m.length,
        y: m.reduce((n, p) => n + p.position.y, 0) / m.length,
      };
    };
    const at = ['command', 'exit2', 'battery', 'town'].map(middle);
    for (const [i, a] of at.entries())
      for (const b of at.slice(i + 1))
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(meters(50));
  });

  it('has no turrets, and no way through the sea wall until you make one', () => {
    expect(MAP.turrets ?? []).toEqual([]);
    // Walks a soldier at the wall by the drums for two seconds: did it get past?
    const through = (blown: boolean) => {
      const w = createWorld(MAP, T);
      if (blown) blowHole(w);
      const id = spawnSoldier(w, 'green', { position: { x: 4420, y: NORMANDY.wallY + 60 } });
      const go = new Map([[id, { ...IDLE_INPUT, move: { x: 0, y: -1 } }]]);
      for (let i = 0; i < 60; i++) step(w, go);
      return w.state.soldiers.find((s) => s.id === id)!.y < NORMANDY.wallY;
    };
    expect(through(false)).toBe(false);
    expect(through(true)).toBe(true);
    const from = createWorld(MAP, T);
    expect(findPath(from, spawn('red').position, spawn('beachhead').position)).toBeNull();
  });

  it('the wall is mostly concrete; rockets get through its sandbag weak spots, not the rest', () => {
    const wall = MAP.cover!.filter((c) => /^nor-(seawall|weak)/.test(c.id));
    const metres = (material: string) =>
      wall.filter((c) => c.material === material).reduce((n, c) => n + c.rect.w, 0);
    expect(metres('halfWall')).toBeGreaterThan(2 * metres('sandbags'));
    // Rockets on one spot until it breaks (or a dozen don't do it).
    const rockets = (id: string) => {
      const w = createWorld(MAP, T);
      const { rect } = MAP.cover!.find((c) => c.id === id)!;
      const at = { x: rect.x + rect.w / 2, y: rect.y + rect.h };
      for (let n = 1; n <= 12; n++) {
        blastCover(w, at, T.rocket.blastRadius, T.rocket.hazardDamage, 'rocket', 'S1');
        if (w.state.coverDestroyed?.includes(id)) return n;
      }
      return Infinity;
    };
    expect(rockets('nor-weak-4300-1')).toBeLessThanOrEqual(3);
    expect(rockets('nor-seawall-1')).toBeGreaterThan(2 * rockets('nor-weak-4300-1'));
  });

  it('has a few mines on the sand, each by an obstacle, none where the boats land', () => {
    const mines = MAP.mines!.filter((m) => m.position.y > NORMANDY.wallY);
    expect(mines.length).toBeGreaterThan(8);
    expect(mines.length).toBeLessThan(25);
    for (const at of [...landings('red', 24), ...landings('green', 24)])
      for (const m of mines)
        expect(Math.hypot(at.x - m.position.x, at.y - m.position.y)).toBeGreaterThan(meters(4));
  });

  it('a boatload running up the sand is under fire, and mortared, within seconds', () => {
    const w = createWorld(MAP, T);
    const ids = landings('red', 6).map((position) => spawnSoldier(w, 'red', { position }));
    const run = new Map(
      ids.map((id) => [id, { ...IDLE_INPUT, move: { x: 0, y: -1 }, aim: -Math.PI / 2 }]),
    );
    let hitAt = -1;
    let mortared = false;
    for (let i = 0; i < 900 && !(mortared && hitAt >= 0); i++) {
      const hurt = step(w, run).some((e) => e.kind === 'damaged');
      if (hurt && hitAt < 0) hitAt = i / 60;
      mortared ||= w.state.grenades?.some((g) => g.mortar) ?? false;
    }
    expect(hitAt).toBeGreaterThan(0.3);
    expect(hitAt).toBeLessThan(6);
    expect(mortared).toBe(true);
  });

  it('taking the strongpoint opens both steel gates; tanks can come ashore there and only there', () => {
    const w = createWorld(MAP, T);
    expect(w.state.gates.map((g) => g.open)).toEqual([false, false]);
    w.state.capturePoints.find((c) => c.id === 'cp-wn5')!.stage = 'ours';
    step(w, new Map());
    expect(w.state.gates.map((g) => g.open)).toEqual([true, true]);
    expect(MAP.spawnPoints.filter((s) => canArriveAs(s, 'tank')).map((s) => s.id)).toEqual([
      'beachhead',
      'exit2',
    ]);
  });

  it('nothing on wheels or tracks lands on the beach ([D299])', () => {
    for (const s of MAP.spawnPoints.filter((p) => p.arrival?.kind === 'beach'))
      for (const role of ['sidecar', 'truck', 'tank'] as const)
        expect(canArriveAs(s, role), `${s.id} ${role}`).toBe(false);
  });

  it('is won by destroying every gun and holding Exit 2 and the town', () => {
    const w = createWorld(MAP, T);
    const killer = spawnSoldier(w, 'drop');
    for (const id of ['cp-exit2', 'cp-town']) {
      w.state.capturePoints.find((c) => c.id === id)!.stage = 'ours';
    }
    expect(w.state.objectives).toHaveLength(7);
    for (const [i, o] of w.state.objectives.entries()) {
      expect(w.state.missionComplete).toBeNull();
      damageObjective(w, i, o.hp, killer, 'grenade');
    }
    expect(w.state.missionComplete?.by).toBe(killer);
  });

  it('eight seconds of battle run the same twice', () => {
    const play = () => {
      const w = createWorld(MAP, T);
      for (const [n, p] of landings('green', 6).entries())
        spawnSoldier(w, 'green', { id: `S${n + 1}`, position: p });
      spawnSoldier(w, 'drop', { id: 'S7', position: landings('drop', 1)[0]! });
      for (let i = 0; i < 480; i++) step(w, new Map());
      return hashState(w.state);
    };
    expect(play()).toBe(play());
  }, 30_000);

  it('keeps its order of battle: sea, wall, floods, inland', () => {
    expect(NORMANDY.shoreY).toBeGreaterThan(NORMANDY.wallY);
    expect(NORMANDY.wallY).toBeGreaterThan(NORMANDY.floodY[1]);
    expect(NORMANDY.exitY).toBeLessThan(NORMANDY.floodY[0]);
    expect(NORMANDY.townY).toBeLessThan(NORMANDY.batteryY);
  });
});
