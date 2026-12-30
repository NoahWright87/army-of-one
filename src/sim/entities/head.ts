/**
 * ([D313]) Where a soldier's head is: exactly where his picture has it, whatever he's doing. The
 * picture comes from the 3D model, and so do these places (`content/soldier-heads.ts`); this file
 * keeps track of the pose, the way `render/soldier-pack/motion.ts` does for drawing.
 */
import { actionSeconds } from '../../content/soldier-actions';
import { headSpot } from '../../content/soldier-heads';
import { DROP_SECONDS, SIDEWAYS, SPRINT_PACE } from '../../content/soldier-poses';
import type { Tuning } from '../../content/tuning';
import { UNITS_PER_METER } from '../../content/units';
import type { RoleId } from '../../contracts/mission';
import { TICKS_PER_SECOND, type Tick } from '../core/time';
import type { Vec2 } from '../core/vec';
import { rayCircle } from '../world/collision';
import { hitRadiusOf, type SoldierState } from './soldier';

export interface Head extends Vec2 {
  radius: number;
}

/** What a head's place depends on: a soldier of the sim or of the view. */
export interface Posed extends Vec2 {
  facing: number;
  roleId?: RoleId | undefined;
  /** 0 standing (or absent) to 1 lying down. */
  down?: number | undefined;
  /** Running flat out, leaning forward. */
  leaning?: true | undefined;
}

/** Null: a vehicle. */
export function headOf(tuning: Tuning, s: Posed): Head | null {
  const spot = headSpot(s.roleId, s.down ?? 0, !!s.leaning);
  if (!spot) return null;
  const [cos, sin] = [Math.cos(s.facing), Math.sin(s.facing)];
  const [ahead, right] = [spot.ahead * UNITS_PER_METER, spot.right * UNITS_PER_METER];
  return {
    x: s.x + cos * ahead - sin * right,
    y: s.y + sin * ahead + cos * right,
    radius: spot.radius * UNITS_PER_METER * tuning.critical.headScale,
  };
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
  const body = rayCircle(from, dir, s, hitRadiusOf(tuning, s));
  if (s.drive) return body;
  if (Math.abs((s.x - from.x) * dir.y - (s.y - from.y) * dir.x) > REACH) return body;
  const head = headOf(tuning, s);
  const t = head && rayCircle(from, dir, head, head.radius);
  return t === null ? body : body === null ? t : Math.min(t, body);
}
