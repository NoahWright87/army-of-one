/**
 * High ground ([D304]): how high a place is, and what being higher than someone is worth. Two things
 * are high:
 * - **Hills** (`map.hills`): you walk up them from any side. The height rises over
 *   `elevation.slope` from the edge to a flat top.
 * - **Raised ground** (`map.raisedGround`: towers, wall walks, cliffs): high right up to its edge,
 *   which nobody walks over; a ladder leads up.
 *
 * Everything reads one share, 0 (level ground) to 1 (`elevation.full` or more): your own for how far
 * you see and shoot (`heightShare`), and the difference to whoever you look or shoot at for how
 * little their cover and concealment help them (`heightOver`). A hill doesn't hide what's behind it.
 */
import type { Tuning } from '../../content/tuning';
import type { Vec2 } from '../core/vec';
import { depthInRect, rectContains, type MapDef } from './map';

export type ElevationTuning = Tuning['elevation'];
type HighGround = Pick<MapDef, 'raisedGround' | 'hills'>;

/** Height of the ground at `p` in world units; 0 is level ground. */
export function heightAt(map: HighGround, t: ElevationTuning, p: Vec2): number {
  let high = 0;
  for (const r of map.raisedGround ?? []) if (rectContains(r, p)) high = Math.max(high, t.raised);
  for (const { rect, height } of map.hills ?? []) {
    const depth = depthInRect(p, rect);
    if (depth <= 0) continue;
    // A small hill still reaches its top in the middle.
    const slope = Math.min(t.slope, rect.w / 2, rect.h / 2);
    high = Math.max(high, (height ?? t.hill) * Math.min(1, depth / slope));
  }
  return high;
}

/**
 * ([D309]) × speed for going up a hill from `p` in direction `dir` (any length): `uphillSpeed`
 * straight up the slope, less of it at a slant, none along it, down it or on the flat.
 */
export function climbSpeed(
  map: Pick<MapDef, 'hills'> | undefined,
  t: ElevationTuning,
  p: Vec2,
  dir: Vec2,
): number {
  const length = Math.hypot(dir.x, dir.y);
  if (!map?.hills?.length || length === 0) return 1;
  const hills = { hills: map.hills };
  const ahead = { x: p.x + dir.x / length, y: p.y + dir.y / length };
  const steepness = (heightAt(hills, t, ahead) - heightAt(hills, t, p)) / (t.hill / t.slope);
  return withHeight(Math.max(0, Math.min(1, steepness)), t.uphillSpeed);
}

/** How high `p` is, 0..1. */
export function heightShare(map: HighGround, t: ElevationTuning, p: Vec2): number {
  return Math.min(1, heightAt(map, t, p) / t.full);
}

/** How far `from` is above `to`, 0..1 (0: level with it, or below). */
export function heightOver(map: HighGround, t: ElevationTuning, from: Vec2, to: Vec2): number {
  if (!map.raisedGround?.length && !map.hills?.length) return 0;
  const up = heightAt(map, t, from);
  return up > 0 ? Math.max(0, Math.min(1, (up - heightAt(map, t, to)) / t.full)) : 0;
}

/** A bonus of × `multiplier` at full height, for `share` of it. */
export function withHeight(share: number, multiplier: number): number {
  return 1 + share * (multiplier - 1);
}
