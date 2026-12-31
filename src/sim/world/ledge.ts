/**
 * Climbing a cliff one step high: walk into it and you go up (or let yourself down), slowly.
 * Not in heavy armor, and not by vehicle: for them, as for anything higher, a cliff is a wall.
 */
import { vehicleOf } from '../../content/loadouts';
import { soldierLook } from '../../content/soldier-pack';
import type { Tuning } from '../../content/tuning';
import type { RoleId } from '../../contracts/mission';
import type { Vec2 } from '../core/vec';
import { circleOverlapsRect } from './collision';
import { heightAt } from './elevation';
import { cliffsOf } from './height-map';
import type { MapDef, Rect } from './map';

export interface LedgeClimb {
  /** Where it began and where it ends: the cliff is halfway. */
  from: Vec2;
  to: Vec2;
  /** 0..1. */
  progress: number;
  /** Seconds it takes. */
  seconds: number;
}

/** Pushing at least this straight at a ledge (1: right at it) starts a climb; else you slide by. */
const PUSH = 0.5;

/** × the time a climb takes, by what he wears. */
export function climbTime(tuning: Tuning, roleId: RoleId | undefined): number {
  return soldierLook(roleId)?.armor === 'light' ? tuning.climb.lightArmor : 1;
}

export function canClimb(roleId: RoleId | undefined): boolean {
  return !vehicleOf(roleId) && soldierLook(roleId)?.armor !== 'heavy';
}

/** The one-step cliffs near enough to matter for a step from `p`. */
export function ledgesNear(map: MapDef | undefined, p: Vec2, reach: number): Rect[] {
  return cliffsOf(map?.heights).ledges.filter((r) => circleOverlapsRect(p, reach, r));
}

/** Goes on with a climb; undefined when `s` isn't on one. */
export function stepLedge(
  s: Vec2 & { ledgeClimb?: LedgeClimb },
  dir: Vec2,
  dt: number,
): Vec2 | undefined {
  const c = s.ledgeClimb;
  if (!c) return undefined;
  const [dx, dy] = [c.to.x - c.from.x, c.to.y - c.from.y];
  const push = (dir.x * dx + dir.y * dy) / Math.hypot(dx, dy);
  // Letting go: back to where you came from, unless you're over the edge already.
  const pace = push > 0 ? Math.min(1, push * 1.5) : c.progress > 0.5 ? 1 : -1;
  c.progress = Math.max(0, Math.min(1, c.progress + (dt * pace) / c.seconds));
  if (c.progress === 1 || c.progress === 0) delete s.ledgeClimb;
  return { x: c.from.x + dx * c.progress, y: c.from.y + dy * c.progress };
}

/** Starts a climb if `s` is up against one of `ledges` and pushing at it, with room beyond. */
export function startLedge(
  s: Vec2 & { roleId?: RoleId; ledgeClimb?: LedgeClimb },
  dir: Vec2,
  radius: number,
  ledges: readonly Rect[],
  solids: readonly Rect[],
  map: MapDef,
  tuning: Tuning,
): void {
  for (const r of ledges) {
    const axis = r.w < r.h ? 'x' : 'y';
    const along = axis === 'x' ? 'y' : 'x';
    const [lo, size] = axis === 'x' ? [r.y, r.h] : [r.x, r.w];
    const edge = axis === 'x' ? r.x + r.w / 2 : r.y + r.h / 2;
    const side = Math.sign(edge - s[axis]);
    if (dir[axis] * side < PUSH || Math.abs(edge - s[axis]) > radius + 2) continue;
    if (s[along] < lo || s[along] > lo + size) continue;
    const to = { x: s.x, y: s.y };
    to[axis] = edge + side * (radius + 1.5);
    const others = [...solids, ...cliffsOf(map.heights).ledges];
    if (others.some((o) => o !== r && circleOverlapsRect(to, radius - 0.5, o))) continue;
    const up = heightAt(map, tuning.elevation, to) > heightAt(map, tuning.elevation, s);
    s.ledgeClimb = {
      from: { x: s.x, y: s.y },
      to,
      progress: 0,
      seconds:
        (up ? tuning.elevation.climbSeconds : tuning.elevation.dropSeconds) *
        climbTime(tuning, s.roleId),
    };
    return;
  }
}
