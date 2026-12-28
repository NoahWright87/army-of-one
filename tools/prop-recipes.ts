import { propPixels, type PropKey } from '../src/content/props';
import { SPRITE_PX_PER_METER } from '../src/content/soldier-art';

// Footprints in sprite pixels, measured from top left. Heights above ground in pixels.
function part(
  model: string,
  x: number,
  y: number,
  w: number,
  h: number,
  height: number,
  base = 0,
  turn = 0,
  tint = 0xffffff,
  pitch = 0,
) {
  return { model, x, y, w, h, height, base, turn, tint, pitch };
}
function suite(w: number, h: number, n: number, stools = false) {
  const seat = stools ? 'chair_stool_wood' : 'chair_A_wood';
  return [
    part('table_medium_long', 0, 12, w, h - 24, 38),
    ...Array.from({ length: n }, (_, i) => {
      const x = ((i + 0.5) * w) / n - 10;
      return [
        part(seat, x, 0, 20, 17, stools ? 24 : 45, 0, 0),
        part(seat, x, h - 17, 20, 17, stools ? 24 : 45, 0, 2),
      ];
    }).flat(),
  ];
}
// Pitch in degrees exposes appliance fronts and cabinet drawers to the fixed overhead camera.
// Shared construction pieces double as rails, roof battens, masonry and lift supports.
const border = 'kenney/building/border';
const panel = 'kenney/building/roof-flat-center';
const chimney = 'kenney/building/roof-flat-square';
const post = 'kenney/building/column-thin';
const porcelain = 0xeee6d4;
const slate = 0x8f9996;
const brick = 0xb36c46;

