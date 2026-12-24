/**
 * Lines the art up with the shots. The game fires from a soldier's middle along his aim, but he
 * holds his gun to the right of that. So the art is shifted to put the barrel on the aim line: he
 * turns around his gun, and what leaves the muzzle goes exactly where he points it. Only the
 * drawing moves; hits and cover don't. The bake measured every muzzle on the 3D model.
 */
import { SPRITE_PX_PER_METER } from '../../content/soldier-poses';
import { UNITS_PER_METER } from '../../content/units';
import type { Vec2 } from '../../sim/core/vec';
import type { Made } from './atlas';

const UNITS_PER_PX = UNITS_PER_METER / SPRITE_PX_PER_METER;

export interface Barrel {
  /** World units from where the game fires to the muzzle, along the aim. */
  ahead: number;
  /** How far right of his middle he holds it, in world units. */
  right: number;
}

/** `down`: 0 standing to 1 prone. */
export function barrelOf({ muzzles }: Pick<Made, 'muzzles'>, down = 0): Barrel {
  const up = muzzles.stand?.[0] ?? [0, 0];
  const low = muzzles.prone?.[0] ?? up;
  const [ahead, right] = [0, 1].map((i) => (up[i]! + (low[i]! - up[i]!) * down) * UNITS_PER_PX);
  return { ahead: ahead!, right: right! };
}

/** Where to draw him, for his barrel to be on the aim line. */
export const behindBarrel = (at: Vec2, facing: number, { right }: Barrel): Vec2 => ({
  x: at.x + Math.sin(facing) * right,
  y: at.y - Math.cos(facing) * right,
});

export const along = (from: Vec2, angle: number, far: number): Vec2 => ({
  x: from.x + Math.cos(angle) * far,
  y: from.y + Math.sin(angle) * far,
});

/** The muzzle of a mounted gun, given how far it reaches from its mount. */
export const mountReach = ({ muzzles }: Pick<Made, 'muzzles'>): number =>
  (muzzles.shot?.at(-1)?.[0] ?? 0) * UNITS_PER_PX;

/** A shot on its way: where the game has it start, and the muzzle it should be seen to leave. */
export interface Leaving {
  from: Vec2;
  muzzle: Vec2;
}
/** Over how far a shot slides from the muzzle onto its real path, in world units. */
const JOINS = 130; // TUNE

/** Where to draw a shot that is really at `at`; null while it is still inside the barrel. */
export function shotSeen({ from, muzzle }: Leaving, at: Vec2, angle: number): Vec2 | null {
  const reach = Math.hypot(muzzle.x - from.x, muzzle.y - from.y);
  const far = Math.hypot(at.x - from.x, at.y - from.y);
  if (far < reach) return null;
  const start = along(from, angle, reach);
  const left = Math.max(0, 1 - (far - reach) / JOINS) ** 2;
  return { x: at.x + (muzzle.x - start.x) * left, y: at.y + (muzzle.y - start.y) * left };
}
