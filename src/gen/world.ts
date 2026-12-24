/**
 * (PHASE13-c/d) The world map: a board of blocks grown from both ends, carved into levels by its
 * terrain ([D89], [D101], [D102], [D107]–[D110]).
 *
 * 1. Grow (`grow.ts`): the enemy HQ in the top row, the player's start in the bottom row, the
 *    two sides taking turns placing blocks whose edges match tile for tile.
 * 2. Make sure there's a way from the start to the HQ: cut one where there isn't (a bridge over
 *    water, a pass through rocks, a breach in a wall), preferring open ground.
 * 3. Carve (`carve.ts`): levels are regions of walkable ground with borders along rivers, lakes
 *    and narrow places; big impassable areas belong to no level. Crossings join levels.
 * 4. Budgets rise in the order you'd meet the levels; the HQ's band gets more ([D86]).
 *
 * Pure and deterministic: same blocks and seed → same world.
 */
import { BLOCK_CELLS } from '../content/ground';
import { BLOCK_TUNING } from '../content/tuning';
import { createRng, nextFloat } from '../sim/core/rng';
import { mix } from './level';
import type { BlockDef } from './block';
import { blockTotalCost } from './budget';
import {
  boardTiles,
  breachPockets,
  bridgeIslands,
  carveBoard,
  fillGaps,
  type BoardTiles,
  type CarvedLevel,
  type Crossing,
} from './carve';
import { blockTiles, connect, growBoard, Palette, type GrownCell } from './grow';
import { clipBlock } from './region';
import {
  climatesForRegions,
  conditionsForLevel,
  type Climate,
  type LevelConditions,
} from './weather';

export interface WorldOptions {
  seed: number;
  cols?: number;
  rows?: number;
}

/** A level carved from the board: a region of walkable ground ([D109]). */
export interface WorldLevel extends CarvedLevel {
  kind: 'field' | 'base';
  climate: Climate;
  conditions: LevelConditions;
  /** Default enemy budget for this level. */
  budget: number;
  /** Everything on its ground at full strength. */
  maxBudget: number;
}

export interface GeneratedWorld {
  seed: number;
  cols: number;
  rows: number;
  grid: GrownCell[][];
  levels: WorldLevel[];
  warnings: string[];
  /** Tiles cut to join the start to the HQ ([D102]), as [row, col] of the board's tiles. */
  cut: [number, number][];
  tiles: BoardTiles;
  /** Level per board tile (-1: no level). */
  owner: Int16Array;
  crossings: Crossing[];
  /** The level holding the enemy HQ. */
  hq: number;
  /** Bridged islands' outposts ([y, x] board tiles): optional capture points ([D111]). */
  outposts: [number, number][];
  /** (PHASE17) Walled pockets breached into play ([D143]): a tile near each one's middle. */
  fortresses: [number, number][];
  /**
   * (PHASE23) Blocks' capture points kept on this board ([D172]): [y, x] board tiles. The rest
   * were too close to one of these.
   */
  captures: [number, number][];
}

export function generateWorld(pool: readonly BlockDef[], opts: WorldOptions): GeneratedWorld {
  if (pool.length === 0) throw new Error('generateWorld: no blocks');
  const t = BLOCK_TUNING.world;
  const cols = opts.cols ?? t.cols;
  const rows = opts.rows ?? t.rows;
  const rng = createRng(opts.seed);
  const { grid, warnings } = growBoard(new Palette(pool), { rows, cols }, rng);

  // A way from the start (bottom row) to the HQ (top row).
  const find = (side: GrownCell['side'], r: number) => grid[r]!.findIndex((g) => g.side === side);
  const startCol = Math.max(0, find('player', rows - 1));
  const hqCol = hqColumn(grid);
  const cut = connect(grid, blockTiles(rows - 1, startCol), blockTiles(0, hqCol));

  let tiles = boardTiles(grid);
  // Islands near the shore get a bridge, and an outpost to take ([D111]).
  const outposts = bridgeIslands(grid, tiles);
  if (outposts.length) tiles = boardTiles(grid);
  // (PHASE17) Walled bases get a way in, and are played ([D143]).
  const fortresses = breachPockets(grid, tiles);
  if (fortresses.length) tiles = boardTiles(grid);
  const carved = carveBoard(tiles, rng, bigFootprints(grid));
  const carving = renumbered(
    carved,
    openCrossings(apart(carved.crossings), carved.levels.length, warnings),
  );
  const { owner, crossings } = carving;
  const hq = levelAtBlock(owner, tiles.w, 0, hqCol, carving.levels.length);
  const topBand = Math.max(0, ...carving.levels.map((l) => l.band));
  const n = carving.levels.length;
  const climates = climatesForRegions(tiles.ground, tiles.w, owner, n);
  const filled = fillGaps(owner, tiles.w, tiles.h, BLOCK_TUNING.carve.gapFill);
  const levels: WorldLevel[] = carving.levels.map((lv) => {
    let maxBudget = 0;
    for (let br = 0; br < rows; br++) {
      for (let bc = 0; bc < cols; bc++) {
        const clipped = clipBlock(grid, owner, tiles.w, br, bc, lv.index, filled);
        if (clipped) maxBudget += blockTotalCost(clipped);
      }
    }
    const base = lv.band === topBand || lv.index === hq;
    const ramp = n > 1 ? lv.index / (n - 1) : 1;
    let perBlock = t.budgetPerBlockFirst + (t.budgetPerBlockLast - t.budgetPerBlockFirst) * ramp;
    if (base) perBlock *= t.baseBudgetBonus;
    const climate = climates[lv.index]!;
    return {
      ...lv,
      climate,
      conditions: conditionsForLevel(opts.seed, lv.index, climate),
      kind: base ? ('base' as const) : ('field' as const),
      budget: Math.round(Math.min(perBlock * lv.blocks, maxBudget)),
      maxBudget,
    };
  });
  return {
    seed: opts.seed,
    cols,
    rows,
    grid,
    levels,
    warnings,
    cut,
    tiles,
    owner,
    crossings,
    hq,
    outposts,
    fortresses,
    captures: keptCaptures(grid, opts.seed, [
      ...crossings.flatMap((c) => [c.atA, c.atB]),
      ...hqFlagTile(grid, hqCol),
    ]),
  };
}

