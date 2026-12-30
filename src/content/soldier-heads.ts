/**
 * Where a soldier's head and torso are, seen from above, in every pose: measured on the 3D model by
 * `npm run bake:soldiers` (`-- --points` does only this, in seconds), so shots and headshots
 * ([D308], [D313]) hit what the player sees.
 */
import type { RoleId } from '../contracts/mission';
import heads from './soldier-heads.json';
import { soldierLook, type PackArmor } from './soldier-pack';

/** Metres ahead and to the right of the middle of his picture. */
export type BodySpot = [ahead: number, right: number];

export interface PoseSpots {
  stand: BodySpot;
  /** The middle of where it bobs to. */
  sprint: BodySpot;
  /** From standing to prone, evenly spaced. */
  drop: BodySpot[];
  prone: BodySpot;
}

/** Where his head is, and its size. */
export interface HeadSpots extends PoseSpots {
  /** Of his helmet, in metres. */
  radius: number;
  /** The middle of his torso. */
  body: PoseSpots;
}

export const SOLDIER_HEADS = heads as unknown as Record<PackArmor, HeadSpots>;

/**
 * How far right of the middle of his picture he holds his gun, in metres: the same for every gun.
 * He's drawn that much to the left, to have the barrel on the aim line (render/soldier-pack/barrel.ts).
 */
export const GUN_RIGHT = { stand: 0.17, prone: 0.09 } as const;

/**
 * His head or torso from where the game says he is, in metres; null: a vehicle. `down`: 0 up to 1
 * prone. `radius` is his helmet's.
 */
export function bodySpot(
  part: 'head' | 'torso',
  roleId: RoleId | undefined,
  down: number,
  running: boolean,
): { ahead: number; right: number; radius: number } | null {
  const look = soldierLook(roleId);
  if (!look) return null;
  const spots = SOLDIER_HEADS[look.armor];
  const h = part === 'head' ? spots : spots.body;
  const [ahead, right] =
    down >= 1
      ? h.prone
      : down > 0
        ? h.drop[Math.round(down * (h.drop.length - 1))]!
        : running
          ? h.sprint
          : h.stand;
  const gun = GUN_RIGHT.stand + (GUN_RIGHT.prone - GUN_RIGHT.stand) * down;
  return { ahead, right: right - gun, radius: spots.radius };
}