export const recipes = {
  sofa: [part('couch_pillows', 0, 0, 112, 40, 44)],
  armchair: [part('armchair_pillows', 0, 0, 40, 40, 42)],
  bed: [part('bed_double_A', 0, 0, 84, 96, 40)],
  dresser: [part('cabinet_medium_decorated', 0, 0, 80, 28, 60)],
  kitchen_counter: [part('cabinet_small', 0, 0, 64, 32, 44)],
  hall_bench: [part('table_long', 0, 0, 64, 24, 23)],
  dining_table: suite(112, 64, 3),
  breakfast_table: suite(64, 64, 2),
  mess_table: suite(80, 80, 2, true),
  meeting_table: [...suite(192, 64, 6), part('book_single', 72, 21, 38, 22, 5, 39)],
  desk: [
    part('table_medium_long', 0, 0, 96, 31, 37),
    part('chair_A_wood', 38, 25, 22, 15, 48, 0, 2),
    part('book_single', 32, 9, 15, 19, 4, 38),
    part('lamp_table', 76, 3, 15, 15, 24, 38),
  ],
  front_desk: [
    part('cabinet_small', 0, 0, 112, 32, 55),
    part('book_set', 4, 6, 28, 14, 14, 56),
    part('book_single', 60, 8, 18, 18, 4, 56),
  ],
  picnic_table: [
    part('table_long', 0, 19, 96, 42, 38),
    part('table_long', 0, 0, 96, 13, 23),
    part('table_long', 0, 67, 96, 13, 23),
  ],
  park_bench: [part('table_long', 0, 6, 96, 26, 23), part('barrier', 0, 0, 96, 7, 44)],
  porch_post: [part('column', 0, 0, 20, 20, 90)],
  stairs: [part('stairs_wood', 0, 0, 60, 192, 160)],
  pallet_stack: [part('crates_stacked', 0, 0, 96, 96, 75)],
  storage_rack: [
    part('table_long', 0, 0, 144, 48, 50),
    ...Array.from({ length: 4 }, (_, i) => part('box_large', i * 35 + 3, 5, 33, 38, 35, 51)),
  ],
  workbench: [
    part('table_long', 0, 0, 144, 32, 44),
    part('box_large', 6, 4, 25, 24, 20, 45),
    part('lamp_table', 118, 5, 19, 19, 25, 45),
  ],
  kitchen_island: [
    part('kenney/furniture/kitchenCabinet', 0, 0, 42, 38, 44),
    part('kenney/furniture/kitchenSink', 42, 0, 40, 38, 44),
    part('kenney/furniture/kitchenCabinet', 82, 0, 42, 38, 44),
    ...[17, 85].map((x) => part('chair_stool_wood', x, 35, 22, 21, 27)),
  ],
  fridge: [part('kenney/furniture/kitchenFridgeLarge', 0, 0, 48, 40, 86, 0, 0, porcelain, -18)],
  washer: [
    part('kenney/furniture/washer', 0, 0, 35, 32, 42, 0, 0, porcelain, -90),
    part('kenney/furniture/dryer', 37, 0, 35, 32, 38, 0, 0, 0xc3d0ce, -90),
  ],
  bathtub: [part('kenney/furniture/bathtub', 0, 0, 80, 44, 31, 0, 1, porcelain)],
  shower: [part('kenney/furniture/shower', 0, 0, 84, 44, 94, 0, 0, porcelain)],
  vanity: [part('kenney/furniture/bathroomCabinetDrawer', 0, 0, 76, 24, 42, 0, 0, porcelain)],
  trash_bins: [0, 36].map((x) =>
    part('kenney/furniture/trashcan', x, 0, 36, 36, 38, 0, 0, 0xbfc2ad, -12),
  ),
  filing_cabinets: [0, 29, 58].map((x) =>
    part('kenney/furniture/bookcaseClosed', x, 0, 30, 36, 71, 0, 0, 0x8db8ee, -30),
  ),
  porch_rail: [part(border, 0, 1, 64, 6, 34), part(post, 27, 0, 10, 8, 43)],
  picket_fence: [
    part(border, 0, 4, 128, 5, 29),
    ...Array.from({ length: 10 }, (_, i) => part(post, 2 + i * 12.8, 0, 8, 13, 39)),
  ],
  fireplace: [
    part(panel, 0, 0, 104, 44, 5, 0, 0, slate),
    part(border, 5, 0, 94, 29, 76, 0, 0, brick),
    part(panel, 37, 5, 30, 18, 3, 76, 0, 0x30241c),
    part(chimney, 34, 2, 36, 24, 18, 76, 0, porcelain),
    ...[6, 80].map((x) => part(post, x, 24, 18, 16, 57, 0, 0, brick)),
  ],
  garden_shed: [
    part(panel, 3, 2, 154, 119, 105, 0, 0, 0xb79263),
    ...Array.from({ length: 7 }, (_, i) => part(border, i * 26, 0, 4, 122, 4, 105, 1, 0xa28252)),
    part(border, 0, 55, 160, 11, 9, 112, 0, 0xc2996a),
    part(chimney, 110, 16, 24, 24, 25, 111, 0, brick),
    part(border, 58, 120, 44, 8, 60, 0, 0, brick),
  ],
  parked_car: [
    part('kenney/car/truck', 0, 0, 96, 224, 78, 0, 0, 0xcc9273),
    part('box_large', 19, 20, 33, 34, 21, 79),
    part('box_large', 49, 38, 29, 30, 20, 79),
  ],
  truck_on_lift: [
    ...[6, 70].map((x) => part(border, x, 0, 20, 224, 23, 0, 1, slate)),
    part(border, 0, 94, 96, 27, 24, 0, 0, brick),
    part('kenney/car/truck-flat', 8, 13, 80, 198, 84, 25, 0, 0xa2a681),
    part('kenney/car/wheel-dark', 22, 31, 40, 40, 14, 110, 1, 0xffffff, 90),
  ],
} satisfies Partial<Record<PropKey, ReturnType<typeof part>[]>>;
export const dungeon = [
  'column',
  'barrier',
  'table_long',
  'box_large',
  'crates_stacked',
  'stairs_wood',
];
/** Where a model is in the 3d-to-2d tool's library (its public/models). */
export function source(model: string) {
  if (model.startsWith('kenney/')) return model + '.glb';
  return dungeon.includes(model)
    ? 'dungeon/' + model + '.gltf.glb'
    : 'furniture/' + model + '.gltf';
}

/** Upholstery is muted, whatever the model has. */
const CUSHIONS = '#a7b996';
/** These two also get a strip of falling over, for docs/art. */
const TOPPLES: readonly string[] = ['sofa', 'armchair'];

/** The recipes as the JSON the tool reads (its docs/CLI.md). */
export function propList() {
  const props = (Object.keys(recipes) as (keyof typeof recipes)[]).map((key) => [
    key,
    {
      ...propPixels(key),
      parts: recipes[key].map(({ model, tint, ...place }) => ({
        ...place,
        model: source(model),
        ...(model.endsWith('_pillows') ? { color: CUSHIONS } : {}),
        ...(tint === 0xffffff ? {} : { tint: `#${tint.toString(16).padStart(6, '0')}` }),
      })),
      ...(TOPPLES.includes(key) ? { topple: 6 } : {}),
    },
  ]);
  return { pxPerMeter: SPRITE_PX_PER_METER, props: Object.fromEntries(props) as object };
}