/**
 * (PHASE23, [D175]) Ways in and out of one level that bunch at a corner (closer than
 * `carve.minWayGap` tiles): the one to the later level goes, so you don't spawn by an exit. The
 * start (-1) counts as earliest. Unmarked crossings are left to `openCrossings`.
 */
function apart(all: Crossing[]): Crossing[] {
  const gap = BLOCK_TUNING.carve.minWayGap;
  const gone = new Set<Crossing>();
  const marked = all.filter((c) => c.entrance);
  const tileIn = (c: Crossing, lv: number) => (c.a === lv ? c.atA : c.atB);
  const other = (c: Crossing, lv: number) => (c.a === lv ? c.b : c.a);
  const levels = [...new Set(marked.flatMap((c) => [c.a, c.b]))].filter((l) => l >= 0);
  for (const lv of levels.sort((p, q) => p - q)) {
    const mine = marked.filter((c) => !gone.has(c) && (c.a === lv || c.b === lv));
    for (const p of mine) {
      for (const q of mine) {
        if (p === q || gone.has(p) || gone.has(q) || other(p, lv) === other(q, lv)) continue;
        const [py, px] = tileIn(p, lv);
        const [qy, qx] = tileIn(q, lv);
        if (Math.hypot(py - qy, px - qx) >= gap) continue;
        gone.add(other(p, lv) > other(q, lv) ? p : q);
      }
    }
  }
  return all.filter((c) => !gone.has(c));
}

/**
 * (PHASE23) The ways between levels ([D171]): crossings through a block's entrance. A level no
 * marked crossing reaches gets its widest crossing to a reached level opened (and a warning), so
 * a campaign can always go on.
 */
function openCrossings(all: Crossing[], levels: number, warnings: string[]): Crossing[] {
  const kept = new Set(all.filter((c) => c.entrance));
  const reached = new Set<number>([-1]);
  const spread = () => {
    for (let grew = true; grew;) {
      grew = false;
      for (const c of kept) {
        if (reached.has(c.a) !== reached.has(c.b)) {
          reached.add(c.a);
          reached.add(c.b);
          grew = true;
        }
      }
    }
  };
  spread();
  while (reached.size < levels + 1) {
    const way = all
      .filter((c) => !kept.has(c) && reached.has(c.a) !== reached.has(c.b))
      .sort((p, q) => q.width - p.width || p.a - q.a || p.b - q.b)[0];
    if (!way) break;
    kept.add(way);
    const [y, x] = reached.has(way.a) ? way.atB : way.atA;
    warnings.push(`tile row ${y} col ${x}: no entrance leads into this level; opened a way in`);
    spread();
  }
  return all.filter((c) => kept.has(c));
}

/**
 * (PHASE23) Levels numbered in the order you can reach them through the open crossings
 * ([D171]): each level touches an earlier one (or the start) through a way in, so "everything
 * before it is held" always gives it an entry. Ties keep the carving's order.
 */
