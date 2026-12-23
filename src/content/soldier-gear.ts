/** What the lab can put on a soldier. Shapes and hand positions are in render/soldier3d/gear.ts. */
export const GUN_IDS = ['rifle', 'carbine', 'smg', 'sniper'] as const;
export type GunId = (typeof GUN_IDS)[number];

export const HELMET_IDS = ['pot', 'riot'] as const;
export type HelmetId = (typeof HELMET_IDS)[number];
