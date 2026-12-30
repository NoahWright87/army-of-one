/** "Omaha Beach" ([D270]): the map must hold together and play as the landing did. */
import { describe, expect, it } from 'vitest';
import { missionOrDefault } from '../../content/maps';
import { MISSION_OMAHA as MAP, OMAHA, OMAHA_DOC } from '../../content/maps/omaha';
import { DEFAULT_TUNING } from '../../content/tuning';
import { meters } from '../../content/units';
import type { SoldierRecord } from '../../contracts/mission';
import { validateBlock } from '../../gen/block';
import { planArrival } from '../../timeline/arrivals';
import { damageObjective } from '../combat/damage';
import { hashState } from '../core/hash';
import { IDLE_INPUT } from '../entities/soldier';
import { createWorld, spawnSoldier, step } from '../sim';
import type { World } from '../state';
import { canArriveAs } from '../world/arrivals';
import { damageCover } from '../world/cover';
import { findPath, isWalkable } from '../world/nav';
import { arrivalPlacement } from '../world/spawn-points';

const T = DEFAULT_TUNING;
const CHARGES = [1, 2, 3, 4, 5, 6];
const spawn = (id: string) => MAP.spawnPoints.find((s) => s.id === id)!;
const charge = (i: number) => MAP.cover!.find((c) => c.id === `oma-charge-${i}`)!.rect;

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
/** Three rifle hits on a charge, and a second for the bang. */
function blow(w: World, i: number) {
  damageCover(w, `oma-charge-${i}`, 90, 'rifle', 'S1');
  for (let t = 0; t < 30; t++) step(w, new Map());
}

