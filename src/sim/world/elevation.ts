/**
 * High ground ([D304]): how high a place is, and what being higher than someone is worth. Three
 * things are high (or low):
 * - **Painted heights** (`map.heights`, [D311]): slopes and cliffs, tile by tile.
 * - **Hills** (`map.hills`): you walk up them from any side. The height rises over
 *   `elevation.slope` from the edge to a flat top.
 * - **Raised ground** (`map.raisedGround`: towers, wall walks, cliffs): high right up to its edge,
 *   which nobody walks over; a ladder leads up.
 *
 * Everything reads one share, 0 (level ground) to 1 (`elevation.full` or more): your own for how far
 * you see and shoot (`heightShare`), and the difference to whoever you look or shoot at for how
 * little their cover and concealment help them (`heightOver`). Hills and painted heights hide, and
 * stop bullets for, what's behind them (`terrainClear`).
 */
import type { Tuning } from '../../content/tuning';
import type { Vec2 } from '../core/vec';
import { paintedHeight, type HeightGrid } from './height-map';
import { depthInRect, rectContains, type HillDef, type MapDef } from './map';

export type ElevationTuning = Tuning['elevation'];
type HighGround = Pick<MapDef, 'raisedGround' | 'hills' | 'heights'>;

/** Height of the ground at `p` in world units; 0 is level ground, less is below it. */
export function heightAt(map: HighGround, t: ElevationTuning, p: Vec2): number {
  for (const r of map.raisedGround ?? [])
    if (rectContains(r, p)) return Math.max(t.raised, terrainAt(map, t, p));
  return terrainAt(map, t, p);
}

/** The same without towers and the like: the lie of the land. */
function terrainAt(map: HighGround, t: ElevationTuning, p: Vec2): number {
  const painted = map.heights ? paintedHeight(map.heights, p.x, p.y) * t.step : 0;
  return map.hills?.length ? Math.max(painted, hillAt(map.hills, t, p)) : painted;
}

function hillAt(hills: readonly HillDef[], t: ElevationTuning, p: Vec2): number {
  let high = 0;
  for (const { rect, height } of hills) {
    const depth = depthInRect(p, rect);
    if (depth <= 0) continue;
    // A small hill still reaches its top in the middle.
    const slope = Math.min(t.slope, rect.w / 2, rect.h / 2);
    high = Math.max(high, (height ?? t.hill) * Math.min(1, depth / slope));
  }
  return high;
}

/** Does the land itself go up and down here (so it can hide things)? */
export function hasTerrain(map: HighGround): boolean {
  return !!map.heights || !!map.hills?.length;
}

/** World units between the points where the lie of the land is looked at along a line. */
export const TERRAIN_STEP = 8;

/** The land's heights every `TERRAIN_STEP`, kept per map: lines of sight ask for thousands. */
interface Relief {
  cols: number;
  rows: number;
  high: Float32Array;
  step: number;
  hill: number;
  slope: number;
}
const reliefs = new WeakMap<object, Relief>();

function reliefOf(map: HighGround & Partial<Pick<MapDef, 'width' | 'height'>>, t: ElevationTuning) {
  const key: object = map.heights ?? map.hills!;
  const last = reliefs.get(key);
  if (last && last.step === t.step && last.hill === t.hill && last.slope === t.slope) return last;
  const [w, h] = extentOf(map);
  const cols = Math.max(1, Math.ceil(w / TERRAIN_STEP));
  const rows = Math.max(1, Math.ceil(h / TERRAIN_STEP));
  const high = new Float32Array(cols * rows);
  const p = { x: 0, y: 0 };
  for (let r = 0, i = 0; r < rows; r++)
    for (let c = 0; c < cols; c++, i++) {
      p.x = (c + 0.5) * TERRAIN_STEP;
      p.y = (r + 0.5) * TERRAIN_STEP;
      high[i] = terrainAt(map, t, p);
    }
  const made = { cols, rows, high, step: t.step, hill: t.hill, slope: t.slope };
  reliefs.set(key, made);
  return made;
}

