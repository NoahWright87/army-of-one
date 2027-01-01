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
import { WORN_IDS, type GunId, type LOADOUT_ARMORS, type WornId } from './soldier-gear';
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
  /** Legs only: from standing to one knee, behind cover. */
  kneel: { clip: 'Kneel' },
  /** Arms only. */
  fire: { action: 'fire' },
  reload: { action: 'reload' },
  throw: { action: 'throw' },
  /** The whole body. */
  sprint: { clip: 'Sprint_Loop', meters: 5.6 }, // TUNE
  climb: { clip: 'ClimbUp_1m' },
  drop: { clip: 'Go_Prone' },
  prone: {},
  crawl: { clip: 'Crawl', meters: 0.9 }, // TUNE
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
  return (move === 'drop' || move === 'kneel' || move === 'climb' ? onceFrames : loopFrames)(
    clipSeconds(def.clip),
  );
}

/** Where each piece has pictures of its own. Elsewhere it looks as it does standing. */
export const WEAR_SETS: Record<SoldierLayer, readonly PackMove[]> = {
  body: ['stand', 'walk', 'jog', 'kneel', 'sprint', 'climb', 'drop', 'prone', 'crawl', 'fallen'],
  vest: ['stand', 'sprint', 'climb', 'drop', 'prone', 'fallen'],
  helmet: ['stand', 'sprint', 'climb', 'drop', 'prone', 'fallen'],
  weapon: ['fallen'], // empty hands
};
const ARMS_SETS: readonly PackMove[] = ['stand', 'fire', 'reload', 'sprint', 'climb'];
const PRONE_SETS: readonly PackMove[] = ['drop', 'prone', 'crawl', 'proneFire', 'proneReload'];

const LONG_GUNS: readonly GunId[] = ['sniper', 'scopedRifle', 'silencedSniper', 'antiTankRifle'];
/** Guns fired lying down. In the game only the Sniper goes prone, with either gun; the rig can do it with any. */
export const PRONE_GUNS: readonly GunId[] = [...LONG_GUNS, 'pistol', 'revolver', 'silencedPistol'];
/** Set up on the ground: he never runs with it in hand. */
const FIXED_GUNS: readonly GunId[] = ['mortar'];
const THROWN: readonly GunId[] = ['grenade', 'molotov'];

export function armsSets(gun: GunId): readonly PackMove[] {
  if (THROWN.includes(gun)) return ['stand', 'throw', 'sprint', 'climb'];
  if (FIXED_GUNS.includes(gun)) return ['stand', 'fire', 'reload', 'climb'];
  return PRONE_GUNS.includes(gun) ? [...ARMS_SETS, ...PRONE_SETS] : ARMS_SETS;
}

/** Where each piece of gear has pictures of its own. Boots move with the legs. */
export function wornSets(id: WornId): readonly PackMove[] {
  const chest: readonly PackMove[] = ['stand', 'sprint', 'climb', 'drop', 'prone', 'fallen'];
  return id === 'boots' ? [...chest, 'walk', 'jog', 'kneel', 'crawl'] : chest;
}

/** Bottom to top. The gun lies under a prone soldier. */
export const UPRIGHT_ORDER = ['body', 'vest', 'weapon', 'helmet'] as const;
export const PRONE_ORDER = ['weapon', 'body', 'vest', 'helmet'] as const;

/** What is in his hands, and what he wears around them. */
export interface SoldierLook {
  armor: PackArmor;
  gun: GunId;
  /** What he holds when his own gun is put away; null: he never does. */
  sidearm: GunId | null;
  worn: readonly WornId[];
}

