import type { ClassId } from '../contracts/mission';
import type { Loadout, SidearmId, WeaponId } from './loadouts';

export const LOADOUT_ARMOR_ART = ['light', 'medium', 'heavy', 'ghillie'] as const;
const PRIMARY_WEAPON_ART = [
  'semi_auto_rifle',
  'drum_smg',
  'assault_rifle',
  'shield',
  'scoped_rifle',
] as const;
const WEAPON_POSES = [
  ...PRIMARY_WEAPON_ART,
  'silenced_sniper',
  'anti_tank_rifle',
  'pistol',
  'revolver',
  'silenced_pistol',
] as const;
const PRONE_WEAPON_ART = ['scoped_rifle', 'silenced_sniper', 'anti_tank_rifle'] as const;
const LOADOUT_GEAR_ART = ['medkit', 'frag_grenade', 'binoculars', 'gear_placeholder'] as const;
type WeaponArt = (typeof WEAPON_POSES)[number];
type ArmorArt = (typeof LOADOUT_ARMOR_ART)[number];

export const SOLDIER_COLORS = ['olive', 'navy', 'crimson'] as const;
export type SoldierColor = (typeof SOLDIER_COLORS)[number];
export type SoldierPalette = readonly [SoldierColor, SoldierColor];
export const DEFAULT_SOLDIER_PALETTE: SoldierPalette = ['olive', 'olive'];

export const LOADOUT_CANVAS = 128;
export const LOADOUT_FIT_PX = 100;
export const LOADOUT_ICON_CANVAS = 64;

export type LoadoutLayerName =
  | 'helmet_ally'
  | 'ghillie_hood'
  | `armor_${ArmorArt}_ally`
  | `weapon_${WeaponArt}`
  | 'prone_uniform'
  | 'prone_medium'
  | 'prone_ghillie'
  | 'prone_helmet'
  | `prone_${(typeof PRONE_WEAPON_ART)[number]}`;
export type LoadoutLayerKey = `loadout_layer_${LoadoutLayerName}`;
export type PaintMaskKey = `loadout_layer_mask_${LoadoutLayerName}`;

export const LOADOUT_LAYER_NAMES: readonly LoadoutLayerName[] = [
  'helmet_ally',
  'ghillie_hood',
  'prone_uniform',
  'prone_medium',
  'prone_ghillie',
  'prone_helmet',
  ...PRONE_WEAPON_ART.map((weapon) => `prone_${weapon}` as const),
  ...LOADOUT_ARMOR_ART.map((armor) => `armor_${armor}_ally` as const),
  ...WEAPON_POSES.map((weapon) => `weapon_${weapon}` as const),
];
export const LOADOUT_ICON_IDS = [...LOADOUT_ARMOR_ART, ...PRIMARY_WEAPON_ART, ...LOADOUT_GEAR_ART];
export type LoadoutIconKey = `ui_loadout_${(typeof LOADOUT_ICON_IDS)[number]}`;
export const paintMaskKey = (layer: LoadoutLayerKey): PaintMaskKey =>
  `loadout_layer_mask_${layer.slice('loadout_layer_'.length) as LoadoutLayerName}`;

export function primaryShadeForLayer(layer: LoadoutLayerKey): number {
  return layer === 'loadout_layer_helmet_ally' ||
    layer === 'loadout_layer_armor_ghillie_ally' ||
    layer === 'loadout_layer_ghillie_hood' ||
    layer === 'loadout_layer_prone_ghillie' ||
    layer === 'loadout_layer_prone_helmet'
    ? 0.84
    : 1;
}

export type PreviewPose = 'primary' | 'sidearm' | 'prone';
export interface SoldierLoadoutArt {
  armor: string;
  weapon: string;
  prone?: boolean;
  classId?: ClassId;
}

export function loadoutIconKey(id: string): LoadoutIconKey {
  const icon = LOADOUT_ICON_IDS.find((entry) => entry === id) ?? 'gear_placeholder';
  return `ui_loadout_${icon}`;
}

export function loadoutLayerKeys(art: SoldierLoadoutArt): readonly LoadoutLayerKey[] | undefined {
  const armor = LOADOUT_ARMOR_ART.find((entry) => entry === art.armor);
  const weapon = WEAPON_POSES.find((entry) => entry === art.weapon);
  if (!armor || !weapon) return undefined;
  if (art.prone) {
    const proneWeapon = PRONE_WEAPON_ART.find((id) => id === weapon);
    if (!proneWeapon) return undefined;
    const arms = `loadout_layer_prone_${proneWeapon}` as const;
    return armor === 'ghillie'
      ? [arms, 'loadout_layer_prone_ghillie']
      : [
          arms,
          armor === 'light' ? 'loadout_layer_prone_uniform' : 'loadout_layer_prone_medium',
          'loadout_layer_prone_helmet',
        ];
  }
  const layers: LoadoutLayerKey[] = [];
  if (armor !== 'ghillie') layers.push('loadout_layer_armor_light_ally');
  if (armor !== 'light') layers.push(`loadout_layer_armor_${armor}_ally`);
  layers.push(`loadout_layer_weapon_${weapon}`);
  if (armor !== 'ghillie') layers.push('loadout_layer_helmet_ally');
  else if (Object.values(SIDEARM_ART).includes(weapon)) layers.push('loadout_layer_ghillie_hood');
  return layers;
}

const WEAPON_ART_BY_LOADOUT: Partial<Record<WeaponId, WeaponArt>> = {
  rifle: 'semi_auto_rifle',
  assaultRifle: 'assault_rifle',
  smg: 'drum_smg',
  shield: 'shield',
  sniper: 'scoped_rifle',
  scopedRifle: 'scoped_rifle',
  silencedSniper: 'silenced_sniper',
  antiTankRifle: 'anti_tank_rifle',
};

const SIDEARM_ART: Record<SidearmId, WeaponArt> = {
  pistol: 'pistol',
  revolver: 'revolver',
  silencedPistol: 'silenced_pistol',
};

export function previewPoses(loadout: Loadout): PreviewPose[] {
  const poses: PreviewPose[] = ['primary'];
  if (loadout.sidearm) poses.push('sidearm');
  if (loadout.classId === 'recon' && WEAPON_ART_BY_LOADOUT[loadout.weapon]) poses.push('prone');
  return poses;
}

/** Unsupported weapons keep their original full-figure sprite. */
export function artForLoadout(
  loadout: Loadout,
  pose: PreviewPose = 'primary',
): SoldierLoadoutArt | undefined {
  const weapon =
    pose === 'sidearm' && loadout.sidearm
      ? SIDEARM_ART[loadout.sidearm]
      : WEAPON_ART_BY_LOADOUT[loadout.weapon];
  if (!weapon) return undefined;
  return { classId: loadout.classId, armor: loadout.armor, weapon, prone: pose === 'prone' };
}
