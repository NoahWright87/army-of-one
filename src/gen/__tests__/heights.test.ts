/** ([D315]) Blocks with heights: they join where they're as high, and the hills reach the battle. */
import { describe, expect, it } from 'vitest';
import { BLOCK_CELLS } from '../../content/ground';
import { cliffsOf, letterSteps, tileHeight } from '../../sim/world/height-map';
import { validateMap } from '../../sim/world/map';
import { sliceBlock } from '../big';
import { newBlock, type BlockDef } from '../block';
import { boardTiles } from '../carve';
import { countFits, edgesMatch, EdgeMatcher, readProfile } from '../edges';
import { sidePassable, sidePieceSets, sideProfile, sideProfiles } from '../edges';
import { blockTiles, connect, growBoard, Palette, type GrownCell } from '../grow';
import { createRng } from '../../sim/core/rng';
import { cutRamps, tooSteep } from '../heights';
import { buildLevelMap, generateLevel } from '../level';
import { orientBlock, ORIENTATIONS } from '../transform';
import { worldLevelOrigin } from '../region';
import { generateWorld, worldLevelMap } from '../world';

const N = BLOCK_CELLS;
/** A grass block with a height for each row, north first. */
const block = (id: string, row: (y: number) => string, more: Partial<BlockDef> = {}): BlockDef => ({
  ...newBlock(id, id),
  heights: Array.from({ length: N }, (_, y) => row(y).repeat(N / row(y).length)),
  ...more,
});
const flat = (id: string, more: Partial<BlockDef> = {}): BlockDef => ({
  ...newBlock(id, id),
  ...more,
});
const high = block('high', () => '2');
/** Up from level in the south to one step in the north, by a slope. */
const slope = block('slope', (y) => (y < 7 ? '2' : y === 7 ? '1' : '.'));
/** The same slope round a corner, high in the north-east: a hill's outside and inside corners. */
const corner = (id: string, inside: boolean) => {
  const up = (k: number) => (k < 7 ? 2 : k === 7 ? 1 : 0);
  const both = inside ? Math.max : Math.min;
  const row = (y: number) =>
    Array.from({ length: N }, (_, x) => '.12'[both(up(y), up(N - 1 - x))]).join('');
  return block(id, row);
};
/** Three steps up with cliffs, right across the block. */
const wall = block('wall', (y) => (y >= 5 && y < 10 ? '6' : '.'));

const cell = (b: BlockDef): GrownCell =>
  ({
    block: b,
    o: 0,
    placed: b,
    edges: sideProfiles(b),
    fit: 'exact',
    side: 'player',
  }) as GrownCell;

describe('edges with heights', () => {
  it('join where they are as high, give or take one place', () => {
    const side = (b: BlockDef, s: 'n' | 's') => sideProfile(b, s);
    expect(edgesMatch(side(slope, 'n'), side(high, 's'))).toBe(true);
    expect(edgesMatch(side(slope, 'n'), side(flat('f'), 's'))).toBe(false);
    expect(edgesMatch(side(slope, 's'), side(flat('f'), 'n'))).toBe(true);
    const hill = (at: number) => {
      const row = [...'.'.repeat(N)].map((c, i) => (i >= at && i < at + 4 ? '1' : c)).join('');
      return side(
        block('h', () => row),
        'n',
      );
    };
    const opposite = (p: string) => [...p].reverse().join('');
    expect(edgesMatch(hill(4), opposite(hill(5)))).toBe(true);
    expect(edgesMatch(hill(4), opposite(hill(6)))).toBe(false);
  });

  it('level heights change nothing; high ground is still ground', () => {
    const level = block('l', () => '.');
    expect(sideProfiles(level)).toEqual(sideProfiles(flat('f')));
    expect(sidePassable(sideProfile(high, 'n'))).toBe(true);
    expect(
      sidePassable(sideProfile({ ...high, ground: high.ground.map(() => 'W'.repeat(N)) }, 'n')),
    ).toBe(false);
    expect(readProfile(sideProfile(high, 'n'))).toEqual({
      ground: 'G'.repeat(N),
      heights: '2'.repeat(N),
    });
    expect(readProfile('GGR')).toEqual({ ground: 'GGR', heights: null });
  });

  it("count in the editor's number of blocks that fit", () => {
    const pool = ORIENTATIONS.map((o) => sidePieceSets(orientBlock(flat('f'), o)));
    expect(countFits(high, pool, new EdgeMatcher())).toEqual({ n: 0, e: 0, s: 0, w: 0 });
    expect(countFits(slope, pool, new EdgeMatcher())).toMatchObject({ n: 0, s: pool.length });
  });

  it("a big block's slices keep their own part of them", () => {
    const rows = Array.from({ length: N }, () => '.'.repeat(N) + '3'.repeat(N));
    const [left, right] = sliceBlock({ ...newBlock('big', 'big', 2 * N, N), heights: rows })[0]!;
    expect(left!.heights!.every((r) => r === '.'.repeat(N))).toBe(true);
    expect(right!.heights!.every((r) => r === '3'.repeat(N))).toBe(true);
  });
});

