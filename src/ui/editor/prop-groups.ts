/** The Props tab's sections, and what of it is on the map already. Pure. */
import type { ImageKey } from '../../content/assets';
import { propImage, type PropKey } from '../../content/props';
import type { BlockItem } from '../../gen/block';

/** In the order they're listed. */
export const PROP_GROUPS = [
  'signs',
  'living',
  'kitchen',
  'yard',
  'office',
  'depot',
  'vehicles',
  'base',
  'battlefield',
  'pictures',
  'stations',
  'people',
] as const;
export type PropGroup = (typeof PROP_GROUPS)[number];

/** Every named prop has a section: a new one doesn't compile until it's given one. */
export const PROP_GROUP_OF: Record<PropKey, PropGroup> = {
  sofa: 'living',
  armchair: 'living',
  dining_table: 'living',
  breakfast_table: 'living',
  bed: 'living',
  dresser: 'living',
  hall_bench: 'living',
  fireplace: 'living',
  stairs: 'living',
  kitchen_counter: 'kitchen',
  kitchen_island: 'kitchen',
  fridge: 'kitchen',
  washer: 'kitchen',
  bathtub: 'kitchen',
  shower: 'kitchen',
  vanity: 'kitchen',
  toilet: 'kitchen',
  porch_post: 'yard',
  porch_rail: 'yard',
  picket_fence: 'yard',
  hedge: 'yard',
  tree_trunk: 'yard',
  tree_canopy: 'yard',
  garden_shed: 'yard',
  picnic_table: 'yard',
  park_bench: 'yard',
  playset: 'yard',
  trash_bins: 'yard',
  gravestone: 'yard',
  desk: 'office',
  front_desk: 'office',
  meeting_table: 'office',
  filing_cabinets: 'office',
  mess_table: 'office',
  briefing_board: 'office',
  projector_screen: 'office',
  film_chairs: 'office',
  phone_bank: 'office',
  church_pew: 'office',
  workbench: 'depot',
  storage_rack: 'depot',
  pallet_stack: 'depot',
  oil_drum: 'depot',
  parked_car: 'vehicles',
  truck_on_lift: 'vehicles',
  parked_jeep: 'vehicles',
  tank_hulk: 'vehicles',
  wrecked_tank: 'vehicles',
  landing_craft: 'vehicles',
  flak_gun: 'vehicles',
  howitzer: 'vehicles',
  gun_88: 'vehicles',
  bunk_bed: 'base',
  footlocker: 'base',
  weapon_rack: 'base',
  lab_bench: 'base',
  server_rack: 'base',
  jersey_barrier: 'base',
  guard_booth: 'base',
  flag_pole: 'base',
  radar_dish: 'base',
  radio_mast: 'base',
  field_radio: 'base',
  ammo_crates: 'base',
  pt_bars: 'base',
  tank_trap: 'battlefield',
  belgian_gate: 'battlefield',
  beach_stake: 'battlefield',
  barbed_wire: 'battlefield',
  shingle_bank: 'battlefield',
  bangalore: 'battlefield',
  bridge_girder: 'battlefield',
  bridge_tower: 'battlefield',
};

/** Which tile of the Props tab makes this thing (null: another tab's). */
export function tileOf(it: BlockItem): string | null {
  if ('prop' in it && it.prop) return propImage(it.prop);
  switch (it.kind) {
    case 'prop':
      return it.image;
    case 'target':
      return TARGET_TILE;
    case 'station':
      return `station:${it.station}`;
    case 'npc':
      return `npc:${it.npc}`;
    default:
      return null;
  }
}
export const TARGET_TILE: ImageKey = 'target_dummy';

/** How many of each tile's thing are on the map. */
export function usedTiles(items: readonly BlockItem[]): Map<string, number> {
  const used = new Map<string, number>();
  for (const it of items) {
    const tile = tileOf(it);
    if (tile) used.set(tile, (used.get(tile) ?? 0) + 1);
  }
  return used;
}
