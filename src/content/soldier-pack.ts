/**
 * The baked soldiers: which moves are rendered from the 3D model, in which pieces, and which
 * pieces a soldier in the game wears. `npm run bake:soldiers` makes the files; the game puts
 * them together and paints them (src/render/soldier-pack/).
 *
 * Standing soldiers are two pictures: legs, and everything above them. The chest never moves, so
 * any frame of the legs goes with any frame of the arms: running while reloading needs no pictures
 * of its own. Sprinting and going prone move the whole body, so those have every piece per frame.
 */
import type { RoleId } from '../contracts/mission';
import { parseKit, type Loadout, type WeaponId } from './loadouts';
import { lookRole } from './roles';
import { actionSeconds, type SoldierActionId } from './soldier-actions';
import type { SoldierClipId } from './soldier-clips';
import type { LOADOUT_ARMORS } from './soldier-gear';
import { type GunId } from './soldier-gear';
import type { SoldierLayer } from './soldier-poses';

export type PackArmor = (typeof LOADOUT_ARMORS)[number];

/** Frames per second in the files. The game can show every one, every 2nd or every 3rd. */
export const PACK_FPS = 24;
export const PACK_COLORS = 32;

/** Frame counts that still come out even with frames skipped. */
const loopFrames = (seconds: number): number =>
  Math.max(6, Math.round((seconds * PACK_FPS) / 6) * 6);
const onceFrames = (seconds: number): number => loopFrames(seconds) + 1;

export const PACK_MOVES = {
  stand: {},
  /** Legs only. Meters per loop: how far the ground moves, so feet don't slide. */
  walk: { clip: 'Walk_Loop', meters: 1.4 }, // TUNE
  jog: { clip: 'Jog_Fwd_Loop', meters: 4 }, // TUNE
  /** Arms only. */
  fire: { action: 'fire' },
  reload: { action: 'reload' },
  /** The whole body. */
  sprint: { clip: 'Sprint_Loop', meters: 5.6 }, // TUNE
  drop: { clip: 'Go_Prone' },
  prone: {},
  proneFire: { action: 'fire' },
  proneReload: { action: 'reload' },
  fallen: { clip: 'Death01' },
} as const satisfies Record<
  string,
  { clip?: SoldierClipId; action?: SoldierActionId; meters?: number }
>;
export type PackMove = keyof typeof PACK_MOVES;

/** How many frames a move has in the files. `clipSeconds` comes from the animation file. */
export function moveFrames(move: PackMove, clipSeconds: (id: SoldierClipId) => number): number {
  const def: { clip?: SoldierClipId; action?: SoldierActionId } = PACK_MOVES[move];
  if (move === 'fallen') return 1;
  if (def.action) return onceFrames(actionSeconds(def.action));
  if (!def.clip) return 1;
  return (move === 'drop' ? onceFrames : loopFrames)(clipSeconds(def.clip));
}

/** Where each piece has pictures of its own. Elsewhere it looks as it does standing. */
export const WEAR_SETS: Record<SoldierLayer, readonly PackMove[]> = {
  body: ['stand', 'walk', 'jog', 'sprint', 'drop', 'prone', 'fallen'],
  vest: ['stand', 'sprint', 'drop', 'prone', 'fallen'],
  helmet: ['stand', 'sprint', 'drop', 'prone', 'fallen'],
  weapon: ['fallen'], // empty hands
};
const ARMS_SETS: readonly PackMove[] = ['stand', 'fire', 'reload', 'sprint'];
const PRONE_SETS: readonly PackMove[] = ['drop', 'prone', 'proneFire', 'proneReload'];

/** Guns fired lying down. In the game only the Sniper goes prone; the rig can do it with any. */
export const PRONE_GUNS: readonly GunId[] = ['sniper'];

export function armsSets(gun: GunId): readonly PackMove[] {
  return PRONE_GUNS.includes(gun) ? [...ARMS_SETS, ...PRONE_SETS] : ARMS_SETS;
}