describe('boards with heights', () => {
  const pool = [
    flat('start', { role: 'start' }),
    flat('hq', { role: 'hq' }),
    flat('flat'),
    slope,
    high,
    corner('outside', false),
    corner('inside', true),
  ];

  it('grow with no jump at any seam, and use the hills', () => {
    let hills = 0;
    for (let seed = 1; seed <= 8; seed++) {
      const { grid } = growBoard(new Palette(pool), { rows: 5, cols: 4 }, createRng(seed));
      const { w, h, steps } = boardTiles(grid);
      if (!steps) continue;
      hills++;
      for (let i = 0; i < w * h; i++) {
        if (i % w < w - 1) expect(Math.abs(steps[i]! - steps[i + 1]!)).toBeLessThanOrEqual(0.5);
        if (i + w < w * h) expect(Math.abs(steps[i]! - steps[i + w]!)).toBeLessThanOrEqual(0.5);
      }
    }
    expect(hills).toBeGreaterThan(4);
  });

  it('their heights are in the battle, tile for tile, in levels and the campaign', () => {
    const level = generateLevel(pool.slice(3), {
      seed: 3,
      id: 'l',
      nameKey: 'x',
      rows: 3,
      cols: 2,
    });
    expect(level.reachable).toBe(true);
    expect(level.map.heights!.rows).toHaveLength(level.map.ground!.rows.length);
    validateMap(level.map); // throws

    const world = generateWorld(pool, { seed: 2, rows: 6, cols: 4 });
    const { w, steps } = world.tiles;
    let seen = 0;
    for (const lv of world.levels) {
      const { map, reachable } = worldLevelMap(world, lv.index, { id: 'w', nameKey: 'x' });
      expect(reachable).toBe(true);
      if (!map.heights) continue;
      seen++;
      const { x: x0, y: y0 } = worldLevelOrigin(lv);
      for (let y = 0; y < lv.box.h; y++)
        for (let x = 0; x < lv.box.w; x++) {
          const [bx, by] = [lv.box.x + x, lv.box.y + y];
          expect(tileHeight(map.heights, bx - x0, by - y0)).toBe(steps![by * w + bx]);
        }
    }
    expect(seen).toBeGreaterThan(0);
  });
});

describe('cliffs too high to climb', () => {
  it('get a ramp where they are the only way on', () => {
    const grid = [[cell(flat('a'))], [cell(wall)], [cell(flat('b'))]];
    const before = boardTiles(grid);
    expect(before.walk[0]).toBe(0);
    const cut = connect(grid, blockTiles(2, 0), blockTiles(0, 0));
    expect(cut.length).toBeGreaterThan(0);
    const after = boardTiles(grid);
    expect(after.walk[0]).toBe(1);
    // The rest of the wall still stands.
    const rows = grid[1]![0]!.placed.heights!;
    expect(rows.join('').split('6').length - 1).toBeGreaterThan(5 * (N - 4));
  });

  it('stop a level from counting as reachable, and it is then cut open', () => {
    const grid = [[cell(wall)]];
    const { map, reachable, cut } = buildLevelMap(grid, {
      ...{ id: 'x', nameKey: 'x', seed: 1, budget: 0 },
    });
    expect(cut).toBeGreaterThan(0);
    expect(reachable).toBe(true);
    expect(cliffsOf(map.heights).walls.length).toBeGreaterThan(0);
  });

  it('a one-step cliff is climbed, not cut', () => {
    const ledge = block('ledge', (y) => (y < 7 ? '2' : '.'));
    const grid = [[cell(ledge)], [cell(flat('b'))]];
    expect(connect(grid, blockTiles(1, 0), [[0, 0]])).toEqual([]);
    expect(boardTiles(grid).walk[0]).toBe(1);
  });

  it('ramps leave nothing too steep on the way, whatever the ground is like', () => {
    const rng = [7, 3, 9, 1, 4, 8, 2, 6, 5, 0, 10];
    for (let k = 1; k < 200; k++) {
      const steps = Float32Array.from({ length: 24 }, (_, i) =>
        letterSteps('dcba.123456'[rng[(i * k + i * i + k) % rng.length]!]!),
      );
      const path = Array.from(steps, (_, i) => i);
      for (const [i, h] of cutRamps(steps, path, () => [])) {
        expect(h).toBeLessThan(steps[i]!);
        steps[i] = h;
      }
      for (let i = 1; i < steps.length; i++) expect(tooSteep(steps, i - 1, i)).toBe(false);
    }
  });
});
