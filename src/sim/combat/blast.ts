/**
 * (2026-12, [D193]) How much of a blast reaches a soldier: it falls off from the centre to the
 * edge (`tuning.blast.edgeShare` at the edge), each cover piece in the way absorbs its block share
 * (sandbags 50 %, ...), and a wall or rock in the way stops it. Vehicles take the full blast (their
 * armor does the work).
 */
import type { Vec2 } from '../core/vec';
import { isEligible, type SoldierState } from '../entities/soldier';
import { hullShelter } from '../entities/boat';
import { emit, type World } from '../state';
import { coverGrid, standingCover } from '../world/cover';
import { wallGrid } from '../world/rect-grid';
import type { Rect } from '../world/map';
import { terrainClear } from '../world/elevation';

export interface BlastReach {
  /** Share of the blast's damage that reaches it, 0..1 (0: outside, or sheltered entirely). */
  share: number;
  /** Something in the way took some or all of it (it felt it: a near miss). */
  sheltered: boolean;
}

/**
 * Applies a blast's soldier damage: `amount` × what reaches each soldier. One sheltered entirely
 * (a wall in the way) feels it like a near miss.
 */
export function blastSoldiers(
  world: World,
  c: Vec2,
  radius: number,
  amount: number,
  by: string,
  hit: (s: SoldierState, amount: number) => void,
  /** Share at the edge (default `tuning.blast.edgeShare`; a mine is lethal to its edge). */
  edgeShare?: number,
  /** The cover piece it went off against ([D301]). */
  hitCover?: string,
): void {
  for (const s of world.state.soldiers) {
    if (!isEligible(s)) continue;
    const { share, sheltered } = blastReach(world, c, s, radius, edgeShare, hitCover);
    if (share > 0) hit(s, amount * share);
    else if (sheltered) {
      emit(world, {
        kind: 'nearMiss',
        tick: world.state.tick,
        target: s.id,
        by,
        fromX: c.x,
        fromY: c.y,
      });
    }
  }
}

export function blastReach(
  world: World,
  c: Vec2,
  s: Pick<SoldierState, 'x' | 'y' | 'drive' | 'deck'>,
  radius: number,
  edgeShare?: number,
  hitCover?: string,
): BlastReach {
  const dx = s.x - c.x;
  const dy = s.y - c.y;
  const d = Math.hypot(dx, dy);
  if (d > radius) return { share: 0, sheltered: false };
  if (s.drive) return { share: 1, sheltered: false };
  const edge = edgeShare ?? world.tuning.blast.edgeShare;
  let share = 1 - (1 - edge) * (radius > 0 ? d / radius : 0);
  // ([D295]) Behind a gunboat's side.
  if (s.deck) share *= 1 - hullShelter(world, s, c);
  if (d < 1) return { share, sheltered: false };
  if (!terrainClear(world.map, world.tuning.elevation, c, s)) return { share: 0, sheltered: true };
  const dir = { x: dx / d, y: dy / d };
  for (const w of wallGrid(world.map.walls).along(c, dir, d)) {
    if (crossesRect(c, dx, dy, w)) return { share: 0, sheltered: true };
  }
  let sheltered = false;
  for (const piece of coverGrid(standingCover(world)).along(c, dir, d)) {
    // ([D301]) What a rocket goes off against doesn't shelter whoever is behind it, unless it stops
    // nearly everything (a bunker's slit, a tree).
    if (piece.id === hitCover && piece.bullet < world.tuning.blast.hitCoverBelow) continue;
    if (crossesRect(c, dx, dy, piece.rect)) {
      share *= 1 - Math.min(1, Math.max(0, piece.bullet));
      sheltered = true;
    }
  }
  return { share, sheltered };
}

/**
 * The segment from `c` along (dx, dy) passes through the inside of `r` (more than a sliver: a blast
 * on a wall's face doesn't count that wall as between it and soldiers on its own side).
 */
function crossesRect(c: Vec2, dx: number, dy: number, r: Rect): boolean {
  let t0 = 0;
  let t1 = 1;
  const axes: [number, number, number, number][] = [
    [c.x, dx, r.x, r.x + r.w],
    [c.y, dy, r.y, r.y + r.h],
  ];
  for (const [p, dir, lo, hi] of axes) {
    if (dir === 0) {
      if (p <= lo || p >= hi) return false;
      continue;
    }
    let a = (lo - p) / dir;
    let b = (hi - p) / dir;
    if (a > b) [a, b] = [b, a];
    t0 = Math.max(t0, a);
    t1 = Math.min(t1, b);
    if (t0 >= t1) return false;
  }
  const len = Math.hypot(dx, dy);
  return (t1 - t0) * len > 2;
}
