/**
 * Named things in and around buildings ([D251]): what to find or model, how big it is, and how it
 * plays. Pure data, one entry per thing: the labelled placeholder picture, the asset manifest, the
 * shopping list (`docs/art/PROPS.md`), the game and the map editor all read it.
 *
 * Sizes are in feet, as floor plans are. The picture is seen from straight above with the prop's
 * **front at the bottom edge** (a sofa's seat, a bed's foot, a car's bonnet); the game turns it.
 */
import type { CoverMaterial } from '../sim/world/map';

export interface PropDef {
  /** Written on the placeholder. */
  label: string;
  where: 'house' | 'garage' | 'yard' | 'office' | 'depot' | 'base' | 'battlefield';
  /** Width (along its front) and depth, in feet. */
  size: readonly [number, number];
  /**
   * How it plays: a cover material, `solid` (as tall as a wall), `hedge` (hides you, stops
   * nothing) or `none` (only a picture).
   */
  plays: CoverMaterial | 'solid' | 'hedge' | 'none';
  /** One picture repeats along a longer piece (counters, racks, fences). */
  repeats?: true;
  /** What to look for, for whoever picks the model. */
  brief: string;
}

const defs = {
  // Living rooms, kitchens, bedrooms
  sofa: {
    label: 'Sofa',
    where: 'house',
    size: [7, 2.5],
    plays: 'furniture',
    brief: 'Three-seat fabric sofa with cushions, back along the top edge.',
  },
  armchair: {
    label: 'Arm chair',
    where: 'house',
    size: [2.5, 2.5],
    plays: 'furniture',
    brief: 'Upholstered armchair, back along the top edge.',
  },
  dining_table: {
    label: 'Dining table',
    where: 'house',
    size: [7, 4],
    plays: 'furniture',
    brief: 'Wooden dining table with six chairs tucked in.',
  },
  breakfast_table: {
    label: 'Small table',
    where: 'house',
    size: [4, 4],
    plays: 'furniture',
    brief: 'Small square kitchen table with chairs tucked in.',
  },
  bed: {
    label: 'Bed',
    where: 'house',
    size: [5.25, 6],
    plays: 'furniture',
    brief: 'Made-up double bed, pillows at the top edge, foot at the bottom.',
  },
  dresser: {
    label: 'Dresser',
    where: 'house',
    size: [5, 1.75],
    plays: 'furniture',
    brief: 'Low chest of drawers with a lamp on top.',
  },
  hall_bench: {
    label: 'Bench',
    where: 'house',
    size: [4, 1.5],
    plays: 'furniture',
    brief: 'Mudroom bench with shoes under it and coat hooks behind.',
  },
  kitchen_counter: {
    label: 'Counter',
    where: 'house',
    size: [4, 2],
    plays: 'halfWall',
    repeats: true,
    brief: 'Length of kitchen counter over cabinets; both ends plain so copies join.',
  },
  kitchen_island: {
    label: 'Kitchen island',
    where: 'house',
    size: [7.75, 3.5],
    plays: 'halfWall',
    brief: 'Kitchen island with a stone top, a sink and two stools.',
  },
  fridge: {
    label: 'Fridge',
    where: 'house',
    size: [3, 2.5],
    plays: 'solid',
    brief: 'Tall double-door fridge from above.',
  },
  washer: {
    label: 'Washer',
    where: 'house',
    size: [4.5, 2],
    plays: 'halfWall',
    brief: 'Washing machine and dryer side by side.',
  },
  bathtub: {
    label: 'Bath tub',
    where: 'house',
    size: [5, 2.75],
    plays: 'halfWall',
    brief: 'White bathtub with a tap at one end.',
  },
  shower: {
    label: 'Shower',
    where: 'house',
    size: [5.25, 2.75],
    plays: 'halfWall',
    brief: 'Walk-in shower tray with a glass front.',
  },
  vanity: {
    label: 'Vanity',
    where: 'house',
    size: [4.75, 1.5],
    plays: 'halfWall',
    brief: 'Bathroom cabinet with a sink set in the top.',
  },
  toilet: {
    label: 'Toilet',
    where: 'house',
    size: [2, 3],
    plays: 'furniture',
    brief: 'White porcelain toilet with a cistern and open bowl, facing the bottom edge.',
  },
  fireplace: {
    label: 'Fire place',
    where: 'house',
    size: [6.5, 2.75],
    plays: 'solid',
    brief: 'Brick chimney breast with a hearth at the bottom edge.',
  },
  stairs: {
    label: 'Stairs',
    where: 'house',
    size: [3.75, 12],
    plays: 'solid',
    brief: 'Straight flight of stairs going up out of view, bottom step at the bottom edge.',
  },
  porch_post: {
    label: 'Post',
    where: 'house',
    size: [1.25, 1.25],
    plays: 'solid',
    brief: 'Square white porch column.',
  },
  porch_rail: {
    label: 'Rail',
    where: 'house',
    size: [4, 0.5],
    plays: 'halfWall',
    repeats: true,
    brief: 'Length of white porch railing; copies join end to end.',
  },
  // Garages
  parked_car: {
    label: 'Car',
    where: 'garage',
    size: [6, 14],
    plays: 'halfWall',
    brief: 'Family car or SUV, bonnet at the bottom edge.',
  },
  workbench: {
    label: 'Work bench',
    where: 'garage',
    size: [9, 2],
    plays: 'crate',
    brief: 'Heavy wooden workbench with tools and a vice.',
  },
  // Yards and the street
  picket_fence: {
    label: 'Picket fence',
    where: 'yard',
    size: [8, 0.8],
    plays: 'picketFence',
    repeats: true,
    brief: 'Panel of white wooden picket fence; copies join end to end.',
  },
  hedge: {
    label: 'Hedge',
    where: 'yard',
    size: [6, 4],
    plays: 'hedge',
    repeats: true,
    brief: 'Clipped box hedge, chest high; copies join end to end.',
  },
  tree_trunk: {
    label: 'Tree',
    where: 'yard',
    size: [2.5, 2.5],
    plays: 'tree',
    brief: 'Tree trunk cut off above head height, roots flaring. The leaves are `tree_canopy`.',
  },
  tree_canopy: {
    label: 'Tree top',
    where: 'yard',
    size: [14, 14],
    plays: 'none',
    brief: 'Leafy crown of a garden tree, round, on its own. Drawn see-through over soldiers.',
  },
  garden_shed: {
    label: 'Shed',
    where: 'yard',
    size: [10, 8],
    plays: 'solid',
    brief: 'Small wooden garden shed: its roof from above, door at the bottom edge.',
  },
  picnic_table: {
    label: 'Picnic table',
    where: 'yard',
    size: [6, 5],
    plays: 'furniture',
    brief: 'Wooden picnic table with its two benches.',
  },
  park_bench: {
    label: 'Park bench',
    where: 'yard',
    size: [6, 2],
    plays: 'furniture',
    brief: 'Slatted park bench, back along the top edge.',
  },
  playset: {
    label: 'Play set',
    where: 'yard',
    size: [10, 8],
    plays: 'furniture',
    brief: 'Wooden climbing frame with a slide.',
  },
  trash_bins: {
    label: 'Bins',
    where: 'yard',
    size: [4.5, 2.25],
    plays: 'furniture',
    brief: 'Two wheeled household bins side by side.',
  },
  // Offices
  desk: {
    label: 'Desk',
    where: 'office',
    size: [6, 2.5],
    plays: 'furniture',
    repeats: true,
    brief: 'Office desk with a computer and papers, chair at the bottom edge.',
  },
  front_desk: {
    label: 'Front desk',
    where: 'office',
    size: [7, 2],
    plays: 'halfWall',
    brief: 'Reception counter with a ledger and a phone.',
  },
  meeting_table: {
    label: 'Meeting table',
    where: 'office',
    size: [12, 4],
    plays: 'furniture',
    brief: 'Long briefing table with chairs and a map spread on it.',
  },
  filing_cabinets: {
    label: 'Files',
    where: 'office',
    size: [5.5, 2.25],
    plays: 'halfWall',
    repeats: true,
    brief: 'Row of steel filing cabinets.',
  },
  mess_table: {
    label: 'Mess table',
    where: 'office',
    size: [5, 5],
    plays: 'furniture',
    brief: 'Square canteen table with four stools.',
  },
  // Warehouses and workshops
  storage_rack: {
    label: 'Storage rack',
    where: 'depot',
    size: [9, 3],
    plays: 'crate',
    repeats: true,
    brief: 'Steel pallet rack loaded with boxes; copies join end to end.',
  },
  pallet_stack: {
    label: 'Pallets',
    where: 'depot',
    size: [6, 6],
    plays: 'crate',
    repeats: true,
    brief: 'Shrink-wrapped goods stacked on wooden pallets.',
  },
  truck_on_lift: {
    label: 'Truck on lift',
    where: 'depot',
    size: [6, 14],
    plays: 'halfWall',
    brief: 'Army utility truck on a workshop lift, bonnet up, front at the bottom edge.',
  },
  // [D257] Around the HQ base
  bunk_bed: {
    label: 'Bunk',
    where: 'base',
    size: [3.5, 7],
    plays: 'furniture',
    brief: 'Steel army bunk bed, made up tight, pillows at the top edge.',
  },
  footlocker: {
    label: 'Footlocker',
    where: 'base',
    size: [3, 1.5],
    plays: 'crate',
    brief: 'Olive green footlocker with stencilled lettering.',
  },
  weapon_rack: {
    label: 'Weapon rack',
    where: 'base',
    size: [6, 1.5],
    plays: 'halfWall',
    repeats: true,
    brief: 'Wall rack of rifles standing upright, muzzles to the top edge.',
  },
  briefing_board: {
    label: 'Briefing board',
    where: 'base',
    size: [8, 1],
    plays: 'solid',
    brief: 'Whiteboard on legs covered in a map, pins and arrows, front at the bottom edge.',
  },
  projector_screen: {
    label: 'Screen',
    where: 'base',
    size: [10, 1],
    plays: 'none',
    brief: 'Pull-down projection screen showing a grainy battle replay.',
  },
  film_chairs: {
    label: 'Chairs',
    where: 'base',
    size: [10, 2],
    plays: 'furniture',
    repeats: true,
    brief: 'Row of folding chairs facing the top edge.',
  },
  lab_bench: {
    label: 'Lab bench',
    where: 'base',
    size: [8, 3],
    plays: 'furniture',
    repeats: true,
    brief: 'Workbench with a half-built gadget, a soldering iron and a laptop.',
  },
  server_rack: {
    label: 'Servers',
    where: 'base',
    size: [2.5, 3.5],
    plays: 'halfWall',
    repeats: true,
    brief: 'Rack of humming computer servers with blinking lights.',
  },
  jersey_barrier: {
    label: 'Barrier',
    where: 'base',
    size: [10, 2],
    plays: 'halfWall',
    repeats: true,
    brief: 'Concrete jersey barrier, scuffed and stencilled.',
  },
  guard_booth: {
    label: 'Guard booth',
    where: 'base',
    size: [6, 6],
    plays: 'solid',
    brief: 'Small sentry booth with windows all round and a flat roof.',
  },
  flag_pole: {
    label: 'Flag',
    where: 'base',
    size: [3, 3],
    plays: 'none',
    brief: 'Flagpole on a round concrete base, the flag stretched out by the wind.',
  },
  radar_dish: {
    label: 'Radar',
    where: 'base',
    size: [10, 10],
    plays: 'solid',
    brief: 'Radar dish on a lattice mount, angled up at the sky.',
  },
  radio_mast: {
    label: 'Antenna',
    where: 'base',
    size: [3, 3],
    plays: 'solid',
    brief: 'Tall radio mast on a concrete footing, guy wires out to the corners.',
  },
  phone_bank: {
    label: 'Phones',
    where: 'base',
    size: [6, 2],
    plays: 'furniture',
    repeats: true,
    brief: 'Row of olive field telephones and a switchboard on a narrow table.',
  },
  parked_jeep: {
    label: 'Jeep',
    where: 'base',
    size: [6, 12],
    plays: 'halfWall',
    brief: 'Open-top army jeep parked, bonnet at the bottom edge.',
  },
  tank_hulk: {
    label: 'Tank hulk',
    where: 'base',
    size: [12, 22],
    plays: 'solid',
    brief: 'Burnt-out tank used as a gunnery target, hull riddled with holes, front at the bottom.',
  },
  ammo_crates: {
    label: 'Ammo',
    where: 'base',
    size: [4, 3],
    plays: 'crate',
    repeats: true,
    brief: 'Stack of olive ammunition boxes.',
  },
  pt_bars: {
    label: 'Pull-up bars',
    where: 'base',
    size: [8, 3],
    plays: 'none',
    brief: 'Outdoor pull-up and dip bars on a gravel patch.',
  },
  // WW2 battlefields (Normandy, [D255])
  tank_trap: {
    label: 'Tank trap',
    where: 'battlefield',
    size: [4.5, 4.5],
    plays: 'halfWall',
    brief: 'Czech hedgehog: three steel beams crossed at the middle, rusty, sand at its feet.',
  },
  belgian_gate: {
    label: 'Belgian gate',
    where: 'battlefield',
    size: [10, 3],
    plays: 'halfWall',
    brief: 'Heavy steel gate frame with bracing behind it, on concrete rollers, seaweed on it.',
  },
  beach_stake: {
    label: 'Stake',
    where: 'battlefield',
    size: [1.5, 5],
    plays: 'crate',
    brief: 'Thick wooden log driven into sand at a slant, a flat mine tied to its top end.',
  },
  barbed_wire: {
    label: 'Barbed wire',
    where: 'battlefield',
    size: [8, 2],
    plays: 'fence',
    repeats: true,
    brief: 'Coils of barbed wire on short pickets, see-through; copies join end to end.',
  },
  oil_drum: {
    label: 'Oil drum',
    where: 'battlefield',
    size: [4, 4],
    plays: 'drum',
    brief: 'Weathered red steel drum with a rolled rim, bung caps and a faded hazard plate.',
  },
  wrecked_tank: {
    label: 'Wrecked tank',
    where: 'battlefield',
    size: [8.5, 16],
    plays: 'halfWall',
    brief: 'Burnt-out Sherman with a collapsed canvas swimming screen, gun at the bottom edge.',
  },
  flak_gun: {
    label: 'Flak',
    where: 'battlefield',
    size: [5, 6],
    plays: 'none',
    brief:
      'Light anti-aircraft gun on a round mount with a small shield, barrel at the bottom edge.',
  },
  howitzer: {
    label: 'Field gun',
    where: 'battlefield',
    size: [5.5, 9],
    plays: 'none',
    brief:
      'German 10.5 cm field howitzer: two wheels, shield, split trail; barrel at the bottom edge.',
  },
  shingle_bank: {
    label: 'Shingle',
    where: 'battlefield',
    size: [10, 4],
    plays: 'halfWall',
    repeats: true,
    brief:
      'Low bank of fist-sized grey beach stones, steep on the sea side; copies join end to end.',
  },
  bangalore: {
    label: 'Bangalore',
    where: 'battlefield',
    size: [1.25, 6],
    plays: 'drum',
    brief:
      'Bangalore torpedo: three olive steel tubes joined end to end, a fuse at the bottom edge.',
  },
  gun_88: {
    label: '88',
    where: 'battlefield',
    size: [6, 12],
    plays: 'none',
    brief: 'German 8.8 cm gun on a fixed mount: wide shield, very long barrel at the bottom edge.',
  },
  landing_craft: {
    label: 'Wrecked boat',
    where: 'battlefield',
    size: [11, 30],
    plays: 'halfWall',
    brief: 'Burnt-out wooden landing craft on the sand, steel ramp down at the top edge.',
  },
  field_radio: {
    label: 'Radio',
    where: 'battlefield',
    size: [4, 2.5],
    plays: 'furniture',
    brief:
      'Field radio on a folding table from above: grey-green metal set, headphones, cable, no emblems.',
  },
  bridge_girder: {
    label: 'Girder',
    where: 'battlefield',
    size: [12, 1.5],
    plays: 'halfWall',
    repeats: true,
    brief:
      'Side girder of a steel road bridge from above: riveted top beam, grey paint, some rust.',
  },
  bridge_tower: {
    label: 'Lift tower',
    where: 'battlefield',
    size: [5, 10],
    plays: 'solid',
    brief:
      'Leg of a rolling bascule bridge from above: a tall riveted steel frame with its share of the counterweight.',
  },
  church_pew: {
    label: 'Pew',
    where: 'battlefield',
    size: [7, 2],
    plays: 'furniture',
    brief: 'Long wooden church pew, back along the top edge.',
  },
  gravestone: {
    label: 'Grave',
    where: 'battlefield',
    size: [2.5, 1.25],
    plays: 'halfWall',
    brief: 'Old weathered headstone from above, a little moss.',
  },
} as const satisfies Record<string, PropDef>;

