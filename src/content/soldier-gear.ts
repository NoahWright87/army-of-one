/** What a baked soldier can hold and wear, by its name in the 3d-to-2d tool's soldier kit. */
export const GUN_IDS = [
  'rifle',
  'carbine',
  'smg',
  'sniper',
  'shotgun',
  'mg',
  'bazooka',
  'flamethrower',
  'shield',
  'assaultRifle',
  'lmg',
  'scopedRifle',
  'silencedSniper',
  'antiTankRifle',
  'mortar',
  'pistol',
  'revolver',
  'silencedPistol',
  'shieldRevolver',
  'grenade',
  'molotov',
] as const;
export type GunId = (typeof GUN_IDS)[number];

/** The loadouts' gear, where a soldier wears it. Same ids as in `loadouts.ts`. */
export const WORN_IDS = [
  'frag',
  'molotov',
  'sandbags',
  'medkit',
  'mineDetector',
  'binoculars',
  'bandolier',
  'boots',
] as const;
export type WornId = (typeof WORN_IDS)[number];

/** The loadouts' armor ids. */
export const LOADOUT_ARMORS = ['light', 'medium', 'heavy', 'ghillie'] as const;
