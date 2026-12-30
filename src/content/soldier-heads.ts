/**
 * Where a soldier's head is, seen from above, in every pose: measured on the 3D model by
 * `npm run bake:soldiers` (`-- --points` does only this, in seconds), so headshots ([D308], [D313])
 * go where the player sees the helmet.
 */
import type { RoleId } from '../contracts/mission';
import heads from './soldier-heads.json';
import { soldierLook, type PackArmor } from './soldier-pack';

/** Metres ahead and to the right of the middle of his picture. */
export type HeadSpot = [ahead: number, right: number];

export interface HeadSpots {
  stand: HeadSpot;
  /** The middle of where it bobs to. */
  sprint: HeadSpot;
  /** From standing to prone, evenly spaced. */
  drop: HeadSpot[];
  prone: HeadSpot;
  /** Of his helmet, in metres. */
  radius: number;
}

export const SOLDIER_HEADS = heads as unknown as Record<PackArmor, HeadSpots>;

/**
 * How far right of the middle of his picture he holds his gun, in metres: the same for every gun.
 * He's drawn that much to the left, to have the barrel on the aim line (render/soldier-pack/barrel.ts).
 */
export const GUN_RIGHT = { stand: 0.17, prone: 0.09 } as const;

/** His head from where the game says he is, in metres; null: a vehicle. `down`: 0 up to 1 prone. */
export function headSpot(
  roleId: RoleId | undefined,
  down: number,
  running: boolean,
): { ahead: number; right: number; radius: number } | null {
  const look = soldierLook(roleId);
  if (!look) return null;
  const h = SOLDIER_HEADS[look.armor];
  const [ahead, right] =
    down >= 1
      ? h.prone
      : down > 0
        ? h.drop[Math.round(down * (h.drop.length - 1))]!
        : running
          ? h.sprint
          : h.stand;
  const gun = GUN_RIGHT.stand + (GUN_RIGHT.prone - GUN_RIGHT.stand) * down;
  return { ahead, right: right - gun, radius: h.radius };
}