function renumbered(
  carving: ReturnType<typeof carveBoard>,
  crossings: Crossing[],
): ReturnType<typeof carveBoard> {
  const count = carving.levels.length;
  const depth = new Array<number>(count).fill(Infinity);
  let front = [-1];
  for (let d = 0; front.length; d++) {
    const next: number[] = [];
    for (const c of crossings) {
      for (const [from, to] of [
        [c.a, c.b],
        [c.b, c.a],
      ] as const) {
        if (front.includes(from) && to >= 0 && depth[to] === Infinity) {
          depth[to] = d;
          next.push(to);
        }
      }
    }
    front = next;
  }
  const order = Array.from({ length: count }, (_, i) => i).sort(
    (p, q) => depth[p]! - depth[q]! || p - q,
  );
  const to = new Int16Array(count);
  order.forEach((old, neu) => (to[old] = neu));
  const owner = carving.owner.map((o) => (o >= 0 ? to[o]! : o));
  return {
    ...carving,
    owner,
    levels: order.map((old, neu) => ({ ...carving.levels[old]!, index: neu })),
    crossings: crossings.map((c) => ({
      ...c,
      a: c.a >= 0 ? to[c.a]! : c.a,
      b: c.b >= 0 ? to[c.b]! : c.b,
    })),
  };
}

/**
 * (PHASE23) Which blocks' capture points stay ([D172]): all of them, in a seeded order, except
 * any closer than `carve.captureSpacingBlocks` blocks to one already kept.
 */
function keptCaptures(
  grid: GrownCell[][],
  seed: number,
  /** Ways in and out of levels and the HQ's flag ([y, x] board tiles): none near these. */
  ways: readonly (readonly [number, number])[],
): [number, number][] {
  const n = BLOCK_CELLS;
  const all: [number, number][] = [];
  grid.forEach((row, br) =>
    row.forEach((cell, bc) => {
      for (const it of cell.placed.items) {
        if (it.kind === 'capture') {
          all.push([br * n + Math.floor(it.at[1]), bc * n + Math.floor(it.at[0])]);
        }
      }
    }),
  );
  const rng = createRng(mix(seed, 0xc4a7));
  for (let i = all.length - 1; i > 0; i--) {
    const j = Math.floor(nextFloat(rng) * (i + 1));
    [all[i], all[j]] = [all[j]!, all[i]!];
  }
  const min = BLOCK_TUNING.carve.captureSpacingBlocks * n;
  const fromWay = BLOCK_TUNING.carve.captureFromWayTiles;
  const out: [number, number][] = [];
  for (const p of all) {
    if (ways.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < fromWay)) continue;
    if (out.every((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) >= min)) out.push(p);
  }
  return out.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
}

/** Where the HQ's flag goes ([y, x] board tiles): its block's objective slot, or its middle. */
function hqFlagTile(grid: GrownCell[][], hqCol: number): [number, number][] {
  const n = BLOCK_CELLS;
  const cell = grid[0]?.[hqCol];
  if (!cell) return [];
  const slot = cell.placed.items.find((i) => i.kind === 'objective');
  const [x, y] = slot && 'at' in slot ? slot.at : [n / 2, n / 2];
  return [[Math.floor(y), hqCol * n + Math.floor(x)]];
}

/** (PHASE22) Each big block's footprint in board tiles, once. */
function bigFootprints(grid: GrownCell[][]): { x: number; y: number; w: number; h: number }[] {
  const n = BLOCK_CELLS;
  const seen = new Set<number>();
  const out: { x: number; y: number; w: number; h: number }[] = [];
  for (const row of grid) {
    for (const cell of row) {
      const b = cell.big;
      if (!b || seen.has(b.id)) continue;
      seen.add(b.id);
      out.push({ x: b.c * n, y: b.r * n, w: b.w * n, h: b.h * n });
    }
  }
  return out;
}

/** The top row's HQ block (else its first enemy block). */
function hqColumn(grid: GrownCell[][]): number {
  const row = grid[0] ?? [];
  const hq = row.findIndex((g) => g.block.role === 'hq');
  return hq >= 0
    ? hq
    : Math.max(
        0,
        row.findIndex((g) => g.side === 'enemy'),
      );
}

/** The level holding most of a block's walkable ground (the last level if none). */
function levelAtBlock(owner: Int16Array, w: number, br: number, bc: number, count: number): number {
  const n = BLOCK_CELLS;
  const votes = new Map<number, number>();
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const lv = owner[(br * n + y) * w + bc * n + x]!;
      if (lv >= 0) votes.set(lv, (votes.get(lv) ?? 0) + 1);
    }
  }
  let best = count - 1;
  let most = 0;
  for (const [lv, v] of [...votes].sort((a, b) => a[0] - b[0])) {
    if (v > most) {
      most = v;
      best = lv;
    }
  }
  return best;
}

export { worldLevelMap } from './region';
