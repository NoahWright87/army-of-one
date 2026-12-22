import type { ClassId } from '../contracts/mission';
import type { Loadout, WeaponId } from './loadouts';

/** Provisional art IDs. The loadout catalog can reference these independently of item IDs. */
export const LOADOUT_ARMOR_ART = ['light', 'medium', 'heavy', 'ghillie'] as const;
export const LOADOUT_WEAPON_ART = [
  'semi_auto_rifle',
  'drum_smg',
  'assault_rifle',
  'shield',
  'scoped_rifle',
] as const;
export const LOADOUT_GEAR_ART = [
  'medkit',
  'frag_grenade',
  'binoculars',
  'gear_placeholder',
] as const;

type ArmorArt = (typeof LOADOUT_ARMOR_ART)[number];
type WeaponArt = (typeof LOADOUT_WEAPON_ART)[number];

const HANDS_ART = [
  'semi_auto_rifle',
  'drum_smg',
  'assault_rifle',
  'scoped_rifle',
] as const satisfies readonly WeaponArt[];
const ACCESSORY_ART = ['medkit'] as const;
type HandsArt = (typeof HANDS_ART)[number];
type AccessoryArt = (typeof ACCESSORY_ART)[number];
type GearArt = (typeof LOADOUT_GEAR_ART)[number];
export const SOLDIER_COLORS = ['olive', 'navy', 'crimson'] as const;
export type SoldierColor = (typeof SOLDIER_COLORS)[number];
export type SoldierPalette = readonly [SoldierColor, SoldierColor];
export const DEFAULT_SOLDIER_PALETTE: SoldierPalette = ['olive', 'olive'];

export const LOADOUT_CANVAS = 128;
export const LOADOUT_FIT_PX = 100;
export const LOADOUT_ICON_CANVAS = 64;

export type LoadoutLayerName =
  | `accessory_${AccessoryArt}`
  | 'body_ally'
  | 'helmet_ally'
  | `armor_${ArmorArt}_ally`
  | `weapon_${WeaponArt}`
  | `hands_${HandsArt}`;
export type LoadoutLayerKey = `loadout_layer_${LoadoutLayerName}`;
export type LoadoutIconKey = `ui_loadout_${ArmorArt | WeaponArt | GearArt}`;

export const LOADOUT_LAYER_NAMES: readonly LoadoutLayerName[] = [
  ...ACCESSORY_ART.map((accessory) => `accessory_${accessory}` as const),
  'body_ally',
  'helmet_ally',
  ...LOADOUT_ARMOR_ART.map((armor) => `armor_${armor}_ally` as const),
  ...LOADOUT_WEAPON_ART.map((weapon) => `weapon_${weapon}` as const),
  ...HANDS_ART.map((weapon) => `hands_${weapon}` as const),
];

export const PAINTABLE_LAYERS = [
  'body_ally',
  'helmet_ally',
  'accessory_medkit',
  ...LOADOUT_ARMOR_ART.map((armor) => `armor_${armor}_ally` as const),
] as const;
export type PaintMaskKey = `loadout_layer_mask_${(typeof PAINTABLE_LAYERS)[number]}`;
const paintMasks = new Map<LoadoutLayerKey, PaintMaskKey>(
  PAINTABLE_LAYERS.map((name) => [`loadout_layer_${name}`, `loadout_layer_mask_${name}`]),
);
export const paintMaskKey = (layer: LoadoutLayerKey): PaintMaskKey | undefined =>
  paintMasks.get(layer);

export const LEGACY_PAINT_ROLES = [
  'bazooka',
  'engineer',
  'grenadier',
  'gunner',
  'medic',
  'mortar',
  'rifleman',
  'scout',
  'shield',
  'shotgun',
  'smg',
  'sniper',
] as const;
export type LegacyPaintMaskKey =
  `loadout_layer_mask_figure_${(typeof LEGACY_PAINT_ROLES)[number]}_ally`;
const legacyMasks = new Map<string, LegacyPaintMaskKey>(
  LEGACY_PAINT_ROLES.map((role) => [
    `mini_figure_${role}_ally`,
    `loadout_layer_mask_figure_${role}_ally`,
  ]),
);
export const legacyPaintMaskKey = (key: string): LegacyPaintMaskKey | undefined =>
  legacyMasks.get(key);

export const LOADOUT_ICON_IDS = [...LOADOUT_ARMOR_ART, ...LOADOUT_WEAPON_ART, ...LOADOUT_GEAR_ART];

/** Render-facing references to the effective armor and the currently held weapon. */
export interface SoldierLoadoutArt {
  armor: string;
  weapon: string;
  accessory?: string;
  classId?: ClassId;
}

export function loadoutIconKey(id: string): LoadoutIconKey {
  const icon = LOADOUT_ICON_IDS.find((entry) => entry === id) ?? 'gear_placeholder';
  return `ui_loadout_${icon}`;
}

export function loadoutAccessoryKey(id?: string): LoadoutLayerKey | undefined {
  const art = ACCESSORY_ART.find((entry) => entry === id);
  return art && `loadout_layer_accessory_${art}`;
}

export function loadoutLayerKeys(art: SoldierLoadoutArt): readonly LoadoutLayerKey[] | undefined {
  const armor = LOADOUT_ARMOR_ART.find((entry) => entry === art.armor);
  const weapon = LOADOUT_WEAPON_ART.find((entry) => entry === art.weapon);
  if (!armor || !weapon) return undefined;
  const layers: LoadoutLayerKey[] = [];
  if (armor !== 'ghillie') {
    layers.push('loadout_layer_body_ally', 'loadout_layer_armor_light_ally');
  }
  if (armor !== 'light') layers.push(`loadout_layer_armor_${armor}_ally`);
  layers.push(`loadout_layer_weapon_${weapon}`);
  const hands = HANDS_ART.find((entry) => entry === weapon);
  if (hands) layers.push(`loadout_layer_hands_${hands}`);
  if (armor !== 'ghillie') layers.push('loadout_layer_helmet_ally');
  return layers;
}

const WEAPON_ART_BY_LOADOUT: Partial<Record<WeaponId, WeaponArt>> = {
  rifle: 'semi_auto_rifle',
  assaultRifle: 'assault_rifle',
  smg: 'drum_smg',
  shield: 'shield',
  sniper: 'scoped_rifle',
  scopedRifle: 'scoped_rifle',
};

/** Unsupported weapons keep their original full-figure sprite. */
export function artForLoadout(loadout: Loadout): SoldierLoadoutArt | undefined {
  const weapon = WEAPON_ART_BY_LOADOUT[loadout.weapon];
  if (!weapon) return undefined;
  return {
    classId: loadout.classId,
    armor: loadout.armor,
    weapon,
    accessory: loadout.gear.includes('medkit') ? 'medkit' : undefined,
  };
}