/** Every armor and gun that can meet: the loadouts', and what the enemies wear. */
export function packArms(): { armor: PackArmor; gun: GunId }[] {
  const pairs = (armors: readonly PackArmor[], guns: readonly GunId[]) =>
    armors.flatMap((armor) => guns.map((gun) => ({ armor, gun })));
  return [
    ...pairs(
      ['light', 'medium', 'heavy'],
      [
        'rifle',
        'assaultRifle',
        'carbine',
        'smg',
        'shotgun',
        'mg',
        'lmg',
        'bazooka',
        'flamethrower',
        'shield',
        'shieldRevolver',
        'mortar',
        'pistol',
        'revolver',
      ],
    ),
    ...pairs(['light', 'medium', 'ghillie'], [...LONG_GUNS, 'silencedPistol']),
    ...pairs(['ghillie'], ['pistol', 'revolver']),
    // Only enemies carry nothing else.
    ...pairs(['medium'], ['grenade']),
    ...pairs(['light'], ['molotov']),
  ];
}

export const wearSheet = (armor: PackArmor): string => `wear_${armor}`;
export const armsSheet = (armor: PackArmor, gun: GunId): string => `arms_${armor}_${gun}`;
/** All the gear is in one sheet: it is small, and fits every armor. */
export const WORN_SHEET = 'worn';
export const wornSet = (id: WornId, move: PackMove): string => `${id}.${move}`;

const WEAPON_GUN: Record<WeaponId, GunId> = {
  rifle: 'rifle',
  assaultRifle: 'assaultRifle',
  carbine: 'carbine',
  smg: 'smg',
  mg: 'mg',
  lmg: 'lmg',
  flamethrower: 'flamethrower',
  shield: 'shield',
  shotgun: 'shotgun',
  bazooka: 'bazooka',
  mortar: 'mortar',
  sniper: 'sniper',
  scopedRifle: 'scopedRifle',
  silencedSniper: 'silencedSniper',
  antiTankRifle: 'antiTankRifle',
};

const plain = (armor: PackArmor, gun: GunId, sidearm: GunId | null = null): SoldierLook => ({
  armor,
  gun,
  sidearm,
  worn: [],
});
/** Soldiers without a loadout: the enemies, basic training, the arena. */
const ROLE_LOOK: Partial<Record<ReturnType<typeof lookRole>, SoldierLook>> = {
  rifleman: plain('medium', 'rifle'),
  smg: plain('light', 'smg'),
  scout: plain('light', 'smg'),
  medic: plain('light', 'carbine'),
  engineer: plain('medium', 'carbine'),
  shotgun: plain('medium', 'shotgun'),
  gunner: plain('heavy', 'mg'),
  bazooka: plain('medium', 'bazooka'),
  flamethrower: plain('heavy', 'flamethrower'),
  shield: plain('heavy', 'shield'),
  sniper: plain('ghillie', 'sniper', 'pistol'),
  mortar: plain('medium', 'mortar', 'pistol'),
  grenadier: plain('medium', 'grenade'),
  molotov: plain('light', 'molotov'),
};

const kitLooks = new WeakMap<Loadout, SoldierLook>();

/** What a soldier wears and holds; null for vehicles, which have no 3D version yet. */
export function soldierLook(roleId: RoleId | undefined): SoldierLook | null {
  const kit = parseKit(roleId);
  if (!kit) return ROLE_LOOK[lookRole(roleId)] ?? null;
  let look = kitLooks.get(kit);
  if (!look) {
    const both = kit.weapon === 'shield'; // the handgun is in his other hand
    look = {
      armor: kit.armor,
      gun: both && kit.sidearm === 'revolver' ? 'shieldRevolver' : WEAPON_GUN[kit.weapon],
      sidearm: both ? null : kit.sidearm,
      worn: WORN_IDS.filter((id) => kit.gear.includes(id)),
    };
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
  /** Where the muzzle is in each frame of a set with a gun in it: px ahead and to the right. */
  muzzles?: Record<string, readonly (readonly [number, number])[]>;
  /** Where a body part's joints are: px ahead and to the right of its middle. */
  joints?: Record<string, Record<string, readonly [number, number]>>;
}
/** The images hold color numbers as greys this far apart, to survive any rounding on the way. */
export const INDEX_STEP = 8;
