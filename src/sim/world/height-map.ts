/**
 * ([Q94], prototype) Painted heights: one height per tile, apart from what the ground is made of, in
 * half steps from -2 to +3. Neighbours up to half a step apart are a slope; more than that is a
 * cliff. Nothing but the drawing reads this yet.
 */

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

/** Height of a tile in steps. Off the map: that of the nearest tile. */
export function tileHeight(grid: HeightGrid, col: number, row: number): number {
  const line = grid.rows[Math.max(0, Math.min(grid.rows.length - 1, row))] ?? '';
  const i = HEIGHT_LETTERS.indexOf(line[Math.max(0, Math.min(line.length - 1, col))] ?? '.');
  return i < 0 ? 0 : (i - LEVEL) / 2;
}

const SLOPE = 0.5;

/**
 * Height in steps at a point. The four tiles around it vote by how near they are; those joined by
 * slopes vote together and blend, so slopes are smooth, cliffs sharp and their corners cut.
 */
export function paintedHeight(grid: HeightGrid, x: number, y: number): number {
  const u = x / grid.cellSize - 0.5;
  const v = y / grid.cellSize - 0.5;
  const c = Math.floor(u);
  const r = Math.floor(v);
  const fx = u - c;
  const fy = v - r;
  const h = [
    tileHeight(grid, c, r),
    tileHeight(grid, c + 1, r),
    tileHeight(grid, c, r + 1),
    tileHeight(grid, c + 1, r + 1),
  ];
  if (h[0] === h[1] && h[0] === h[2] && h[0] === h[3]) return h[0]!;
  const w = [(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy];
  const group = [0, 1, 2, 3];
  for (let a = 0; a < 4; a++)
    for (let b = a + 1; b < 4; b++) {
      if (Math.abs(h[a]! - h[b]!) > SLOPE || group[a] === group[b]) continue;
      const [from, to] = [group[b], group[a]!];
      for (let i = 0; i < 4; i++) if (group[i] === from) group[i] = to;
    }
  let best = 0;
  let height = h[0]!;
  for (let g = 0; g < 4; g++) {
    let votes = 0;
    let sum = 0;
    for (let i = 0; i < 4; i++) {
      if (group[i] !== g) continue;
      votes += w[i]!;
      sum += w[i]! * h[i]!;
    }
    if (votes > best + 1e-9) {
      best = votes;
      height = sum / votes;
    }
  }
  return height;
}
