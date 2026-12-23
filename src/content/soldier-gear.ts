/** What the lab can put on a soldier. Shapes and hand positions are in render/soldier3d/. */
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
] as const;
export type GunId = (typeof GUN_IDS)[number];

export const HELMET_IDS = ['beret', 'cutaway', 'ridged', 'hood', 'pot', 'riot'] as const;
export type HelmetId = (typeof HELMET_IDS)[number];

/** The loadouts' armor ids, plus a bare uniform. */
export const ARMOR_IDS = ['none', 'light', 'medium', 'heavy', 'ghillie'] as const;
export type ArmorId = (typeof ARMOR_IDS)[number];
export const LOADOUT_ARMORS = ['light', 'medium', 'heavy', 'ghillie'] as const;

/** What each armor wears on its head. A player sees mostly this and the shoulders from above. */
export const ARMOR_HELMET: Record<ArmorId, HelmetId | null> = {
  none: null,
  light: 'beret',
  medium: 'cutaway',
  heavy: 'ridged',
  ghillie: 'hood',
};
