/** High ground ([D304]): further sight and range, and less cover and hiding for whoever is below. */
import { describe, expect, it } from 'vitest';
import { DEFAULT_TUNING, withTuning } from '../../content/tuning';
import { Attempt } from '../attempt/attempt';
import { addSegment } from '../recording/records';
import { SNIPER_RANGE } from '../../content/maps/sniper-range';
import { gunRange } from '../combat/guns';
import { castRay, hasLineOfSight } from '../combat/shots';
import { getSoldier, getView } from '../sim';
import { climbSpeed, heightAt, heightOver, heightShare, terrainClear } from '../world/elevation';
import { visibilityFrom, worldSight } from '../world/concealment';
import { findPath } from '../world/nav';
import { castSight, seesGround, sightScene } from '../world/vision';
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

  it('slows you up the slope, less at a slant, not along it, down it or on top ([D309])', () => {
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

/** Painted heights ([D311]): the arena is 1000 wide; `row` is each tile's height, 100 units each. */
const painted = (row: string) => ({
  heights: { cellSize: 100, rows: Array<string>(10).fill(row) },
});
const quiet = { ai: { enabled: false } };
/** Ticks until `roleId` has walked right from 350 to past 650; null: it never gets there. */
const walkOver = (row: string, roleId = 'rifleman') => {
  const w = world(arena(painted(row)), quiet);
  const s = getSoldier(w, soldierAt(w, { x: 350, y: 500 }, { roleId: roleId as never }))!;
  for (let n = 1; n < 900; n++) {
    run(w, 1, { [s.id]: { ...idle(0), move: { x: 1, y: 0 } } });
    if (s.x > 650) return n;
  }
  return null;
};
const FLAT = '..........';

describe('painted heights', () => {
  const heavy = 'kit:infantry/rifle/-/heavy/-';

  it('are high and low ground, a metre a step', () => {
    const map = painted('....b..36.');
    expect(heightAt(map, T, { x: 850, y: 500 })).toBeCloseTo(3 * T.step);
    expect(heightAt(map, T, { x: 450, y: 500 })).toBeCloseTo(-T.step);
    expect(heightShare(map, T, { x: 450, y: 500 })).toBe(0);
    expect(heightOver(map, T, { x: 50, y: 500 }, { x: 450, y: 500 })).toBeCloseTo(T.step / T.full);
  });

  it('half a step is walked up slowly, by everyone', () => {
    for (const role of ['rifleman', heavy, 'truck'])
      expect(walkOver('....123333', role)).toBeGreaterThan(walkOver(FLAT, role)! * 1.2);
    // Down it is as quick as level ground.
    expect(walkOver('3333321...')).toBe(walkOver(FLAT));
  });

  it('a whole step is climbed, but not in heavy armor or by vehicle; more is a wall', () => {
    const up = walkOver('.....22222')!;
    const down = walkOver('22222.....')!;
    expect(up).toBeGreaterThan(down);
    expect(down).toBeGreaterThan(walkOver(FLAT)!);
    for (const role of [heavy, 'truck', 'tank']) {
      expect(walkOver('.....22222', role)).toBeNull();
      expect(walkOver('22222.....', role)).toBeNull();
    }
    expect(walkOver('.....33333')).toBeNull();
    expect(walkOver('33333.....')).toBeNull();
  });

  it('nobody shoots while climbing', () => {
    const w = world(arena(painted('.....22222')), quiet);
    const s = getSoldier(w, soldierAt(w, { x: 480, y: 500 }))!;
    let fired = 0;
    let climbing = 0;
    for (let n = 0; n < 60; n++) {
      const go = { ...idle(0), move: { x: 1, y: 0 }, fire: true };
      const shots = run(w, 1, { [s.id]: go }).filter((e) => e.kind === 'shotFired').length;
      if (!s.ledgeClimb) continue;
      climbing++;
      fired += shots;
    }
    expect(climbing).toBeGreaterThan(20);
    expect(fired).toBe(0);
  });

  it('a hill hides what is behind it, both ways, and stops bullets; from on top you see past it', () => {
    const w = world(arena(painted('....2.....')), quiet);
    const [low, on, far] = [
      { x: 150, y: 500 },
      { x: 450, y: 500 },
      { x: 850, y: 500 },
    ];
    const foe = soldierAt(w, far, { team: 'enemy' });
    const sees = (a: typeof low, b: typeof low) => hasLineOfSight(w, a, b, 'neutral');
    expect(sees(low, far)).toBe(false);
    expect(sees(far, low)).toBe(false);
    expect(sees(on, far)).toBe(true);
    expect(sees(far, on)).toBe(true);
    const shot = (from: typeof low) => castRay(w, from, 0, 900, 'player', { coverKey: 'k' }).target;
    expect(shot(low)).toEqual({ kind: 'wall' });
    expect(shot(on)).toMatchObject({ kind: 'soldier', id: foe });
  });

  it("the player's fog agrees with that, spot by spot", () => {
    const w = world(SNIPER_RANGE, quiet);
    const { map, tuning } = w;
    const scene = sightScene(map, tuning, getView(w));
    let hidden = 0;
    for (const eye of [
      { x: 1000, y: 1500 },
      { x: 640, y: 1400 },
      { x: 288, y: 1600 },
    ]) {
      const fan = castSight(scene, { ...eye, look: -Math.PI / 2, range: 900 }, 0.5);
      for (let i = 0; i < 400; i++) {
        const a = -Math.PI / 2 + ((i % 20) / 20 - 0.5) * 1.2;
        const d = 100 + 30 * Math.floor(i / 20);
        const p = { x: eye.x + Math.cos(a) * d, y: eye.y + Math.sin(a) * d };
        const clear = terrainClear(map, tuning.elevation, eye, p);
        if (!clear) hidden++;
        // The odd spot right on an edge may differ: nobody hidden may be shown far inside one.
        if (seesGround(fan, p) && !clear) {
          const near = [-24, 24].some((o) =>
            terrainClear(map, tuning.elevation, eye, {
              x: eye.x + Math.cos(a) * (d + o),
              y: eye.y + Math.sin(a) * (d + o),
            }),
          );
          expect(near).toBe(true);
        }
      }
    }
    expect(hidden).toBeGreaterThan(50);
  });
});

describe('the sniper range', () => {
  it('has five foes, and the one in the valley only shows from above', () => {
    const w = world(SNIPER_RANGE);
    const foes = w.state.soldiers.filter((s) => s.team === 'enemy');
    expect(foes).toHaveLength(5);
    const inValley = foes.find((s) => Math.abs(s.y - 17.5 * 64) < 2)!;
    const from = (x: number, y: number) => terrainClear(w.map, T, { x, y }, inValley);
    expect(from(640, 1900)).toBe(false); // the spawn
    expect(from(15.5 * 64, 22.5 * 64)).toBe(true); // the mesa's top
  });

  it('enemies find their way over ledges and round cliffs', () => {
    const w = world({ ...SNIPER_RANGE, squads: [] }, quiet);
    const [road, pit, mesa] = [
      { x: 640, y: 1100 },
      { x: 288, y: 1160 },
      { x: 1000, y: 1500 },
    ];
    for (const to of [pit, mesa]) expect(findPath(w, road, to)).not.toBeNull();
    expect(findPath(w, road, mesa, { vehicle: true })).toBeNull();
  });
});

describe('an echo on painted heights', () => {
  it('climbs, slows and drops exactly as it was played', () => {
    const map = arena(painted('...22122..'));
    const base = { map, tuning: withTuning(DEFAULT_TUNING, quiet) };
    const live = new Attempt({
      ...base,
      soldiers: [],
      attempt: 1,
      from: { kind: 'start' },
      live: { mode: 'new', soldierId: 'S1', spawnPointId: 'a', entryTick: 0 },
    });
    const at = (a: Attempt) => {
      const s = getSoldier(a.world, 'S1')!;
      return `${s.x.toFixed(2)} ${s.y.toFixed(2)} ${s.moveFrac} ${s.sprinting}`;
    };
    const played: string[] = [];
    const { x, y } = getSoldier(live.world, 'S1')!;
    const way = Math.atan2(500 - y, 600 - x);
    for (let i = 0; i < 420; i++) {
      const go = i < 260 ? { x: Math.cos(way), y: Math.sin(way) } : { x: -1, y: 0 };
      live.step({ ...idle(0), move: go, sprint: i % 100 > 50 });
      played.push(at(live));
    }
    const segment = live.finish('suspended').liveSegment!;
    const soldiers = addSegment([], { soldierId: 'S1', spawnPointId: 'a' }, segment);
    const replay = new Attempt({
      ...base,
      soldiers,
      attempt: 2,
      from: { kind: 'start' },
      live: null,
    });
    const echoed = played.slice(0, -1).map(() => {
      replay.step();
      return at(replay);
    });
    expect(echoed).toEqual(played.slice(0, -1));
  });
});
