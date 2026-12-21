/**
 * (Issue #79) Twin-stick touch aiming: the pure rules behind the aim stick, throw buttons and the
 * scope (precision) mode. DOM-free and unit-tested; `TouchControls` feeds it gestures and
 * `TouchInput` turns its answers into a `SoldierInput`.
 *
 * Nothing here is recorded: the sim only ever sees aim, aimDistance, fire, sprint, stance and
 * swap, which the recording already stores, so echoes and multiplayer replay these controls as
 * they replay any other input.
 */
import { TWIN } from '../../content/touch';
import type { Vec2 } from '../../sim/core/vec';

/** Where on the aim stick the thumb is: dead centre, the inner ring (aim only) or the outer (fire). */
export type AimRing = 'none' | 'inner' | 'outer';

/** Stick output length (0..1) → ring. */
export function aimRing(len: number): AimRing {
  if (len < TWIN.aimDeadZone) return 'none';
  return len >= TWIN.fireRing ? 'outer' : 'inner';
}

/** A touch that came up quickly without travelling: a tap. */
export function isTap(downMs: number, upMs: number, travelPx: number): boolean {
  return upMs - downMs <= TWIN.tapMs && travelPx <= TWIN.tapSlopPx;
}

/**
 * Where a right-hand touch should put the aim stick: near the bottom-right corner (within
 * `TWIN.aimZonePx` of the stick's home), the stick floats to the touch; elsewhere it isn't the
 * aim stick (null).
 */
export function aimStickOrigin(touch: Vec2, home: Vec2): Vec2 | null {
  return Math.hypot(touch.x - home.x, touch.y - home.y) <= TWIN.aimZonePx ? touch : null;
}

/**
 * Sprinting and firing exclude each other; whichever started most recently wins. Pass the tick
 * (or any increasing clock) each started at, null when not held.
 */
export function sprintOrFire(
  sprintSince: number | null,
  fireSince: number | null,
): { sprint: boolean; fire: boolean } {
  if (sprintSince === null) return { sprint: false, fire: fireSince !== null };
  if (fireSince === null) return { sprint: true, fire: false };
  return fireSince > sprintSince ? { sprint: false, fire: true } : { sprint: true, fire: false };
}

/** Tracks when sprint and fire each started, for `sprintOrFire`. */
export class SprintFireOrder {
  private n = 0;
  private sprintSince: number | null = null;
  private fireSince: number | null = null;

  resolve(sprint: boolean, fire: boolean): { sprint: boolean; fire: boolean } {
    if (!sprint) this.sprintSince = null;
    else if (this.sprintSince === null) this.sprintSince = ++this.n;
    if (!fire) this.fireSince = null;
    else if (this.fireSince === null) this.fireSince = ++this.n;
    return sprintOrFire(this.sprintSince, this.fireSince);
  }

  reset(): void {
    this.sprintSince = null;
    this.fireSince = null;
  }
}

/**
 * A throw drag: the button's drag offset (screen px, from where the finger came down) → a world
 * offset from the soldier, clamped to the throw's range. `pxToWorld` is the zoomed-out camera's
 * scale while dragging; the drag is drawn 1:1 on the map (the marker sits under the finger's
 * offset from the button, centred on the soldier).
 */
export function throwOffset(drag: Vec2, pxToWorld: number, maxRange: number): Vec2 {
  const x = drag.x * pxToWorld;
  const y = drag.y * pxToWorld;
  return clampToRange({ x, y }, maxRange);
}

export function clampToRange(v: Vec2, max: number): Vec2 {
  const d = Math.hypot(v.x, v.y);
  if (d <= max || d === 0) return v;
  return { x: (v.x / d) * max, y: (v.y / d) * max };
}

/**
 * Tap on a throw button: at the auto-aim target in range, else again along the last throw (so a
 * target that moved away or hid still gets one), else the way the soldier faces, `facingShare`
 * of the range out (owner, [Q74]). Null only without a facing.
 */
