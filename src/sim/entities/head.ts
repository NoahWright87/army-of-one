/**
 * ([D313]) Where a soldier's head and body are: exactly where his picture has them, whatever he's doing. The
 * picture comes from the 3D model, and so do these places (`content/soldier-heads.ts`); this file
 * keeps track of the pose, the way `render/soldier-pack/motion.ts` does for drawing.
 */
import { actionSeconds } from '../../content/soldier-actions';
import { bodySpot } from '../../content/soldier-heads';
import { DROP_SECONDS, SIDEWAYS, SPRINT_PACE } from '../../content/soldier-poses';
import type { Tuning } from '../../content/tuning';
import { UNITS_PER_METER } from '../../content/units';
import type { RoleId } from '../../contracts/mission';
import { TICKS_PER_SECOND, type Tick } from '../core/time';
import type { Vec2 } from '../core/vec';
import { rayCircle } from '../world/collision';
import { hitRadiusOf, type SoldierState } from './soldier';

/** A part of him to hit, seen from above. */
export interface Disc extends Vec2 {
  radius: number;
}

/** What their places depend on: a soldier of the sim or of the view. */
export interface Posed extends Vec2 {
  facing: number;
  roleId?: RoleId | undefined;
  /** 0 standing (or absent) to 1 lying down. */
  down?: number | undefined;
  /** Running flat out, leaning forward. */
  leaning?: true | undefined;
}

/** His head; null: a vehicle. */
export function headOf(tuning: Tuning, s: Posed): Disc | null {
  const spot = bodySpot('head', s.roleId, s.down ?? 0, !!s.leaning);
  return (
    spot && { ...from(s, spot), radius: spot.radius * UNITS_PER_METER * tuning.critical.headScale }
  );
}

/** His body: round the middle of his torso, or of the vehicle. */
export function bodyOf(tuning: Tuning, s: Posed): Disc {
  const spot = bodySpot('torso', s.roleId, s.down ?? 0, !!s.leaning);
  return { ...(spot ? from(s, spot) : { x: s.x, y: s.y }), radius: hitRadiusOf(tuning, s) };
}

function from(s: Posed, spot: { ahead: number; right: number }): Vec2 {
  const [cos, sin] = [Math.cos(s.facing), Math.sin(s.facing)];
  const [ahead, right] = [spot.ahead * UNITS_PER_METER, spot.right * UNITS_PER_METER];
  return { x: s.x + cos * ahead - sin * right, y: s.y + sin * ahead + cos * right };
}

/** After he moved (`dx`, `dy`) this tick: going down or getting up, leaning into a sprint. */
export function stepPosture(s: SoldierState, tick: Tick, dx: number, dy: number): void {
  if (s.drive) return;
  const target = s.stance === 'prone' ? 1 : 0;
  const now = s.down ?? 0;
  if (now !== target) {
    const step = 1 / (DROP_SECONDS * TICKS_PER_SECOND);
    const next = target ? Math.min(1, now + step) : Math.max(0, now - step);
    if (next > 0) s.down = next;
    else delete s.down;
  }
  const speed = (Math.hypot(dx, dy) * TICKS_PER_SECOND) / UNITS_PER_METER;
  const ahead = Math.cos(s.facing) * dx + Math.sin(s.facing) * dy;
  // With his hands full he runs upright.
  const busy =
    !!s.reload ||
    (s.lastFiredTick !== undefined &&
      tick - s.lastFiredTick < actionSeconds('fire') * TICKS_PER_SECOND);
  if (
    s.down === undefined &&
    !busy &&
    speed >= SPRINT_PACE &&
    ahead >= SIDEWAYS.start * Math.hypot(dx, dy)
  )
    s.leaning = true;
  else delete s.leaning;
}

/** Further from his middle than this (world units) there's nothing of him to hit. */
const REACH = 2 * UNITS_PER_METER;

/** How far along a ray it hits him, body or head; null: it misses. */
export function raySoldier(tuning: Tuning, from: Vec2, dir: Vec2, s: SoldierState): number | null {
  if (s.drive) return rayCircle(from, dir, s, hitRadiusOf(tuning, s));
  if (Math.abs((s.x - from.x) * dir.y - (s.y - from.y) * dir.x) > REACH) return null;
  const middle = bodyOf(tuning, s);
  const body = rayCircle(from, dir, middle, middle.radius);
  const head = headOf(tuning, s);
  const t = head && rayCircle(from, dir, head, head.radius);
  return t === null ? body : body === null ? t : Math.min(t, body);
}
