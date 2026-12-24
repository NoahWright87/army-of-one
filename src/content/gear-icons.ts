/** Pictures of what a soldier or vehicle carries: `assets/gear/`, 64 px, one flat outlined style. */
export const GEAR_ICONS = {
  armor_light: 'Light vest',
  armor_medium: 'Vest with a chest plate',
  armor_heavy: 'Vest with a big plate',
  armor_ghillie: 'Ghillie suit leaves',
  frag: 'Frag grenade',
  molotov: 'Bottle with a burning rag',
  sandbags: 'Stack of sandbags',
  medkit: 'Medic bag with a cross',
  mineDetector: 'Mine detector',
  binoculars: 'Binoculars',
  bandolier: 'Belt of cartridges',
  boots: 'Combat boot',
  body_light: 'Thin armor plate with speed lines',
  body_heavy: 'Thick armor plate',
} as const;

export type GearIcon = keyof typeof GEAR_ICONS;
