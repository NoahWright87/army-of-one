/**
 * (PHASE26, [D222]) Globs of burning fuel in flight: a Flamethrower's stream and the splashes of a
 * broken Molotov. Each has its own speed, so some land short and some far. A glob sets fire to the
 * ground only where it lands, or to whatever stops it; a soldier in its way is burned and catches
 * fire. Deterministic: how far each flies is a hashed roll on who made it and when.
 */
import { allocateId } from '../core/ids';
import { hash01 } from '../core/hash';
import { DT } from '../core/time';
import { fromAngle, type Vec2 } from '../core/vec';
import { damageSoldier } from '../combat/damage';
import { castRay } from '../combat/shots';
import type { World } from '../state';
import { addHeat, cellAt, flammabilityAt, setAlight } from '../world/fire';

export interface FireGlob {
  id: string;
  by: string;
  /** Nothing stops it here: whose hose it left (a Molotov's splash burns its thrower too). */
  ignoreId?: string;
  from: Vec2;
  x: number;
  y: number;
  angle: number;
  /** Units per second. */
  speed: number;
  travelled: number;
  /** Lands after this far. */
  distance: number;
  /** Into the ground where it lands; damage and catching fire (0..1) for a soldier it hits. */
  heat: number;
  damage: number;
  catch: number;
}

/** Sends one off; `seconds` is its flight time, so the far ones are the fast ones. */
export function launchGlob(
  world: World,
  g: Pick<FireGlob, 'by' | 'from' | 'angle' | 'distance' | 'heat' | 'damage' | 'catch'> & {
    ignoreId?: string;
  },
  seconds: number,
): void {
  if (!world.tuning.fire.enabled) return;
  const st = world.state;
  (st.fireGlobs ??= []).push({
    ...g,
    id: allocateId(st.ids, 'F'),
    from: { x: g.from.x, y: g.from.y },
    x: g.from.x,
    y: g.from.y,
    speed: g.distance / Math.max(DT, seconds),
    travelled: 0,
  });
}

/** A roll from `from` to `to`, by `key`. */
export const rollBetween = (key: string, from: number, to: number): number =>
  from + (to - from) * hash01(key);

export function stepFireGlobs(world: World): void {
  const st = world.state;
  if (!st.fireGlobs?.length) return;
  st.fireGlobs = st.fireGlobs.filter((g) => !fly(world, g));
}

/** One tick of flight; true once it's down. */
function fly(world: World, g: FireGlob): boolean {
  const at = { x: g.x, y: g.y };
  const step = Math.min(g.speed * DT, g.distance - g.travelled);
  const hit = castRay(world, at, g.angle, step, 'neutral', {
    ...(g.ignoreId !== undefined ? { ignoreId: g.ignoreId } : {}),
    coverKey: g.id,
    fireOverFrom: g.from,
  });
  const move = fromAngle(g.angle, hit.distance);
  g.x += move.x;
  g.y += move.y;
  g.travelled += hit.distance;
  if (!hit.target) {
    if (g.travelled < g.distance - 1e-6) return false;
    addHeat(world, g, g.heat, g.by);
    return true;
  }
  if (hit.target.kind === 'soldier') {
    const s = world.state.soldiers[hit.target.index]!;
    damageSoldier(world, s, g.damage, g.by, 'fire', g.from);
    setAlight(s, g.catch, g.by);
    addHeat(world, s, g.heat, g.by);
    return true;
  }
  addHeat(world, splashPoint(world, g), g.heat, g.by);
  return true;
}

/** What it hit, if that burns or stands on ground that can; else the ground in front of it. */
function splashPoint(world: World, g: FireGlob): Vec2 {
  const { cell } = world.tuning.fire;
  const into = fromAngle(g.angle, cell / 5);
  const p = { x: g.x + into.x, y: g.y + into.y };
  if (flammabilityAt(world, p) >= 0) return p;
  // A wall: back off until there's floor.
  for (let d = 1; d <= cell; d += cell / 4) {
    const back = fromAngle(g.angle, -d);
    const q = { x: g.x + back.x, y: g.y + back.y };
    if (cellAt(world, q) >= 0 && flammabilityAt(world, q) >= 0) return q;
  }
  return g;
}
