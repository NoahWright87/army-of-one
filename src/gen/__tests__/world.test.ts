import { describe, expect, it } from 'vitest';
import { OFFICIAL_BLOCKS } from '../../content/blocks';
import { BLOCK_CELLS } from '../../content/ground';
import { BLOCK_TUNING, DEFAULT_TUNING } from '../../content/tuning';
import { createRng } from '../../sim/core/rng';
import { movementSolids } from '../../sim/entities/soldier';
import { circleOverlapsRect } from '../../sim/world/collision';
import { validateMap } from '../../sim/world/map';
import { newBlock, type BlockDef } from '../block';
import { edgesMatch, sideProfiles } from '../edges';
import { blockTiles, connect, growBoard, Palette, seamMatches, type GrownCell } from '../grow';
import { parseWorldMissionId, worldMissionId } from '../mission-id';
import { generateWorld, worldLevelMap } from '../world';
import { levelTags } from '../campaign';

const W = BLOCK_TUNING.world;
const key = (w: ReturnType<typeof generateWorld>) =>
  JSON.stringify([w.grid.map((r) => r.map((g) => [g.block.id, g.o])), w.levels, w.cut]);

describe('generateWorld ([D101], [D102])', () => {
  it('is deterministic per seed', () => {
    const a = generateWorld(OFFICIAL_BLOCKS, { seed: 4 });
    expect(key(generateWorld(OFFICIAL_BLOCKS, { seed: 4 }))).toBe(key(a));
    expect(key(generateWorld(OFFICIAL_BLOCKS, { seed: 5 }))).not.toBe(key(a));
  }, 20_000); // whole worlds: slower on CI

  it('grows from the HQ (top row) and the start (bottom row), and carves every block into one level', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const w = generateWorld(OFFICIAL_BLOCKS, { seed });
      expect(w.grid).toHaveLength(W.rows);
      expect(
        w.grid[0]!.some((g) => g.block.role === 'hq'),
        `seed ${seed}`,
      ).toBe(true);
      expect(
        w.grid[W.rows - 1]!.some((g) => g.block.role === 'start'),
        `seed ${seed}`,
      ).toBe(true);
      // Levels hold only walkable ground, and nearly all of it (tiny pockets cut off by the
      // board's edge are no-man's-land).
      let loose = 0;
      let walkable = 0;
      let wrong = 0;
      for (let i = 0; i < w.owner.length; i++) {
        if (w.tiles.walk[i]) walkable++;
        if (w.owner[i]! >= 0 && !w.tiles.walk[i]) wrong++;
        else if (w.owner[i]! < 0 && w.tiles.walk[i]) loose++;
      }
      expect(wrong, `seed ${seed}`).toBe(0);
      expect(loose / walkable, `seed ${seed}`).toBeLessThan(0.01);
      expect(w.levels[w.hq]!.kind).toBe('base');
    }
  }, 20_000); // whole worlds: slower on CI

  it('seams between blocks that both fit exactly match', () => {
    const w = generateWorld(OFFICIAL_BLOCKS, { seed: 8 });
    w.grid.forEach((row, r) =>
      row.forEach((g, c) => {
        if (g.fit !== 'exact') return;
        const up = w.grid[r - 1]?.[c];
        const left = row[c - 1];
        // A seam between two blocks that both fitted exactly must match.
        // (Not the seams inside one big block.)
        const same = (o?: typeof g) => !!g.big && g.big.id === o?.big?.id;
        if (up?.fit === 'exact' && !same(up)) expect(edgesMatch(g.edges.n, up.edges.s)).toBe(true);
        if (left?.fit === 'exact' && !same(left))
          expect(edgesMatch(g.edges.w, left.edges.e)).toBe(true);
      }),
    );
  });

  it('every level builds a valid, winnable map', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const w = generateWorld(OFFICIAL_BLOCKS, { seed });
      for (const lv of w.levels) {
        const m = worldLevelMap(w, lv.index, { id: 'x', nameKey: 'map.generated.name' });
        expect(() => validateMap(m.map)).not.toThrow();
        expect(m.reachable, `seed ${seed} level ${lv.index}`).toBe(true);
        expect(m.spent).toBeLessThanOrEqual(lv.budget);
      }
    }
  }, 20_000); // whole worlds: slower on CI

  it("a level's full budget buys nearly everything (not what's kept clear of entries)", () => {
    const w = generateWorld(OFFICIAL_BLOCKS, { seed: 7 });
    for (const lv of w.levels.slice(0, 6)) {
      const m = worldLevelMap(w, lv.index, { id: 'x', nameKey: 'x', budget: lv.maxBudget });
      expect(m.spent, `level ${lv.index}`).toBeLessThanOrEqual(lv.maxBudget);
      expect(m.spent, `level ${lv.index}`).toBeGreaterThan(lv.maxBudget * 0.75);
    }
  });

  it('no enemy starts near an entry ([D114])', () => {
    const w = generateWorld(OFFICIAL_BLOCKS, { seed: 7 });
    const r = BLOCK_TUNING.carve.safeEntry * BLOCK_TUNING.cellSize;
    for (const lv of w.levels) {
      const m = worldLevelMap(w, lv.index, { id: 'x', nameKey: 'x', budget: lv.maxBudget }).map;
      const entries = m.spawnPoints.filter((s) => s.kind === 'initial').map((s) => s.position);
      for (const sq of m.squads ?? []) {
        for (const p of sq.rally ?? []) {
          for (const e of entries) {
            expect(Math.hypot(p.x - e.x, p.y - e.y), `level ${lv.index}`).toBeGreaterThan(
              r - 2 * BLOCK_TUNING.cellSize,
            );
          }
        }
      }
    }
  });

  it('every entry and exit spawn says how reinforcements arrive ([D210])', () => {
    const w = generateWorld(OFFICIAL_BLOCKS, { seed: 7 });
    const m = worldLevelMap(w, 0, { id: 'x', nameKey: 'x' }).map;
    const ways = m.spawnPoints.filter((sp) => /^(entry|exit-spawn)-/.test(sp.id));
    expect(ways.length).toBeGreaterThan(0);
    for (const s of ways) expect(s.arrival?.kind).toBeDefined();
  });

  it('budgets rise from the first levels to the base', () => {
    const w = generateWorld(OFFICIAL_BLOCKS, { seed: 9 });
    const first = w.levels.filter((l) => l.band === 0);
    const base = w.levels.filter((l) => l.kind === 'base');
    const per = (l: (typeof first)[number]) => l.budget / Math.max(1, l.blocks);
    const avg = (ls: typeof first) => ls.reduce((n, l) => n + per(l), 0) / ls.length;
    expect(avg(base)).toBeGreaterThan(avg(first));
  });

  it('level mission ids round-trip', () => {
    expect(parseWorldMissionId(worldMissionId(42, 3))).toEqual({ seed: 42, level: 3 });
    expect(parseWorldMissionId(worldMissionId(42, 3, 500))).toEqual({
      seed: 42,
      level: 3,
      budget: 500,
    });
    expect(parseWorldMissionId('gen-42')).toBeNull();
  });
});

