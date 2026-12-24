/**
 * `npm run gen:buildings`: writes the campaign's building blocks into `src/content/blocks/`
 * ([D242], [D243]):
 *
 * - **Houses** (`house-*`): a traced floor plan with a straight road along its front, crossing the
 *   block's edges where every road does, so houses line streets.
 * - **Warehouse**: the Air Force's standard warehouse, whole, on a road.
 * - **Depot chunks** (`depot-*`, and `base-depot-*` on concrete): 15-tile lengths of one long hall
 *   (44 ft wide, as the Air Force's shops are). A hall's open end only matches another hall's, so
 *   they join into buildings of any size, closed by `*-end` pieces.
 *
 * The results are ordinary blocks: open them in the editor. Running this again overwrites them.
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { HOUSE_A, HOUSE_B, HOUSE_C, WAREHOUSE } from '../src/content/floorplans';
import { BLOCK_VERSION, blockToJson, validateBlock } from '../src/gen/block';
import type { BlockDef, BlockItem, CellPoint, CellRect, GroupUnit } from '../src/gen/block';
import { floorPlanItems, pave } from '../src/gen/floorplan';
import { orientRect } from '../src/gen/transform';

const N = 15;
type Role = GroupUnit['role'];

/** A block under construction: ground you paint on and items you add. */
class Draft {
  readonly rows: string[][];
  readonly items: BlockItem[] = [];
  private readonly groups: BlockDef['groups'] = [];
  private n = 0;

  constructor(
    readonly id: string,
    readonly name: string,
    readonly slotsW: number,
    readonly slotsH: number,
    readonly maxCount: number | undefined,
    readonly base = 'G',
  ) {
    this.rows = Array.from({ length: slotsH * N }, () => new Array<string>(slotsW * N).fill(base));
  }
  paint(kind: string, x: number, y: number, w: number, h: number) {
    for (let r = y; r < y + h; r++) for (let c = x; c < x + w; c++) this.rows[r]![c] = kind;
    return this;
  }
  /** A road across the block, on the edge tiles every road uses. */
  road(slotRow: number) {
    const y = slotRow * N + 6;
    const w = this.slotsW * N;
    this.paint('R', 0, y, w, 3);
    this.entrance([0.5, y + 1.5], true).entrance([w - 0.5, y + 1.5], true);
    return this;
  }
  entrance(at: CellPoint, road = false) {
    this.items.push({
      id: `entrance-${++this.n}`,
      kind: 'entrance',
      at,
      priority: 0,
      ...(road ? { arrival: { kind: 'road' as const, width: 2 } } : {}),
    });
    return this;
  }
  wall(...rect: CellRect) {
    this.items.push({ id: `wall-${++this.n}`, kind: 'wall', rect, priority: 0 });
    return this;
  }
  cover(
    material: 'crate' | 'halfWall' | 'window' | 'fence' | 'sandbags' | 'drum',
    ...rects: CellRect[]
  ) {
    for (const rect of rects)
      this.items.push({
        id: `${material}-${++this.n}`,
        kind: 'cover',
        material,
        rect,
        priority: 0,
      });
    return this;
  }
  area(kind: 'bush' | 'roof', ...rect: CellRect) {
    this.items.push({ id: `${kind}-${++this.n}`, kind, rect, priority: 0 });
    return this;
  }
  capture(at: CellPoint) {
    this.items.push({ id: `capture-${++this.n}`, kind: 'capture', at, priority: 0 });
    return this;
  }
  squad(id: string, roles: readonly Role[], ...rally: CellPoint[]) {
    this.groups.push({
      id,
      units: roles.map((role, i) => ({ role, priority: Math.min(5, i + 1) as 1 | 2 | 3 | 4 | 5 })),
    });
    for (const at of rally)
      this.items.push({ id: `rally-${++this.n}`, kind: 'rally', at, group: id, priority: 0 });
    return this;
  }
  add(items: readonly BlockItem[]) {
    this.items.push(...items);
    return this;
  }
  done(): BlockDef {
    return {
      v: BLOCK_VERSION,
      id: this.id,
      name: this.name,
      ...(this.maxCount ? { maxCount: this.maxCount } : {}),
      ground: pave(
        this.rows.map((r) => r.join('')),
        this.items,
      ),
      items: this.items,
      groups: this.groups,
    };
  }
}

