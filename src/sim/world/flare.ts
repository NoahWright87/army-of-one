/**
 * Alarm flares ([D294]): a guard fires one over whoever it spotted. For a few seconds it lights the
 * ground under it, so both sides see who is out there, and every enemy in earshot is awake. What else
 * it sets off is up to the map (`MapTrigger.when.flare`). Plain data and integer ticks.
 */
import { secondsToTicks, type Tick } from '../core/time';
import { distance, type Vec2 } from '../core/vec';
import type { World } from '../state';
import { roofAt } from './atmosphere';

export interface Flare {
  /** Who fired it, and the squad that soldier started in. */
  by: string;
  squad: string;
  /** Where it was fired, and where it hangs. */
  from: Vec2;
  x: number;
  y: number;
  /** Fired at this tick, burnt out at `end`. Kept after that: the alarm was raised. */
  tick: Tick;
  end: Tick;
}

export interface FlareView {
  id: string;
  from: Vec2;
  x: number;
  y: number;
  radius: number;
  /** 0 just fired … 1 up where it hangs. */
  rise: number;
  /** How bright it burns, 0..1. */
  light: number;
}

export function flareView(world: World): FlareView[] | undefined {
  const { tick, flares } = world.state;
  const t = world.tuning.flare;
  const burning = flares?.filter((f) => tick < f.end);
  if (!burning?.length) return undefined;
  const riseTicks = Math.max(1, secondsToTicks(t.riseSeconds));
  const fadeTicks = Math.max(1, secondsToTicks(t.fadeSeconds));
  return burning.map((f) => ({
    id: `flare-${f.by}`,
    from: { ...f.from },
    x: f.x,
    y: f.y,
    radius: t.lightRadius,
    rise: Math.min(1, (tick - f.tick) / riseTicks),
    light: Math.min(1, (tick - f.tick) / riseTicks, (f.end - tick) / fadeTicks),
  }));
}

/** How brightly a view's flares light this spot, 0..1. Nothing under a roof. */
export function litByFlare(
  flares: readonly FlareView[] | undefined,
  map: Parameters<typeof roofAt>[0],
  p: Vec2,
): number {
  let light = 0;
  for (const f of flares ?? []) if (distance(f, p) <= f.radius) light = Math.max(light, f.light);
  return light > 0 && roofAt(map, p) ? 0 : light;
}
