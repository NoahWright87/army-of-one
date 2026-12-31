/** Climbing over low cover: only on purpose, only by the nimble, and helpless meanwhile. */
import { describe, expect, it } from 'vitest';
import { DEFAULT_TUNING, withTuning } from '../../content/tuning';
import type { RoleId } from '../../contracts/mission';
import { Attempt } from '../attempt/attempt';
import type { SoldierInput } from '../entities/soldier';
import { addSegment } from '../recording/records';
import { getSoldier, getView } from '../sim';
import type { CoverDef, MapDef } from '../world/map';
import { canClimb } from '../world/ledge';
import { findPath, pathLength } from '../world/nav';
import { arena, idle, run, soldierAt, world } from './helpers';

const quiet = { ai: { enabled: false } };
const T = DEFAULT_TUNING.climb;
const RIGHT: SoldierInput = { ...idle(0), move: { x: 1, y: 0 } };
const wall = (material: CoverDef['material'], w = 20): CoverDef => ({
  id: 'c',
  material,
  rect: { x: 600, y: 0, w, h: 1000 },
});
const setUp = (cover: CoverDef[], roleId?: RoleId, more: Partial<MapDef> = {}) => {
  const w = world(arena({ cover, ...more }), quiet);
  const id = soldierAt(w, { x: 588, y: 500 }, roleId ? { roleId } : {});
  return { w, id, s: getSoldier(w, id)! };
};
/** Ticks until he is across, or null. */
const crossing = (roleId?: RoleId, cover = [wall('sandbags')], input = RIGHT): number | null => {
  const { w, id, s } = setUp(cover, roleId);
  for (let i = 1; i <= 240; i++) {
    run(w, 1, { [id]: input });
    if (s.x > 625) return i;
  }
  return null;
};
const kit = (armor: string) => `kit:infantry/rifle/-/${armor}/frag+molotov` as RoleId;

describe('climbing over cover', () => {
  it('pushing at it fills a bar while he stays put; full, he goes over', () => {
    const { w, id, s } = setUp([wall('sandbags')]);
    const bars: number[] = [];
    while (s.coverClimb?.over === undefined) {
      run(w, 1, { [id]: RIGHT });
      const bar = getView(w).soldiers[0]!.climb;
      if (bar !== undefined) bars.push(bar);
      if (s.coverClimb?.over === undefined) expect(s.x).toBeLessThan(600);
    }
    expect(bars.length).toBeGreaterThan(20);
    expect(bars).toEqual([...bars].sort((a, b) => a - b));
    expect(getView(w).soldiers[0]!.over).toMatchObject({ angle: 0 });
    // Too late to change his mind.
    run(w, 60, { [id]: idle(0) });
    expect(s.x).toBeGreaterThan(625);
    expect(s.coverClimb).toBeUndefined();
  });

  it('what is too high, flimsy or thick is not climbed', () => {
    for (const m of ['sandbags', 'halfWall', 'picketFence', 'crate', 'window'] as const)
      expect(crossing(undefined, [wall(m)]), m).not.toBeNull();
    for (const m of ['fence', 'tree', 'drum', 'furniture', 'bunkerWindow'] as const)
      expect(crossing(undefined, [wall(m)]), m).toBeNull();
    expect(crossing(undefined, [wall('crate', T.maxDepth + 1)])).toBeNull();
  });

  it('light armor is quicker, heavy armor and vehicles cannot', () => {
    expect(crossing(kit('light'))!).toBeLessThan(crossing(kit('medium'))!);
    expect(crossing(kit('heavy'))).toBeNull();
    expect(crossing('gunner')).toBeNull(); // the enemies' wear heavy armor
    expect(canClimb('tank')).toBe(false);
  });

  it('never by accident: a bump, a slant along it, a light push, or shooting over it', () => {
    const { w, id, s } = setUp([wall('sandbags')]);
    run(w, Math.floor(T.bumpSeconds * 60) - 1, { [id]: RIGHT });
    expect(getView(w).soldiers[0]!.climb).toBeUndefined();
    run(w, 30, { [id]: RIGHT });
    expect(getView(w).soldiers[0]!.climb).toBeDefined();
    run(w, 1, { [id]: idle(0) });
    expect(s.coverClimb).toBeUndefined(); // from the start again
    const slant = { ...idle(0), move: { x: Math.SQRT1_2, y: Math.SQRT1_2 } };
    expect(crossing(undefined, undefined, slant)).toBeNull();
    expect(crossing(undefined, undefined, { ...idle(0), move: { x: 0.4, y: 0 } })).toBeNull();
    expect(crossing(undefined, undefined, { ...RIGHT, fire: true })).toBeNull();
  });

  it('no shooting once he is on top', () => {
    const { w, id, s } = setUp([wall('sandbags')]);
    while (s.coverClimb?.over === undefined) run(w, 1, { [id]: RIGHT });
    const before = s.lastFiredTick;
    while (s.coverClimb) {
      expect(s.lastFiredTick).toBe(before);
      run(w, 1, { [id]: { ...RIGHT, fire: true } });
    }
  });

  it('not on a map whose cover holds you in', () => {
    const { w, id, s } = setUp([wall('sandbags')], undefined, { noClimbing: true });
    run(w, 200, { [id]: RIGHT });
    expect(s.x).toBeLessThan(600);
  });

  it('needs room to land, and nothing else in between', () => {
    const behind = [{ x: 625, y: 300, w: 20, h: 400 }];
    for (const more of [{ walls: behind }, { water: behind }]) {
      const { w, id, s } = setUp([wall('sandbags')], undefined, more as Partial<MapDef>);
      run(w, 200, { [id]: RIGHT });
      expect(s.x).toBeLessThan(600);
    }
  });
});

