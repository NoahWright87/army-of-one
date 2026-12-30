/**
 * ([D311]) Painted heights: one height per tile, apart from what the ground is made of, in half
 * steps from -2 to +3. Neighbours up to half a step apart are a slope; more than that is a cliff.
 * What heights do is `elevation.ts` and `ledge.ts`; what they look like, `render/terrain/relief.ts`.
 */
import type { Rect } from './map';

/** Rows (north first) of one letter per tile: see `HEIGHT_LETTERS`. */
export interface HeightGrid {
  cellSize: number;
  rows: string[];
}

/** Lowest to highest, half a step each: `d` is -2, `.` is level ground, `6` is +3. */
export const HEIGHT_LETTERS = 'dcba.123456';
const LEVEL = HEIGHT_LETTERS.indexOf('.');

/** The letter for a height in steps (rounded to half steps, kept within -2..+3). */
export function heightLetter(steps: number): string {
  const i = Math.round(steps * 2) + LEVEL;
  return HEIGHT_LETTERS[Math.max(0, Math.min(HEIGHT_LETTERS.length - 1, i))]!;
}

/** The height a letter stands for, in steps. */
export function letterSteps(letter: string): number {
  const i = HEIGHT_LETTERS.indexOf(letter);
  return i < 0 ? 0 : (i - LEVEL) / 2;
}

/** Height of a tile in steps. Off the map: that of the nearest tile. */
export function tileHeight(grid: HeightGrid, col: number, row: number): number {
  const line = grid.rows[Math.max(0, Math.min(grid.rows.length - 1, row))] ?? '';
  return letterSteps(line[Math.max(0, Math.min(line.length - 1, col))] ?? '.');
}

/** Neighbours this far apart (steps) are a slope. */
const SLOPE = 0.5;

/** Which of a 2 × 2 of tiles slopes join, directly or through each other: a group number for each. */
function groups(h: readonly number[]): number[] {
  const group = [0, 1, 2, 3];
  for (let a = 0; a < 4; a++)
    for (let b = a + 1; b < 4; b++) {
      if (Math.abs(h[a]! - h[b]!) > SLOPE || group[a] === group[b]) continue;
      const [from, to] = [group[b], group[a]!];
      for (let i = 0; i < 4; i++) if (group[i] === from) group[i] = to;
    }
  return group;
}

/** The 2 × 2 of tiles whose first is (`c`, `r`). */
const quad = (grid: HeightGrid, c: number, r: number) => [
  tileHeight(grid, c, r),
  tileHeight(grid, c + 1, r),
  tileHeight(grid, c, r + 1),
  tileHeight(grid, c + 1, r + 1),
];

/**
 * Height in steps at a point: that of its tile, blended with the neighbours that slopes join it to.
 * So slopes are smooth, and cliffs run exactly along the tiles' edges (`cliffsOf`).
 */
export function paintedHeight(grid: HeightGrid, x: number, y: number): number {
  const u = x / grid.cellSize - 0.5;
  const v = y / grid.cellSize - 0.5;
  const c = Math.floor(u);
  const r = Math.floor(v);
  const fx = u - c;
  const fy = v - r;
  const h = quad(grid, c, r);
  if (h[0] === h[1] && h[0] === h[2] && h[0] === h[3]) return h[0]!;
  const w = [(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy];
  const group = groups(h);
  const own = group[(fx >= 0.5 ? 1 : 0) + (fy >= 0.5 ? 2 : 0)];
  let weight = 0;
  let sum = 0;
  for (let i = 0; i < 4; i++) {
    if (group[i] !== own) continue;
    weight += w[i]!;
    sum += w[i]! * h[i]!;
  }
  return sum / weight;
}

export interface Cliffs {
  /** One whole step: soldiers can climb it, up or down ([D311]). */
  ledges: Rect[];
  /** Higher: nobody gets up or down it. */
  walls: Rect[];
}

const known = new WeakMap<HeightGrid, Cliffs>();
const NONE: Cliffs = { ledges: [], walls: [] };

/** The cliffs of a map's painted heights, as thin rects along the tiles' edges. */
export function cliffsOf(grid: HeightGrid | undefined): Cliffs {
  if (!grid) return NONE;
  let out = known.get(grid);
  if (!out) known.set(grid, (out = findCliffs(grid)));
  return out;
}

function findCliffs(grid: HeightGrid): Cliffs {
  const out: Cliffs = { ledges: [], walls: [] };
  const rows = grid.rows.length;
  const cols = Math.max(0, ...grid.rows.map((r) => r.length));
  const half = grid.cellSize / 2;
  /** Follows one line of tile edges, half a tile at a time, and joins what belongs together. */
  const line = (
    halves: number,
    dropAt: (k: number) => number,
    rect: (a: number, b: number) => Rect,
  ) => {
    let from = 0;
    let kind: keyof Cliffs | null = null;
    for (let k = 0; k <= halves; k++) {
      const drop = k < halves ? dropAt(k) : 0;
      const next = drop > 1 ? 'walls' : drop > SLOPE ? 'ledges' : null;
      if (next === kind) continue;
      if (kind) out[kind].push(rect(from * half, k * half));
      from = k;
      kind = next;
    }
  };
  /** How high the cliff is between tiles `a` and `b` of a 2 × 2; 0 where a slope joins them. */
  const drop = (h: readonly number[], a: number, b: number) => {
    const g = groups(h);
    return g[a] === g[b] ? 0 : Math.abs(h[a]! - h[b]!);
  };
  // Each half of a tile's edge belongs to the 2 × 2 round its nearest corner.
  for (let c = 0; c + 1 < cols; c++) {
    const x = (c + 1) * grid.cellSize;
    line(
      rows * 2,
      (k) => {
        const r = k >> 1;
        return k % 2 === 0 ? drop(quad(grid, c, r - 1), 2, 3) : drop(quad(grid, c, r), 0, 1);
      },
      (a, b) => ({ x: x - 1, y: a, w: 2, h: b - a }),
    );
  }
  for (let r = 0; r + 1 < rows; r++) {
    const y = (r + 1) * grid.cellSize;
    line(
      cols * 2,
      (k) => {
        const c = k >> 1;
        return k % 2 === 0 ? drop(quad(grid, c - 1, r), 1, 3) : drop(quad(grid, c, r), 0, 2);
      },
      (a, b) => ({ x: a, y: y - 1, w: b - a, h: 2 }),
    );
  }
  return out;
}