describe('connect: cutting a way through ([D102])', () => {
  const block = (id: string, fill: string): BlockDef => ({
    ...newBlock(id),
    ground: newBlock().ground.map(() => fill.repeat(15)),
  });
  const cell = (b: BlockDef): GrownCell => ({
    block: b,
    o: 0,
    placed: b,
    edges: sideProfiles(b),
    fit: 'exact',
    side: 'player',
  });

  it('bridges a lake that cuts the board in two, only where it must', () => {
    const grid = [
      [cell(block('top', 'G'))],
      [cell(block('lake', 'W'))],
      [cell(block('bottom', 'G'))],
    ];
    const cut = connect(grid, blockTiles(2, 0), blockTiles(0, 0));
    expect(cut.length).toBeGreaterThan(0);
    const lake = grid[1]![0]!.placed.ground.join('');
    // A bridge three tiles wide, straight across (15 rows × 3).
    expect([...lake].filter((ch) => ch === 'B')).toHaveLength(45);
    // Already connected: nothing to cut.
    expect(connect(grid, blockTiles(2, 0), blockTiles(0, 0))).toEqual([]);
  });

  it('breaches walls and makes passes through rocks', () => {
    const grid = [
      [cell(block('a', 'G'))],
      [cell(block('wall', 'X'))],
      [cell(block('rock', 'K'))],
      [cell(block('b', 'G'))],
    ];
    connect(grid, blockTiles(3, 0), blockTiles(0, 0));
    expect(grid[1]![0]!.placed.ground.join('')).toContain('C');
    expect(grid[2]![0]!.placed.ground.join('')).toContain('D');
  });
});

