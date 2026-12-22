/**
 * (PHASE26, [D222]) The Flamethrower. While fire is held it throws a burst of burning globs every
 * `flame.cooldownSeconds`: a long thin stream. They fly at different speeds, so some land close and
 * some far, and burn only what they hit or land on (friends too): see `entities/fire-glob.ts`.
 */
import type { SoldierState } from '../entities/soldier';
import { launchGlob, rollBetween } from '../entities/fire-glob';
import { emit, type World } from '../state';
import { markFired } from '../world/concealment';

/** One burst from `s` along `angle`. Called by live soldiers, the AI and echoes alike. */
export function sprayFlame(world: World, s: SoldierState, angle: number): void {
  const ft = world.tuning.flame;
  const { tick } = world.state;
  markFired(world, s.id);
  for (let k = 0; k < ft.globs; k++) {
    const key = `${s.id}@${tick}:flame${k}`;
    launchGlob(
      world,
      {
        by: s.id,
        ignoreId: s.id,
        from: s,
        angle: angle + rollBetween(`${key}:a`, -ft.halfAngle, ft.halfAngle),
        distance: ft.range * rollBetween(`${key}:d`, ft.shortestShare, 1),
        heat: ft.globHeat,
        damage: ft.globDamage,
        catch: ft.globCatch,
      },
      ft.flightSeconds,
    );
  }
  emit(world, {
    kind: 'flameSprayed',
    tick,
    by: s.id,
    fromX: s.x,
    fromY: s.y,
    angle,
  });
}