export type PropKey = keyof typeof defs;
export const PROPS: Readonly<Record<PropKey, PropDef>> = defs;
export const PROP_KEYS = Object.keys(defs) as PropKey[];

export const isPropKey = (k: unknown): k is PropKey =>
  typeof k === 'string' && Object.prototype.hasOwnProperty.call(defs, k);

/** Picture pixels per foot. The game shows 16 world units per foot (`BLOCK_TUNING.floorPlan`). */
export const PROP_PIXELS_PER_FOOT = 16;
export const propPixels = (k: PropKey): { w: number; h: number } => ({
  w: Math.round(PROPS[k].size[0] * PROP_PIXELS_PER_FOOT),
  h: Math.round(PROPS[k].size[1] * PROP_PIXELS_PER_FOOT),
});

/** The asset manifest's key of a prop's picture. */
export const propImage = <K extends PropKey>(k: K): `prop_${K}` => `prop_${k}`;

/**
 * Which way a prop's front points if nobody says: 90 (south), or 0 (east) when the picture has to
 * lie on its side to fit `w` × `h`. Degrees clockwise from east, like every facing.
 */
export function defaultFacing(k: PropKey, w: number, h: number): number {
  const [pw, ph] = PROPS[k].size;
  return pw === ph || w === h || pw > ph === w > h ? 90 : 0;
}