/** Bottom to top. The gun lies under a prone soldier. */
export const UPRIGHT_ORDER = ['body', 'vest', 'weapon', 'helmet'] as const;
export const PRONE_ORDER = ['weapon', 'body', 'vest', 'helmet'] as const;

export interface SoldierLook {
  armor: PackArmor;
  gun: GunId;
}

/** Every armor and gun that can meet: the loadouts', and what the enemies wear. */
export function packLooks(): SoldierLook[] {
  const guns = ['rifle', 'carbine', 'smg', 'shotgun', 'mg', 'bazooka', 'flamethrower', 'shield'];
  return [
    ...(['light', 'medium', 'heavy'] as const).flatMap((armor) =>
      guns.map((gun) => ({ armor, gun: gun as GunId })),
    ),
    ...(['light', 'medium', 'ghillie'] as const).map((armor) => ({
      armor,
      gun: 'sniper' as const,
    })),
  ];
}

export const wearSheet = (armor: PackArmor): string => `wear_${armor}`;
export const armsSheet = ({ armor, gun }: SoldierLook): string => `arms_${armor}_${gun}`;

const WEAPON_GUN: Record<WeaponId, GunId | null> = {
  rifle: 'rifle',
  assaultRifle: 'carbine',
  carbine: 'carbine',
  smg: 'smg',
  mg: 'mg',
  lmg: 'mg',
  flamethrower: 'flamethrower',
  shield: 'shield',
  shotgun: 'shotgun',
  bazooka: 'bazooka',
  mortar: null, // no model yet
  sniper: 'sniper',
  scopedRifle: 'sniper',
  silencedSniper: 'sniper',
  antiTankRifle: 'sniper',
};

/** Soldiers without a loadout: the enemies, basic training, the arena. */
const ROLE_LOOK: Partial<Record<ReturnType<typeof lookRole>, SoldierLook>> = {
  rifleman: { armor: 'medium', gun: 'rifle' },
  smg: { armor: 'light', gun: 'smg' },
  scout: { armor: 'light', gun: 'smg' },
  medic: { armor: 'light', gun: 'carbine' },
  engineer: { armor: 'medium', gun: 'carbine' },
  shotgun: { armor: 'medium', gun: 'shotgun' },
  gunner: { armor: 'heavy', gun: 'mg' },
  bazooka: { armor: 'medium', gun: 'bazooka' },
  flamethrower: { armor: 'heavy', gun: 'flamethrower' },
  shield: { armor: 'heavy', gun: 'shield' },
  sniper: { armor: 'ghillie', gun: 'sniper' },
};

const kitLooks = new WeakMap<Loadout, SoldierLook | null>();

/** What a soldier wears and holds; null where there is no 3D version (Grenadier, Mortar, vehicles). */
export function soldierLook(roleId: RoleId | undefined): SoldierLook | null {
  const kit = parseKit(roleId);
  if (!kit) return ROLE_LOOK[lookRole(roleId)] ?? null;
  let look = kitLooks.get(kit);
  if (look === undefined) {
    const gun = WEAPON_GUN[kit.weapon];
    look = gun && { armor: kit.armor, gun };
    kitLooks.set(kit, look);
  }
  return look;
}

/** The index the game reads next to the images. */
export interface PackIndex {
  sheets: Record<string, PackSheet>;
}
export interface PackSheet {
  /** Per color number: r, g, b, a, and how much of it is primary, secondary and tertiary paint. */
  palette: readonly (readonly number[])[];
  /** Place in the image (x, y, w, h), then where that goes: px right of and below the soldier. */
  frames: readonly (readonly number[])[];
  /** `layer.move` to frame numbers. */
  sets: Record<string, readonly number[]>;
}
/** The images hold color numbers as greys this far apart, to survive any rounding on the way. */
export const INDEX_STEP = 8;
