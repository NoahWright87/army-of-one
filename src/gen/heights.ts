/**
 * ([D315]) Heights on a board of blocks: which neighbouring tiles you can't walk between because
 * the cliff is too high to climb, and the ramps cut where there's no way round one ([D102]).
 */
import { BLOCK_CELLS } from '../content/ground';
import { heightLetter, letterSteps } from '../sim/world/height-map';
import type { BlockDef } from './block';

type Cells = readonly (readonly { placed: BlockDef }[])[];

/** The highest cliff soldiers climb, in steps ([D311]). */
export const CLIMB = 1;
const SLOPE = 0.5;

/** Every tile's height in steps, row by row; null: the whole board is level. */
export function boardSteps(grid: Cells): Float32Array | null {
  if (!grid.some((row) => row.some((c) => c.placed.heights))) return null;
  const n = BLOCK_CELLS;
  const w = (grid[0]?.length ?? 0) * n;
  const out = new Float32Array(w * grid.length * n);
  grid.forEach((row, br) =>
    row.forEach(({ placed }, bc) =>
      placed.heights?.forEach((line, y) => {
        for (let x = 0; x < n; x++) out[(br * n + y) * w + bc * n + x] = letterSteps(line[x]!);
      }),
    ),
  );
  return out;
}

/** Is there a cliff between neighbouring tiles `i` and `j` that nobody can climb? */
export const tooSteep = (steps: Float32Array | null, i: number, j: number): boolean =>
  !!steps && Math.abs(steps[i]! - steps[j]!) > CLIMB;

/**
 * Ramps through every cliff too high to climb along `path` (tiles, each next to the last): the
 * higher side is dug down to a slope, three tiles wide. Returns the new heights by tile.
 */
export function cutRamps(
  steps: Float32Array,
  path: readonly number[],
  beside: (i: number) => readonly number[],
): Map<number, number> {
  const out = new Map<number, number>();
  const now = path.map((i) => steps[i]!);
  // Forwards then backwards: up from the foot of each cliff, no steeper than a slope.
  for (const back of [false, true]) {
    let ramp = Infinity;
    for (let n = 0; n < path.length; n++) {
      const k = back ? path.length - 1 - n : n;
      const last = back ? k + 1 : k - 1;
      if (n > 0 && steps[path[k]!]! - steps[path[last]!]! > CLIMB)
        ramp = Math.min(ramp, steps[path[last]!]!);
      ramp += SLOPE;
      if (ramp < steps[path[k]!]!) now[k] = Math.min(now[k]!, ramp);
      else ramp = Infinity;
    }
  }
  const onPath = new Set(path);
  path.forEach((i, k) => {
    if (now[k] === steps[i]) return;
    out.set(i, now[k]!);
    for (const j of beside(i)) {
      if (onPath.has(j) || steps[j]! <= now[k]!) continue;
      out.set(j, Math.min(out.get(j) ?? Infinity, now[k]!));
    }
  });
  return out;
}

/** A block's heights with some tiles (row, column) changed. */
export function withHeights(
  block: BlockDef,
  changed: readonly (readonly [row: number, col: number, steps: number])[],
): BlockDef {
  const rows = (block.heights ?? block.ground.map((r) => '.'.repeat(r.length))).map((r) => [...r]);
  for (const [r, c, steps] of changed) rows[r]![c] = heightLetter(steps);
  return { ...block, heights: rows.map((r) => r.join('')) };
}