describe('growBoard', () => {
  it('fills every cell, the enemy side growing from the top', () => {
    const { grid } = growBoard(new Palette(OFFICIAL_BLOCKS), { rows: 6, cols: 4 }, createRng(1));
    expect(grid.flat()).toHaveLength(24);
    expect(grid[0]!.some((g) => g.side === 'enemy')).toBe(true);
    expect(grid[5]!.some((g) => g.side === 'player')).toBe(true);
  });
});

describe('growBoard look-ahead and repair', () => {
  it('marks a cell loose exactly when one of its seams fails against the final board', () => {
    const w = generateWorld(OFFICIAL_BLOCKS, { seed: 444015314 });
    for (let r = 0; r < w.rows; r++) {
      for (let c = 0; c < w.cols; c++) {
        const ok = (['n', 'e', 's', 'w'] as const).every((sd) => seamMatches(w.grid, r, c, sd));
        expect(w.grid[r]![c]!.fit).toBe(ok ? 'exact' : 'loose');
      }
    }
  });

  it('rarely leaves a bad seam (was ~70 per world before look-ahead)', () => {
    let bad = 0;
    const seeds = [3, 444015314, 77, 1234];
    for (const seed of seeds) {
      const w = generateWorld(OFFICIAL_BLOCKS, { seed });
      for (let r = 0; r < w.rows; r++) {
        for (let c = 0; c < w.cols; c++) {
          if (!seamMatches(w.grid, r, c, 'e')) bad++;
          if (!seamMatches(w.grid, r, c, 's')) bad++;
        }
      }
    }
    expect(bad / seeds.length).toBeLessThan(10);
  }, 20_000); // whole worlds: slower on CI
});

describe('carving by terrain ([D107]–[D110])', () => {
  const w = generateWorld(OFFICIAL_BLOCKS, { seed: 149211784 });

  it('every level can be reached from the start through crossings', () => {
    const seen = new Set(w.crossings.filter((c) => c.a === -1).map((c) => c.b));
    for (let grew = true; grew;) {
      grew = false;
      for (const c of w.crossings) {
        if (c.a >= 0 && seen.has(c.a) !== seen.has(c.b)) {
          seen.add(c.a);
          seen.add(c.b);
          grew = true;
        }
      }
    }
    expect(seen.size).toBe(w.levels.length);
  });

  it('levels are numbered in the order you meet them', () => {
    expect(w.crossings.some((c) => c.a === -1 && c.b === 0)).toBe(true);
  });

  it("a level's map: spawns at entries, an objective at every exit, nothing outside walkable", () => {
    for (const lv of w.levels) {
      const m = worldLevelMap(w, lv.index, { id: 'x', nameKey: 'x' });
      const initial = m.map.spawnPoints.filter((s) => s.kind === 'initial');
      expect(initial.length, `level ${lv.index}`).toBe(m.entries.length);
      // (PHASE17, [D139]) Exits (or a far-end flag) + the HQ + the key position, plus green
      // flags at the entries.
      const cps = m.map.capturePoints ?? [];
      const exitFlags = cps.filter((c) => c.id.startsWith('exit-')).length;
      const hq = lv.index === w.hq ? 1 : 0;
      expect(exitFlags, `level ${lv.index}`).toBe(Math.max(1, m.exits.length + hq));
      const entries = cps.filter((c) => c.id.startsWith('entry-'));
      expect(entries.length).toBe(m.entries.length);
      expect(entries.every((c) => c.objective && c.initialStage === 'ours')).toBe(true);
      expect(cps.filter((c) => c.id === 'key').length).toBeLessThanOrEqual(1);
      expect(m.map.winByKillAll).toBe(true);
      expect(m.map.bounds).toBeDefined();
    }
  });

  it('holding a neighbour turns its exit into an entry', () => {
    const lv = w.levels.find((l) => w.crossings.some((c) => c.a === l.index && c.b > l.index))!;
    const next = w.crossings.find((c) => c.a === lv.index && c.b > lv.index)!.b;
    const before = worldLevelMap(w, lv.index, { id: 'x', nameKey: 'x' });
    const held = new Set([
      next,
      // Every neighbour met earlier, whichever way round the crossing is written.
      ...w.crossings
        .flatMap((c) => (c.a === lv.index ? [c.b] : c.b === lv.index ? [c.a] : []))
        .filter((o) => o >= 0 && o < lv.index),
    ]);
    const after = worldLevelMap(w, lv.index, { id: 'x', nameKey: 'x', held });
    expect(after.entries.length).toBeGreaterThan(before.entries.length);
    expect(after.exits.length).toBeLessThan(before.exits.length);
  });
});

