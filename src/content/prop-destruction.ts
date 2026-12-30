import type { PropKey } from './props';

export const BREAK_STYLES = ['papers', 'water', 'server', 'drum', 'vehicle'] as const;
export type BreakStyle = (typeof BREAK_STYLES)[number];

export const PROP_BREAKS = {
  desk: 'papers',
  front_desk: 'papers',
  filing_cabinets: 'papers',
  vanity: 'water',
  kitchen_island: 'water',
  toilet: 'water',
  server_rack: 'server',
  oil_drum: 'drum',
  parked_car: 'vehicle',
  truck_on_lift: 'vehicle',
  wrecked_tank: 'vehicle',
  landing_craft: 'vehicle',
} as const satisfies Partial<Record<PropKey, BreakStyle>>;
export type BreakableProp = keyof typeof PROP_BREAKS;
export const isBreakableProp = (prop: PropKey): prop is BreakableProp =>
  Object.hasOwn(PROP_BREAKS, prop);
export const wreckImage = <K extends PropKey>(prop: K): `wreck_${K}` => `wreck_${prop}`;

export const PROP_BREAK_SHEET = {
  key: 'fx_prop_break',
  file: 'effects/prop_break.png',
  side: 128,
  frames: 8,
  ticksPerFrame: 5,
} as const;