/** Pieces mirrored top to bottom in a `w` × `h` block: a house on the other side of the street. */
function acrossTheStreet(items: readonly BlockItem[], w: number, h: number): BlockItem[] {
  return items.map((it) =>
    'rect' in it ? { ...it, id: `s-${it.id}`, rect: orientRect(it.rect, 6, w, h) } : it,
  );
}

// ---------------------------------------------------------------------------------------------
// Houses. The road is in the middle of a slot (rows 6-8 of it), like every road block's.

const houseA = new Draft('house-a', 'House A on a street', 1, 2, 4)
  .add(floorPlanItems(HOUSE_A, [3.5, 6.5]))
  .road(1)
  .cover('fence', [1, 4, 5, 0.2], [9, 4, 5, 0.2])
  .area('bush', 1, 13, 1.5, 5)
  .area('bush', 4, 26, 6, 1.5)
  .entrance([7.5, 0.5])
  .capture([7, 13.1])
  .squad('house', ['rifleman', 'smg', 'shotgun', 'rifleman'], [7, 11.6], [6.6, 15], [9.3, 16.4]);

const houseB = new Draft('house-b', 'House B on a street', 1, 2, 4)
  .add(floorPlanItems(HOUSE_B, [2.5, 2.25]))
  .road(1)
  .paint('C', 1, 12, 2, 9)
  .area('bush', 13.4, 13, 0.6, 5)
  .cover('fence', [2, 25, 11, 0.2])
  .entrance([13.5, 0.5])
  .capture([8.3, 8.5])
  .squad('house', ['rifleman', 'smg', 'gunner', 'rifleman'], [8.3, 6.75], [8.5, 12.3], [4.6, 15.4]);

const houseC = new Draft('house-c', 'Big house C on a street', 2, 2, 3)
  .add(floorPlanItems(HOUSE_C, [2.5, 11.5]))
  .road(0)
  .paint('C', 19, 9, 6, 10)
  .cover('fence', [1, 27, 11, 0.2], [16, 27, 13, 0.2])
  .area('bush', 3, 9.6, 6, 1)
  .area('bush', 27.2, 12, 1.4, 5)
  .entrance([14, 29.5])
  .capture([7, 17.4])
  .squad(
    'house',
    ['rifleman', 'smg', 'shotgun', 'gunner', 'rifleman'],
    [7.2, 17],
    [14.6, 18.3],
    [17.4, 20.6],
  )
  .squad('yard', ['rifleman', 'grenadier'], [12, 9.8], [17.6, 12.5]);

const street = new Draft('house-street', 'Street with houses on both sides', 2, 3, 3)
  .add(floorPlanItems(HOUSE_A, [2.5, 7]))
  .add(floorPlanItems(HOUSE_B, [16.5, 2.25]))
  .add(acrossTheStreet(floorPlanItems(HOUSE_B, [3, 2.25]), 30, 45))
  .add(acrossTheStreet(floorPlanItems(HOUSE_A, [17.5, 7]), 30, 45))
  .road(1)
  .paint('C', 15, 12, 2, 9)
  .paint('C', 1, 24, 2, 9)
  .cover('fence', [13.6, 3, 0.2, 7], [1, 4, 8, 0.2], [18, 41, 9, 0.2])
  .area('bush', 12, 14, 1.2, 5)
  .area('bush', 14.6, 27, 1.4, 6)
  .entrance([12, 0.5])
  .entrance([16.5, 44.5])
  .capture([22.3, 8.5])
  .capture([21.25, 32.9])
  .squad('north', ['rifleman', 'smg', 'gunner', 'rifleman'], [22.3, 6.75], [22.5, 12.3], [6, 12.1])
  .squad(
    'south',
    ['rifleman', 'shotgun', 'smg', 'grenadier'],
    [8.8, 38.2],
    [21, 32.9],
    [20.6, 29.5],
  );

// ---------------------------------------------------------------------------------------------
// The whole warehouse.

const warehouse = new Draft('warehouse', 'Warehouse on a road', 4, 2, 2)
  .add(floorPlanItems(WAREHOUSE, [1.75, 1.25]))
  .paint('C', 40, 20, 18, 1)
  .road(1)
  .cover('crate', [20, 25.5, 3, 0.75], [44, 25.5, 3, 0.75])
  .cover('drum', [48, 26, 0.5, 0.5], [48.8, 26, 0.5, 0.5])
  .cover('sandbags', [30, 25, 3, 0.5])
  .entrance([30, 0.5])
  .entrance([30, 29.5])
  .capture([29, 10.6])
  .squad(
    'stores',
    ['rifleman', 'smg', 'gunner', 'rifleman', 'shotgun'],
    [22, 10.8],
    [35, 6.4],
    [46.4, 14],
  )
  .squad('dock', ['rifleman', 'grenadier', 'rifleman'], [51, 5], [54, 11], [31, 26.4]);