describe('islands, pockets, exit spawns ([D108], [D111])', () => {
  // The blocks this seed was found with: a bigger pool grows another board.
  const starters = OFFICIAL_BLOCKS.filter((b) => b.id.startsWith('starter-'));
  const w = generateWorld(starters, { seed: 774454002 });

  it('a walled yard entered from the start edge belongs to a level', () => {
    // Seed 774454002: a base yard on the south edge, walled off from both neighbours.
    const y = w.tiles.h - 2;
    let yard = 0;
    for (let x = 23; x < 52; x++) if (w.owner[y * w.tiles.w + x]! >= 0) yard++;
    expect(yard).toBeGreaterThan(20);
  });

  it('no level is smaller than the merge size', () => {
    const min = BLOCK_TUNING.carve.mergeBelowBlocks;
    for (const lv of w.levels) expect(lv.blocks, `level ${lv.index}`).toBeGreaterThanOrEqual(min);
  });

  it('bridged islands get an optional outpost with a spawn', () => {
    expect(w.outposts.length).toBeGreaterThan(0);
    const [y, x] = w.outposts[0]!;
    const lv = w.owner[y * w.tiles.w + x]!;
    expect(lv).toBeGreaterThanOrEqual(0);
    const m = worldLevelMap(w, lv, { id: 'x', nameKey: 'x' }).map;
    const post = m.capturePoints!.find((c) => c.id.startsWith('outpost-'))!;
    expect(post.objective).toBeFalsy();
    expect(m.spawnPoints.some((s) => s.capturePointId === post.id)).toBe(true);
  });

  it('every exit taken opens a spawn point', () => {
    for (const lv of w.levels) {
      const m = worldLevelMap(w, lv.index, { id: 'x', nameKey: 'x' });
      const flags = m.map.capturePoints!.filter((c) => c.id.startsWith('exit-'));
      for (const f of flags.slice(0, m.exits.length)) {
        expect(
          m.map.spawnPoints.some((s) => s.kind === 'capture' && s.capturePointId === f.id),
        ).toBe(true);
      }
    }
  });
});