describe('paths over cover', () => {
  const from = { x: 500, y: 500 };
  const to = { x: 700, y: 500 };
  const path = (h: number, climbs = true) => {
    const w = world(
      arena({
        height: 4000,
        cover: [{ id: 'c', material: 'sandbags', rect: { x: 600, y: 500 - h, w: 20, h: 2 * h } }],
      }),
      quiet,
    );
    return findPath(w, from, to, { climbs });
  };

  it('go round unless that is very long, and only for those who climb', () => {
    expect(pathLength(path(200)!)).toBeGreaterThan(300);
    const over = world(
      arena({ cover: [{ ...wall('sandbags'), rect: { x: 600, y: 0, w: 20, h: 1000 } }] }),
      quiet,
    );
    expect(findPath(over, from, to)).toBeNull();
    expect(pathLength(findPath(over, from, to, { climbs: true })!)).toBeLessThan(230);
  });
});

it('an echo goes over exactly as it was played, though the cover still stands', () => {
  const map = arena({ cover: [wall('sandbags')] });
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
    const over = s.coverClimb?.over?.toFixed(4);
    return `${s.x.toFixed(2)} ${s.y.toFixed(2)} ${s.moveFrac} ${s.sprinting} ${over}`;
  };
  const { x, y } = getSoldier(live.world, 'S1')!;
  const played: string[] = [];
  for (let i = 0; i < 700; i++) {
    const s = getSoldier(live.world, 'S1')!;
    const dy = 500 - s.y;
    const move = Math.abs(dy) > 3 ? { x: 0, y: Math.sign(dy) } : { x: x < 600 ? 1 : -1, y: 0 };
    live.step({ ...idle(0), move });
    played.push(at(live));
  }
  expect(y).toBeDefined();
  expect(Math.sign(getSoldier(live.world, 'S1')!.x - 610)).toBe(x < 600 ? 1 : -1);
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

it('an enemy shut in by sandbags climbs out to get somewhere', () => {
  const box = { x: 500, y: 400, w: 200, h: 200 };
  const side = (id: string, x: number, y: number, w: number, h: number): CoverDef => ({
    id,
    material: 'sandbags',
    rect: { x, y, w, h },
  });
  const w = world(
    arena({
      cover: [
        side('n', box.x, box.y, box.w, 16),
        side('s', box.x, box.y + box.h, box.w + 16, 16),
        side('w', box.x, box.y, 16, box.h),
        side('e', box.x + box.w, box.y, 16, box.h),
      ],
      squads: [
        {
          id: 'q',
          members: [{ position: { x: 600, y: 500 }, facing: 0 }],
          order: { kind: 'advance', route: [{ x: 850, y: 500 }] },
        },
      ],
    }),
  );
  const e = w.state.soldiers.find((s) => s.team === 'enemy')!;
  let out = false;
  for (let i = 0; i < 1200 && !out; i++) {
    run(w, 1, {});
    out = e.x > 726;
  }
  expect(out).toBe(true);
});