// ---------------------------------------------------------------------------------------------
// Depot chunks: a hall along x, walls on rows 1 and 13, 11 tiles (44 ft) between them.

const LO = 1;
const HI = 13;

function hall(id: string, name: string, apron: string, east: boolean, south: boolean) {
  const base = apron === 'C';
  const d = new Draft(
    `${base ? 'base-' : ''}${id}`,
    `${name}${base ? ' (in a base)' : ''}`,
    1,
    1,
    undefined,
    apron,
  );
  d.paint('X', 0, LO, east ? N : HI + 1, HI - LO + 1);
  d.paint('C', 0, LO + 1, east ? N : HI, HI - LO - 1);
  if (south) d.paint('X', LO, HI, HI - LO + 1, 2).paint('C', LO + 1, HI, HI - LO - 1, 2);
  d.area('roof', 0, LO, east ? N : HI + 1, HI - LO + 1);
  if (south) d.area('roof', LO, HI + 1, HI - LO + 1, 1);
  return d;
}
/** An opening in the hall's outer wall: a door, or a row of windows. */
const opening = (d: Draft, x: number, y: number, w: number, h: number) => d.paint('C', x, y, w, h);
function windows(d: Draft, y: number, ...xs: number[]) {
  for (const x of xs) opening(d, x, y, 1, 1).cover('window', [x, y + 0.25, 1, 0.5]);
  return d;
}