describe('walled bases ([D143], PHASE17)', () => {
  it('get a way in and are played, as elite levels', () => {
    let checked = 0;
    for (const seed of [42, 2]) {
      const w = generateWorld(OFFICIAL_BLOCKS, { seed });
      const tags = levelTags(w);
      for (const [y, x] of w.fortresses) {
        const lv = w.owner[y * w.tiles.w + x]!;
        expect(lv, `seed ${seed} fortress at ${y},${x}`).toBeGreaterThanOrEqual(0);
        expect(w.tiles.walk[y * w.tiles.w + x]).toBe(1);
        if (lv !== w.hq) expect(tags[lv]![0]).toEqual({ kind: 'elite' });
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(0);
  });
});

describe('entrances and capture points (PHASE23, [D171], [D172])', () => {
  it('ways between levels go through entrances; every level can be reached', () => {
    for (const seed of [1, 2, 3]) {
      const w = generateWorld(OFFICIAL_BLOCKS, { seed });
      const marked = w.crossings.filter((c) => c.entrance).length;
      expect(marked / w.crossings.length, `seed ${seed}`).toBeGreaterThan(0.8);
      // Each level touches an earlier one (or the start): taking them in order always works.
      for (const lv of w.levels) {
        const ways = w.crossings.filter((c) => c.a === lv.index || c.b === lv.index);
        expect(
          ways.some((c) => Math.min(c.a, c.b) < lv.index),
          `seed ${seed} level ${lv.index}`,
        ).toBe(true);
      }
    }
  });

  it('levels make you go somewhere: no flag at your feet, the farthest well in ([D174], [D175])', () => {
    const cs = BLOCK_TUNING.cellSize;
    let atFeet = 0;
    let levels = 0;
    for (const seed of [1, 2, 3, 4]) {
      const w = generateWorld(OFFICIAL_BLOCKS, { seed });
      for (const lv of w.levels) {
        const map = worldLevelMap(w, lv.index, { id: 'x', nameKey: 'x' }).map;
        const entries = map.spawnPoints.filter((p) => p.kind === 'initial').map((p) => p.position);
        const flags = (map.capturePoints ?? []).filter(
          (c) => c.objective && c.initialStage !== 'ours',
        );
        const tiles = (p: { x: number; y: number }) =>
          Math.min(...entries.map((e) => Math.hypot(e.x - p.x, e.y - p.y))) / cs;
        levels++;
        if (flags.some((f) => tiles(f.position) < 8)) atFeet++;
        expect(
          Math.max(...flags.map((f) => tiles(f.position))),
          `seed ${seed} level ${lv.index}`,
        ).toBeGreaterThanOrEqual(15);
      }
    }
    // A rare sliver (a dead end whose far end is close) is allowed; a pattern isn't.
    expect(atFeet / levels).toBeLessThan(0.02);
  }, 60_000);

  it("blocks' capture points stay, a couple of blocks apart, all needed to win", () => {
    const w = generateWorld(OFFICIAL_BLOCKS, { seed: 5 });
    const n = BLOCK_CELLS;
    const min = BLOCK_TUNING.carve.captureSpacingBlocks * n;
    expect(w.captures.length).toBeGreaterThan(3);
    // None at a way in or out.
    for (const p of w.captures)
      for (const c of w.crossings)
        for (const q of [c.atA, c.atB])
          expect(Math.hypot(p[0] - q[0], p[1] - q[1])).toBeGreaterThanOrEqual(
            BLOCK_TUNING.carve.captureFromWayTiles,
          );
    for (const p of w.captures)
      for (const q of w.captures)
        if (p !== q) expect(Math.hypot(p[0] - q[0], p[1] - q[1])).toBeGreaterThanOrEqual(min);
    let kept = 0;
    for (const lv of w.levels) {
      const cps = worldLevelMap(w, lv.index, { id: 'x', nameKey: 'x' }).map.capturePoints ?? [];
      expect(
        cps.find((c) => c.id === 'key'),
        'no automatic key position',
      ).toBeUndefined();
      for (const c of cps.filter((c) => c.nameKey === 'capture.block.point')) {
        expect(c.objective).toBe(true);
        kept++;
      }
    }
    expect(kept).toBeGreaterThan(0);
  });
});

it.each([
  [93544281, 0, 410],
  [111777668, 1, 379],
])(
  'keeps captured forward arrivals clear of water and rock for campaign seed %s',
  (seed, level, budget) => {
    const world = generateWorld(OFFICIAL_BLOCKS, { seed });
    const { map } = worldLevelMap(world, level, { id: 'x', nameKey: 'x', budget });
    const solids = movementSolids(map);
    for (const point of map.spawnPoints.filter((spawn) => spawn.kind === 'capture')) {
      expect(
        solids.some((rect) =>
          circleOverlapsRect(point.position, DEFAULT_TUNING.soldier.wallRadius, rect),
        ),
        point.id,
      ).toBe(false);
    }
  },
);