function extentOf(map: HighGround): [number, number] {
  let w = 0;
  let h = 0;
  if (map.heights) {
    const { rows, cellSize } = map.heights;
    w = Math.max(...rows.map((r) => r.length)) * cellSize;
    h = rows.length * cellSize;
  }
  for (const { rect } of map.hills ?? []) {
    w = Math.max(w, rect.x + rect.w);
    h = Math.max(h, rect.y + rect.h);
  }
  return [w, h];
}

/** A quick look at the lie of the land (world units), to the nearest `TERRAIN_STEP`. */
export function terrainLookup(
  map: HighGround,
  t: ElevationTuning,
): (x: number, y: number) => number {
  const { cols, rows, high } = reliefOf(map, t);
  return (x, y) => {
    const c = Math.floor(x / TERRAIN_STEP);
    const r = Math.floor(y / TERRAIN_STEP);
    return c < 0 || r < 0 || c >= cols || r >= rows ? 0 : high[r * cols + c]!;
  };
}

/**
 * ([D311]) Can someone at `from` and someone at `to` see (and shoot) each other over the land
 * between them? The same both ways: eye to eye, `elevation.eyes` over the ground each stands on.
 */
export function terrainClear(map: HighGround, t: ElevationTuning, from: Vec2, to: Vec2): boolean {
  if (!hasTerrain(map)) return true;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const n = Math.floor(Math.hypot(dx, dy) / TERRAIN_STEP);
  if (n < 2) return true;
  const at = terrainLookup(map, t);
  const a = heightAt(map, t, from) + t.eyes;
  const b = heightAt(map, t, to) + t.eyes;
  for (let i = 1; i < n; i++) {
    const k = i / n;
    if (at(from.x + dx * k, from.y + dy * k) > a + (b - a) * k) return false;
  }
  return true;
}

/**
 * ([D309]) × speed for going up a slope from `p` in direction `dir` (any length): `uphillSpeed`
 * straight up it, less of it at a slant, none along it, down it or on the flat.
 */
export function climbSpeed(
  map: Pick<MapDef, 'hills' | 'heights'> | undefined,
  t: ElevationTuning,
  p: Vec2,
  dir: Vec2,
): number {
  const length = Math.hypot(dir.x, dir.y);
  if (!map || length === 0) return 1;
  const ahead = { x: p.x + dir.x / length, y: p.y + dir.y / length };
  let steepness = 0;
  if (map.hills?.length)
    steepness = (hillAt(map.hills, t, ahead) - hillAt(map.hills, t, p)) / (t.hill / t.slope);
  if (map.heights) {
    const rise = paintedRise(map.heights, p, ahead);
    // Half a step over a tile is a plain slope. (A cliff is climbed: `ledge.ts`.)
    if (rise < CLIFF_RISE) steepness = Math.max(steepness, rise * 2 * map.heights.cellSize);
  }
  return withHeight(Math.max(0, Math.min(1, steepness)), t.uphillSpeed);
}

/** Steps higher at once than any slope gets in a world unit. */
const CLIFF_RISE = 0.2;
const paintedRise = (grid: HeightGrid, from: Vec2, to: Vec2) =>
  paintedHeight(grid, to.x, to.y) - paintedHeight(grid, from.x, from.y);

/** How high `p` is, 0 (level ground, or below it) to 1. */
export function heightShare(map: HighGround, t: ElevationTuning, p: Vec2): number {
  return Math.max(0, Math.min(1, heightAt(map, t, p) / t.full));
}

/** How far `from` is above `to`, 0..1 (0: level with it, or below). */
export function heightOver(map: HighGround, t: ElevationTuning, from: Vec2, to: Vec2): number {
  if (!map.raisedGround?.length && !hasTerrain(map)) return 0;
  return Math.max(0, Math.min(1, (heightAt(map, t, from) - heightAt(map, t, to)) / t.full));
}

/** A bonus of × `multiplier` at full height, for `share` of it. */
export function withHeight(share: number, multiplier: number): number {
  return 1 + share * (multiplier - 1);
}