/** Module D: stock storage. */
function racks(apron: string) {
  const d = hall('depot-racks', 'Depot: storage racks', apron, true, false);
  opening(d, 6, LO, 3, 1);
  opening(d, 11, HI, 1, 1);
  for (const y of [4, 7.1, 10.2]) d.cover('crate', [2, y, 4.5, 0.75], [8.5, y, 4.5, 0.75]);
  return d
    .entrance([7.5, 0.5])
    .entrance([11.5, 14.5])
    .capture([7.5, 9])
    .squad('stores', ['rifleman', 'smg', 'rifleman', 'gunner'], [7.5, 6], [4, 9], [11.5, 5.8]);
}
/** Modules A and B: an open shop with a strip of small rooms along one side. */
function shop(apron: string) {
  const d = hall('depot-shop', 'Depot: workshop', apron, true, false);
  opening(d, 3, LO, 3, 1);
  windows(d, LO, 9, 11);
  windows(d, HI, 2, 7);
  opening(d, 11, HI, 1, 1);
  // Rooms: 16 ft deep, a door each. The bay runs through past them.
  d.wall(1, 8.9, 1, 0.25)
    .wall(3.25, 8.9, 3.75, 0.25)
    .wall(8.25, 8.9, 2.25, 0.25)
    .wall(11.75, 8.9, 2.25, 0.25);
  d.wall(1, 8.9, 0.25, 4.1)
    .wall(5, 8.9, 0.25, 4.1)
    .wall(9.5, 8.9, 0.25, 4.1)
    .wall(13.75, 8.9, 0.25, 4.1);
  d.cover('halfWall', [2, 11.4, 1.5, 0.5], [6.4, 11.4, 1.5, 0.5]);
  d.cover('crate', [12.4, 11.6, 1.5, 0.75], [9, 3, 3, 0.75]);
  d.cover('halfWall', [6.6, 5.6, 3.6, 1.4], [1.5, 6, 0.6, 2]); // a truck on the lift, a bench
  return d
    .entrance([4.5, 0.5])
    .entrance([11.5, 14.5])
    .capture([4.3, 5.3])
    .squad('shop', ['rifleman', 'shotgun', 'smg', 'grenadier'], [4.4, 4.4], [12, 7.4], [7.4, 10.2]);
}
/** The maintenance building's modules C to E: a corridor with offices off it. */
function offices(apron: string) {
  const d = hall('depot-offices', 'Depot: offices', apron, true, false);
  windows(d, HI, 2, 4, 6, 9);
  windows(d, LO, 3, 11);
  opening(d, 7, LO, 1, 1);
  opening(d, 12, HI, 1, 1);
  // Corridor (rows 2-4), then three offices.
  d.wall(1, 5, 1.5, 0.25)
    .wall(3.75, 5, 3.5, 0.25)
    .wall(8.5, 5, 3.75, 0.25)
    .wall(13.5, 5, 0.5, 0.25);
  d.wall(1, 5, 0.25, 8)
    .wall(5.4, 5, 0.25, 3.4)
    .wall(5.4, 9.8, 0.25, 3.2)
    .wall(10.4, 5, 0.25, 8)
    .wall(13.75, 5, 0.25, 8);
  d.cover(
    'halfWall',
    [1.8, 7.2, 2, 0.5],
    [1.8, 10.2, 2, 0.5],
    [6.8, 8, 0.5, 3],
    [8.6, 7, 0.5, 2],
    [11.6, 8.6, 1.4, 0.8],
  );
  return d
    .entrance([7.5, 0.5])

    .entrance([12.5, 14.5])
    .capture([7.9, 6.4])
    .squad(
      'staff',
      ['rifleman', 'smg', 'rifleman', 'medic'],
      [7.9, 6.4],
      [2.8, 6.2],
      [12.4, 6.6],
      [9, 3.5],
    );
}
/** The end of a hall: two roll-up doors in the end wall. */
function end(apron: string) {
  const d = hall('depot-end', 'Depot: loading end', apron, false, false);
  opening(d, HI, 3, 1, 3);
  opening(d, HI, 8, 1, 3);
  opening(d, 4, HI, 1, 1);
  windows(d, LO, 3, 8);
  d.cover('crate', [3, 4, 2.25, 0.75], [3, 9.5, 2.25, 1.5], [8, 6.6, 1.5, 1.5]);
  return d
    .cover('drum', [10.5, 11.6, 0.5, 0.5], [11.3, 11.6, 0.5, 0.5])
    .entrance([14.5, 4.5])
    .entrance([14.5, 9.5])
    .capture([6.6, 5.6])
    .squad(
      'dock',
      ['rifleman', 'gunner', 'rifleman', 'grenadier'],
      [6.6, 4.4],
      [10.8, 9.4],
      [6, 11.4],
    );
}
/** Where two halls meet, as the warehouse meets the shops. */
function corner(apron: string) {
  const d = hall('depot-corner', 'Depot: corner', apron, false, true);
  opening(d, 6, LO, 3, 1);
  opening(d, HI, 6, 1, 1);
  d.cover('crate', [3, 5, 3, 0.75], [9.6, 9, 0.75, 3]);
  d.cover('halfWall', [4, 9, 2.5, 0.5]);
  return d
    .entrance([7.5, 0.5])
    .entrance([14.5, 6.5])
    .squad('corner', ['rifleman', 'smg', 'gunner'], [7.6, 7], [11.3, 4]);
}
/** Module E: the break room, where three halls meet. */
function tee(apron: string) {
  const d = hall('depot-hub', 'Depot: break room', apron, true, true);
  opening(d, 7, LO, 1, 1);
  windows(d, LO, 3, 11);
  d.cover(
    'halfWall',
    [3, 4, 1.2, 1.2],
    [6, 5.2, 1.2, 1.2],
    [10.5, 4, 1.2, 1.2],
    [4.4, 8.6, 1.2, 1.2],
    [9.2, 8.6, 1.2, 1.2],
  );
  return d
    .entrance([7.5, 0.5])
    .capture([7.6, 8.2])
    .squad('mess', ['rifleman', 'shotgun', 'rifleman'], [7.6, 7.6], [12.2, 7]);
}

const chunks = ['G', 'C'].flatMap((apron) =>
  [racks, shop, offices, end, corner, tee].map((make) => make(apron)),
);

let bad = 0;
for (const draft of [houseA, houseB, houseC, street, warehouse, ...chunks]) {
  const block = draft.done();
  const problems = validateBlock(block);
  bad += problems.length;
  for (const p of problems) console.error(block.id, p.key, p.params ?? '');
  writeFileSync(
    fileURLToPath(new URL(`../src/content/blocks/${block.id}.json`, import.meta.url)),
    blockToJson(block),
  );
  console.log(block.id, `${draft.slotsW} × ${draft.slotsH}`, `${block.items.length} items`);
}
process.exitCode = bad ? 1 : 0;
