import type { PropKey } from '../src/content/props';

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
) {
  return { model, x, y, w, h, height, base, turn };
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
} satisfies Partial<Record<PropKey, ReturnType<typeof part>[]>>;
export const dungeon = [
  'column',
  'barrier',
  'table_long',
  'box_large',
  'crates_stacked',
  'stairs_wood',
];
export function source(model: string) {
  return dungeon.includes(model)
    ? 'dungeon/' + model + '.gltf.glb'
    : 'furniture/' + model + '.gltf';
}