describe('omaha', () => {
  it('is playable by id, validates, and its ground opens in the editor', () => {
    expect(missionOrDefault('omaha').id).toBe('omaha');
    expect(validateBlock(OMAHA_DOC)).toEqual([]);
    expect(() => createWorld(MAP, T)).not.toThrow();
    expect(MAP.turrets ?? []).toEqual([]);
  });

  it('every enemy, spawn, flag and gun can be reached through one hole in the wire', () => {
    const w = createWorld(MAP, T);
    blow(w, 2);
    const from = spawn('white').position;
    const spots: [string, { x: number; y: number }, number][] = [
      ...MAP.squads!.flatMap((s) =>
        s.members.map((m, i): [string, typeof m.position, number] => [
          `${s.id}#${i}`,
          m.position,
          24,
        ]),
      ),
      ...MAP.spawnPoints.map((s): [string, typeof s.position, number] => [s.id, s.position, 24]),
      ...MAP.capturePoints!.map((c): [string, typeof c.position, number] => [c.id, c.position, 24]),
    ];
    const bad = spots.filter(([, p, near]) => {
      const end = findPath(w, from, p)?.at(-1);
      return !isWalkable(w, p) || !end || Math.hypot(end.x - p.x, end.y - p.y) > near;
    });
    expect(bad.map(([id]) => id)).toEqual([]);
  });

  it('nothing gets off the sand until a charge goes off; every charge opens a way', () => {
    const inland = { x: spawn('white').position.x, y: 105 * 64 };
    expect(findPath(createWorld(MAP, T), spawn('white').position, inland)).toBeNull();
    for (const i of CHARGES) {
      const w = createWorld(MAP, T);
      blow(w, i);
      expect(findPath(w, spawn('white').position, inland), `charge ${i}`).not.toBeNull();
      // Straight on, by holding one key: no wire left to snag on.
      const { x, w: cw } = charge(i);
      const id = spawnSoldier(w, 'white', { position: { x: x + cw / 2, y: OMAHA.shingleY + 120 } });
      const go = new Map([[id, { ...IDLE_INPUT, move: { x: 0, y: -1 } }]]);
      const start = w.state.soldiers.find((s) => s.id === id)!;
      let past = false;
      for (let t = 0; t < 240 && start.alive && !past; t++) {
        step(w, go);
        past = w.state.soldiers.find((s) => s.id === id)!.y < OMAHA.wireY - 20;
      }
      expect(past || !w.state.soldiers.find((s) => s.id === id)!.alive, `charge ${i}`).toBe(true);
    }
  });

  it('someone who only runs forward and shoots gets off the sand, and up the bluff from the first boats', () => {
    for (const [id, boats] of [
      ['white', [0, 6]],
      ['green', [0, 6]],
    ] as const)
      for (const n of boats) {
        const w = createWorld({ ...MAP, squads: [], triggers: [] }, T);
        const s = spawnSoldier(w, id, { position: landings(id, 7)[n]! });
        const input = { ...IDLE_INPUT, move: { x: 0, y: -1 }, aim: -Math.PI / 2, fire: true };
        const me = () => w.state.soldiers.find((q) => q.id === s)!;
        const goal = id === 'white' || n === 0 ? OMAHA.crestY - 64 : OMAHA.wireY - 60;
        for (let t = 0; t < 40 * 60 && me().y > goal; t++) step(w, new Map([[s, input]]));
        expect(me().alive, `${id} boat ${n}`).toBe(true);
        expect(me().y, `${id} boat ${n}`).toBeLessThanOrEqual(goal);
      }
  });

  it('boats land along the beach, clear of the wrecks, and the two beaches do not mix', () => {
    const white = landings('white', 48);
    const green = landings('green', 48);
    expect(Math.max(...white.map((p) => p.x))).toBeLessThan(Math.min(...green.map((p) => p.x)));
    expect(Math.max(...white.map((p) => p.x)) - Math.min(...white.map((p) => p.x))).toBeGreaterThan(
      1000,
    );
    const w = createWorld(MAP, T);
    for (const p of [...white, ...green]) expect(isWalkable(w, p)).toBe(true);
  });

  it('a boatload running up either beach is under fire, and mortared, within seconds', () => {
    for (const id of ['white', 'green']) {
      const w = createWorld(MAP, T);
      const ids = landings(id, 6).map((position) => spawnSoldier(w, id, { position }));
      const run = new Map(
        ids.map((s) => [s, { ...IDLE_INPUT, move: { x: 0, y: -1 }, aim: -Math.PI / 2 }]),
      );
      let hitAt = -1;
      let mortared = false;
      for (let i = 0; i < 900 && !(mortared && hitAt >= 0); i++) {
        const hurt = step(w, run).some((e) => e.kind === 'damaged');
        if (hurt && hitAt < 0) hitAt = i / 60;
        mortared ||= w.state.grenades?.some((g) => g.mortar) ?? false;
      }
      expect(hitAt, id).toBeGreaterThan(0.3);
      expect(hitAt, id).toBeLessThan(7);
      expect(mortared, id).toBe(true);
    }
  });

  /** Stays at `p` for `seconds`: when it was hit and died, and the shells that came down. */
  function stay(
    p: { x: number; y: number },
    seconds: number,
    maxHp = T.soldier.maxHp,
    enough = Infinity,
  ) {
    const guns = MAP.squads!.filter((q) => q.id === 'oma-sq-guns' || q.reserve);
    const w = createWorld(
      { ...MAP, squads: guns },
      { ...T, soldier: { ...T.soldier, maxHp, regen: { ...T.soldier.regen, perSecond: 0 } } },
    );
    const id = spawnSoldier(w, 'white', { position: p });
    const me = () => w.state.soldiers.find((s) => s.id === id)!;
    let hitAt = -1;
    let shells = 0;
    let near = 0;
    let t = 0;
    for (; t < seconds * 60 && me().alive; t++) {
      if (t > enough * 60 && (hitAt >= 0 || near > 0)) break; // seen what it came for
      for (const e of step(w, new Map())) {
        if (e.kind === 'damaged' && e.target === id && hitAt < 0) hitAt = t / 60;
        if (e.kind !== 'grenadeExploded' || !e.mortar) continue;
        shells++;
        if (Math.hypot(e.x - p.x, e.y - p.y) < meters(6)) near++;
      }
    }
    return { alive: me().alive, seconds: t / 60, hitAt, shells, near };
  }

  it.each(['white', 'green'])(
    '%s: a moment to get off the boat, then every boat is under aimed fire ([D300])',
    (id) => {
      for (const [n, p] of landings(id, 36).entries()) {
        if (n % 6) continue; // one man a boat
        const r = stay(p, 14, undefined, 5);
        expect(r.seconds, `boat ${n / 6}`).toBeGreaterThan(5);
        expect(r.hitAt >= 0 || r.near > 0, `boat ${n / 6}`).toBe(true);
      }
    },
    60_000,
  );

  it('shells fall round whoever the machine guns see, seldom on them', () => {
    const r = stay(landings('white', 1)[0]!, 25, 1e6);
    expect(r.shells).toBeGreaterThan(5);
    expect(r.near / r.shells).toBeGreaterThan(0.6);
  }, 30_000);

  it.each([20, 22, 41, 60])(
    'mortars leave you alone in the first trench (%s)',
    (col) => {
      expect(stay({ x: (col + 0.5) * 64, y: 116.5 * 64 }, 8, 1e6).shells).toBe(0);
    },
    30_000,
  );

  it('running for the stones is a gamble, not a stroll', () => {
    const go = { ...IDLE_INPUT, move: { x: 0, y: -1 }, aim: -Math.PI / 2, sprint: true };
    let made = 0;
    let hurt = 0;
    for (const id of ['white', 'green']) {
      const w = createWorld(MAP, T);
      const ids = landings(id, 12).map((position) => spawnSoldier(w, id, { position }));
      const run = new Map(ids.map((s) => [s, go]));
      const home = new Set<string>();
      for (let t = 0; t < 6 * 60; t++) {
        for (const e of step(w, run)) if (e.kind === 'damaged' && ids.includes(e.target)) hurt++;
        for (const s of w.state.soldiers)
          if (ids.includes(s.id) && s.alive && s.y < OMAHA.shingleY + 60) home.add(s.id);
      }
      made += home.size;
    }
    expect(made).toBeGreaterThan(6);
    expect(hurt).toBeGreaterThan(10);
  }, 30_000);

  it('nothing on wheels or tracks lands on the beach', () => {
    for (const id of ['white', 'green'])
      for (const role of ['sidecar', 'truck', 'tank'] as const)
        expect(canArriveAs(spawn(id), role), `${id} ${role}`).toBe(false);
    expect(canArriveAs(spawn('draw'), 'truck')).toBe(true);
  });

  it('the 88s cannot be hurt from the sand in front of them', () => {
    const w = createWorld(MAP, T);
    for (const o of MAP.objectives!.filter((g) => g.id.startsWith('oma-gun-'))) {
      const box = MAP.walls.filter((r) => r.y > o.position.y && r.y < o.position.y + 200);
      expect(box.some((r) => r.x <= o.position.x - 60 && r.x + r.w >= o.position.x + 60)).toBe(
        true,
      );
    }
    expect(w.state.objectives).toHaveLength(3);
  });

  it('losing the top of the bluff brings men from the village', () => {
    const w = createWorld(MAP, T);
    const here = () => w.state.soldiers.filter((s) => s.spawnPointId === 'oma-sq-counter').length;
    expect(here()).toBe(0);
    w.state.capturePoints.find((c) => c.id === 'cp-crest')!.stage = 'ours';
    for (let i = 0; i < 13 * 60; i++) step(w, new Map());
    expect(here()).toBe(5);
  });

  it('taking the draw opens its concrete road block: tanks come ashore there and only there', () => {
    const w = createWorld(MAP, T);
    expect(w.state.gates[0]!.open).toBe(false);
    w.state.capturePoints.find((c) => c.id === 'cp-draw')!.stage = 'ours';
    step(w, new Map());
    expect(w.state.gates[0]!.open).toBe(true);
    expect(MAP.spawnPoints.filter((s) => canArriveAs(s, 'tank')).map((s) => s.id)).toEqual([
      'draw',
    ]);
  });

  it('leaves room before the village: nobody there hears the fight on the bluff', () => {
    const middle = (id: string) => {
      const m = MAP.squads!.find((s) => s.id === `oma-sq-${id}`)!.members;
      return m.reduce((n, p) => n + p.position.y, 0) / m.length;
    };
    expect(middle('crest') - middle('village')).toBeGreaterThan(meters(60));
  });

  it('is won by destroying every gun and holding the road and the village', () => {
    const w = createWorld(MAP, T);
    const killer = spawnSoldier(w, 'white');
    for (const id of ['cp-draw', 'cp-village']) {
      w.state.capturePoints.find((c) => c.id === id)!.stage = 'ours';
    }
    for (const [i, o] of w.state.objectives.entries()) {
      expect(w.state.missionComplete).toBeNull();
      damageObjective(w, i, o.hp, killer, 'rocket');
    }
    expect(w.state.missionComplete?.by).toBe(killer);
  });

  it('eight seconds of battle run the same twice', () => {
    const play = () => {
      const w = createWorld(MAP, T);
      for (const [n, p] of [...landings('green', 4), ...landings('white', 4)].entries())
        spawnSoldier(w, n < 4 ? 'green' : 'white', { id: `S${n + 1}`, position: p });
      for (let i = 0; i < 480; i++) step(w, new Map());
      return hashState(w.state);
    };
    expect(play()).toBe(play());
  }, 30_000);
});