export function tapThrowOffset(
  me: Vec2,
  target: Vec2 | null,
  last: Vec2 | null,
  maxRange: number,
  facing?: number,
  facingShare = 0.5,
): Vec2 | null {
  if (target) {
    const off = { x: target.x - me.x, y: target.y - me.y };
    if (Math.hypot(off.x, off.y) <= maxRange) return off;
  }
  if (last) return clampToRange(last, maxRange);
  if (facing === undefined) return null;
  const d = maxRange * facingShare;
  return { x: Math.cos(facing) * d, y: Math.sin(facing) * d };
}

/** Ready-to-draw cooldown (0..1, 1 = just used) for a throw button; 0 when ready. */
export function throwCooldown(cooldown: number | undefined): number {
  return cooldown && cooldown > 0 ? Math.min(1, cooldown) : 0;
}

/**
 * Scope mode, battlefield drag: the reticle moves by the drag in world units (relative, so the
 * finger never covers it) and stays inside `maxRange` of the soldier.
 */
export function dragReticle(reticle: Vec2, me: Vec2, dragWorld: Vec2, maxRange: number): Vec2 {
  const off = clampToRange(
    { x: reticle.x + dragWorld.x - me.x, y: reticle.y + dragWorld.y - me.y },
    maxRange,
  );
  return { x: me.x + off.x, y: me.y + off.y };
}

/**
 * The sniper scope's view: a cone from the soldier, as wide as a circle of `radius` (world units)
 * round the aim point, running on past it out to `reach`: through the magnification you see down
 * the line, not round it. Returned as a polygon (world points). The circle is a fixed world size,
 * so the farther the aim, the narrower the cone. With the aim point inside the circle, the cone
 * is a circle round the soldier as far as `reach` (everything near is visible).
 */
export function scopeCone(
  me: Vec2,
  aim: Vec2,
  radius: number,
  reach = 4000,
  arcSteps = 24,
): Vec2[] {
  const dx = aim.x - me.x;
  const dy = aim.y - me.y;
  const d = Math.hypot(dx, dy);
  const out: Vec2[] = [];
  if (d <= radius) {
    for (let i = 0; i < arcSteps * 2; i++) {
      const a = (i / (arcSteps * 2)) * Math.PI * 2;
      out.push({ x: me.x + Math.cos(a) * reach, y: me.y + Math.sin(a) * reach });
    }
    return out;
  }
  const dir = Math.atan2(dy, dx);
  const half = Math.asin(radius / d);
  const r = Math.max(reach, d + radius);
  out.push({ x: me.x, y: me.y });
  for (let i = 0; i <= arcSteps; i++) {
    const a = dir - half + (i / arcSteps) * 2 * half;
    out.push({ x: me.x + Math.cos(a) * r, y: me.y + Math.sin(a) * r });
  }
  return out;
}

/** The cone's full angle (radians) at this aim distance: narrower the farther out. */
export function scopeConeAngle(distance: number, radius: number): number {
  return distance <= radius ? Math.PI * 2 : 2 * Math.asin(radius / distance);
}

/**
 * The scope's dim layer: quads covering everything outside the (convex) cone out to `far` units
 * from its centre. Each quad joins one cone edge to the same edge pushed out along the rays from
 * the cone's centre, so they tile the outside without overlapping (no double dimming).
 */
export function scopeDimQuads(cone: Vec2[], far: number): Vec2[][] {
  if (cone.length < 3) return [];
  const c = {
    x: cone.reduce((a, p) => a + p.x, 0) / cone.length,
    y: cone.reduce((a, p) => a + p.y, 0) / cone.length,
  };
  const out = (p: Vec2): Vec2 => {
    const dx = p.x - c.x;
    const dy = p.y - c.y;
    const d = Math.hypot(dx, dy) || 1;
    return { x: c.x + (dx / d) * far, y: c.y + (dy / d) * far };
  };
  const quads: Vec2[][] = [];
  for (let i = 0; i < cone.length; i++) {
    const a = cone[i]!;
    const b = cone[(i + 1) % cone.length]!;
    quads.push([a, b, out(b), out(a)]);
  }
  return quads;
}

/**
 * Ticks to hold the trigger so a tap fires `shots` shots (one now, then one per cooldown):
 * 1 for a single shot.
 */
export function burstTicks(shots: number, cooldownSeconds: number, ticksPerSecond = 60): number {
  if (shots <= 1) return 1;
  return Math.ceil((shots - 1) * cooldownSeconds * ticksPerSecond) + 1;
}
