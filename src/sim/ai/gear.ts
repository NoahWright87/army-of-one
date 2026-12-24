/**
 * ([D240]) When a computer-driven soldier (the autopilot, or an AI soldier that carries some)
 * throws the frag grenade or Molotov in its gear. The throw itself is the player's own input flag.
 */
import type { SoldierState } from '../entities/soldier';
import { isEligible } from '../entities/soldier';
import type { World } from '../state';
import { distance, type Vec2 } from '../core/vec';
import { carriesGear, gearCooldown, THROWN_GEAR, type ThrownGear } from '../combat/weapons';
import { lobClear } from './tactics';

/** The gear that's ready and safe to throw at `at`, or null: in reach, no wall, no friends near. */
export function gearFor(world: World, s: SoldierState, at: Vec2): ThrownGear | null {
  const t = world.tuning;
  const g = t.ai.gear;
  if (s.drive) return null;
  const carried = THROWN_GEAR.filter((gear) => carriesGear(world, s, gear));
  if (carried.length === 0) return null;
  // One at a time: see what the last throw did first.
  const pause = (gear: ThrownGear) =>
    1 - g.betweenSeconds / Math.max(g.betweenSeconds, t.loadout.gear[gear].cooldownSeconds);
  if (carried.some((gear) => gearCooldown(world, s, gear) > pause(gear))) return null;
  const d = distance(s, at);
  if (d < g.minRange || !lobClear(world, s, at)) return null;
  for (const gear of carried) {
    if (gearCooldown(world, s, gear) > 0) continue;
    const thrown = gear === 'frag' ? 'grenade' : 'molotov';
    if (d > t[thrown].maxRange) continue;
    const near = (gear === 'frag' ? t.grenade.blastRadius : t.molotov.globTo) + g.friendMargin;
    const friend = world.state.soldiers.some(
      (o) => o.team === s.team && isEligible(o) && distance(o, at) <= near,
    );
    if (!friend) return gear;
  }
  return null;
}

/** Worth a grenade: it will still be there when it lands, or it isn't alone. */
export function worthThrowing(world: World, foe: SoldierState): boolean {
  if (foe.moveFrac <= world.tuning.ai.gear.stillFrac) return true;
  const r = world.tuning.grenade.blastRadius;
  return world.state.soldiers.some(
    (o) => o !== foe && o.team === foe.team && isEligible(o) && distance(o, foe) <= r,
  );
}
