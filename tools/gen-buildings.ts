/**
 * `npm run gen:buildings`: writes the campaign's building blocks into `src/content/blocks/`
 * ([D242], [D243]):
 *
 * - **Lots** (`house-*`, `street-*`, [D244]): half a road along the block's bottom edge, so a lot
 *   only fits beside another lot and across the road from another one: they string into
 *   neighborhoods by themselves. Some have a hedge up the side, which only matches another hedged
 *   lot. `street-turn/tee/side/end` lead back to the ordinary road in the middle of an edge.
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
import { CELLS_PER_FOOT, floorPlanItems, pave } from '../src/gen/floorplan';
import { orientFacing, orientRect, type Orientation } from '../src/gen/transform';
import { PROPS, type PropKey } from '../src/content/props';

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
  /**
   * ([D245]) A named thing with its middle at `x`, `y`, front toward `facing` (degrees; 90 =
   * south). `long`: its length in tiles, for things that repeat.
   */
  prop(prop: PropKey, x: number, y: number, facing = 90, long?: number) {
    const { size, plays } = PROPS[prop];
    const w = long ?? size[0] * CELLS_PER_FOOT;
    const h = size[1] * CELLS_PER_FOOT;
    const rect: CellRect =
      facing % 180 === 90 ? [x - w / 2, y - h / 2, w, h] : [x - h / 2, y - w / 2, h, w];
    const base = { id: `${prop}-${++this.n}`, rect, priority: 0 as const, prop, facing };
    if (plays === 'solid') this.items.push({ ...base, kind: 'wall' });
    else if (plays === 'hedge') this.items.push({ ...base, kind: 'bush' });
    else if (plays !== 'none') this.items.push({ ...base, kind: 'cover', material: plays });
    return this;
  }
  /** Half a road along the bottom edge, from column `x` for `w` columns; the lot opposite has the rest. */
  curb(x = 0, w = this.slotsW * N) {
    const y = this.slotsH * N - 2;
    this.paint('R', x, y, w, 2);
    if (x === 0) this.entrance([0.5, y + 1], true);
    if (x + w === this.slotsW * N) this.entrance([x + w - 0.5, y + 1], true);
    return this;
  }
  /** The ordinary road in the middle of an edge, down (or in) to the street. */
  roadNorth() {
    return this.paint('R', 6, 0, 3, this.slotsH * N - 2).entrance([7.5, 0.5], true);
  }
  /** A hedge up the side of the last slot's yard: that edge only matches another one. */
  hedged(...sides: ('w' | 'e')[]) {
    const top = (this.slotsH - 1) * N + 1;
    for (const side of sides) this.paint('U', side === 'w' ? 0 : this.slotsW * N - 1, top, 1, 9);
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

/** Pieces turned by `o` inside a `w` × `h` tile box, their north-west corner then put at `at`. */
function turned(
  items: readonly BlockItem[],
  o: Orientation,
  [w, h]: readonly [number, number],
  at: CellPoint,
): BlockItem[] {
  return items.map((it) => {
    if (!('rect' in it)) return it;
    const [x, y, rw, rh] = orientRect(it.rect, o, w, h);
    const rect: CellRect = [x + at[0], y + at[1], rw, rh];
    return 'facing' in it && it.facing !== undefined
      ? { ...it, rect, facing: orientFacing(it.facing, o) }
      : { ...it, rect };
  });
}

// ---------------------------------------------------------------------------------------------
// Lots: the street runs along the bottom edge, half of it here and half on the lot opposite.

const houseA = new Draft('house-a', 'House A on a street', 1, 2, 4)
  .add(floorPlanItems(HOUSE_A, [3.5, 13]))
  .curb()
  .hedged('w', 'e')
  .paint('C', 7, 25, 1, 3)
  .prop('garden_shed', 3, 3.5)
  .prop('tree_trunk', 10.5, 5)
  .prop('tree_trunk', 2, 26.6)
  .prop('picnic_table', 6.5, 8)
  .prop('picket_fence', 4, 11.4, 90, 6)
  .prop('picket_fence', 11.5, 11.4, 90, 5)
  .prop('hedge', 11.8, 27, 90, 3)
  .entrance([7.5, 0.5])
  .capture([7, 19.6])
  .squad('house', ['rifleman', 'smg', 'shotgun', 'rifleman'], [7, 18.1], [6.6, 21.5], [9.3, 22.9]);

const houseB = new Draft('house-b', 'House B on a street', 1, 2, 4)
  .add(floorPlanItems(HOUSE_B, [2.5, 7.25]))
  .curb()
  .paint('C', 1, 17, 2, 11)
  .prop('playset', 4, 3.6)
  .prop('tree_trunk', 9.5, 2.8)
  .prop('tree_trunk', 12.6, 26.6)
  .prop('hedge', 13.4, 13, 0, 5)
  .prop('trash_bins', 1.6, 15.6)
  .prop('picket_fence', 8, 26.8, 90, 7)
  .entrance([12.5, 0.5])
  .capture([8.3, 13.5])
  .squad(
    'house',
    ['rifleman', 'smg', 'gunner', 'rifleman'],
    [8.3, 11.75],
    [8.5, 17.3],
    [4.6, 20.4],
  );

const houseC = new Draft('house-c', 'Big house C on a street', 2, 2, 3)
  .add(turned(floorPlanItems(HOUSE_C, [0, 0]), 6, [30, 14], [2.5, 9.5]))
  .curb()
  .hedged('w')
  .paint('C', 19, 16, 6, 12)
  .prop('garden_shed', 25.5, 4)
  .prop('tree_trunk', 5, 4)
  .prop('tree_trunk', 16, 5)
  .prop('tree_trunk', 27.5, 25)
  .prop('picnic_table', 11, 6)
  .prop('picket_fence', 5, 26, 90, 8)
  .prop('picket_fence', 14.5, 26, 90, 7)
  .prop('hedge', 7, 24.4, 90, 6)
  .prop('trash_bins', 26.2, 22)
  .entrance([14, 0.5])
  .capture([7, 17.4])
  .squad(
    'house',
    ['rifleman', 'smg', 'shotgun', 'gunner', 'rifleman'],
    [7.2, 17.6],
    [14.6, 16.6],
    [17.4, 14.2],
  )
  .squad('yard', ['rifleman', 'grenadier'], [12, 25], [17.6, 24.5]);

/** House A sideways: its long side to the street, the back yard as deep as one slot allows. */
function cottage(id: string, name: string, hedged: boolean) {
  const o: Orientation = hedged ? 1 : 3;
  const d = new Draft(id, name, 1, 1, 6)
    .add(turned(floorPlanItems(HOUSE_A, [0, 0]), o, [8.4, 12.6], hedged ? [1.2, 1.6] : [1.2, 1.1]))
    .curb();
  if (hedged) d.hedged('w', 'e').prop('hedge', 4.4, 12, 90, 5).prop('tree_trunk', 11.6, 12);
  else
    d.prop('picket_fence', 4.2, 12.2, 90, 6)
      .prop('picket_fence', 11.2, 12.2, 90, 5)
      .prop('trash_bins', 13, 11.2);
  return d.squad('house', ['rifleman', 'smg', 'shotgun'], hedged ? [7.6, 6.9] : [7.4, 4.2]);
}

/** A hedge on one side only: where a row of hedged gardens starts. */
const yard = new Draft('street-yard', 'Garden with a shed', 1, 1, 6)
  .curb()
  .hedged('w')
  .entrance([7.5, 0.5])
  .prop('garden_shed', 11.5, 3)
  .prop('tree_trunk', 4, 4)
  .prop('tree_trunk', 9, 8)
  .prop('hedge', 5, 6.6, 90, 4.5)
  .prop('picnic_table', 6, 9.4)
  .prop('picket_fence', 3.8, 12, 90, 5)
  .prop('picket_fence', 11, 12, 90, 5)
  .prop('trash_bins', 12.8, 6)
  .capture([7.5, 5])
  .squad('garden', ['rifleman', 'smg'], [11.4, 8.8]);

const park = new Draft('street-park', 'Playground', 1, 1, 3)
  .curb()
  .entrance([7.5, 0.5])
  .prop('playset', 4.4, 4.5)
  .prop('tree_trunk', 10.5, 3)
  .prop('tree_trunk', 12.6, 7)
  .prop('tree_trunk', 2.4, 9.6)
  .prop('tree_trunk', 8.6, 10)
  .prop('park_bench', 4, 7.4, 270)
  .prop('park_bench', 12.8, 4, 180)
  .prop('picnic_table', 11.6, 10.4)
  .prop('hedge', 4, 11.8, 90, 4.5)
  .capture([7.4, 7])
  .squad('park', ['rifleman', 'grenadier', 'rifleman'], [6.8, 3], [10.4, 8.4]);

// Copies: lots few enough that a campaign isn't all suburb; enough ends that streets seldom stop dead.
// From the street back to the ordinary road. Where a street stops, its half road stops 6 tiles
// short of the corner, so only another stopping piece fits opposite.
const STOP = 9;
const turn = new Draft('street-turn', 'Street meets a road', 1, 1, 12)
  .curb(0, STOP)
  .roadNorth()
  .prop('tree_trunk', 3, 4)
  .prop('tree_trunk', 12, 9)
  .prop('hedge', 3.4, 9.6, 90, 4.5)
  .prop('hedge', 10.6, 5, 0, 4.5)
  .prop('park_bench', 3.4, 11.8);
const junction = new Draft('street-tee', 'A road joins a street', 1, 1, 3)
  .curb()
  .roadNorth()
  .prop('tree_trunk', 3, 4)
  .prop('tree_trunk', 12, 5)
  .prop('picket_fence', 3, 11.6, 90, 4)
  .prop('picket_fence', 12, 11.6, 90, 4)
  .prop('hedge', 11.6, 8.6, 90, 4.5);
const side = new Draft('street-side', 'A street straightens into a road', 1, 1, 12)
  .curb(0, STOP)
  .paint('R', 6, 6, 9, 3)
  .paint('R', 6, 6, 3, 8)
  .entrance([14.5, 7.5], true)
  .prop('tree_trunk', 3, 8)
  .prop('tree_trunk', 12, 11.4)
  .prop('hedge', 3.4, 3.4, 90, 4.5)
  .prop('hedge', 11, 3.6, 90, 4.5);
function stop(id: string, name: string, hedged: boolean) {
  const d = new Draft(id, name, 1, 1, hedged ? 14 : 20)
    .curb(0, STOP)
    .entrance([7.5, 0.5])
    .prop('tree_trunk', 4, 4)
    .prop('tree_trunk', 11.4, 6)
    .prop('hedge', 11, 11.6, 0, 3)
    .prop('trash_bins', 3, 11.6)
    .prop('park_bench', 7.4, 11.4);
  return hedged ? d.hedged('w') : d.prop('hedge', 5, 8, 90, 4.5);
}

const lots = [
  houseA,
  houseB,
  houseC,
  cottage('house-cottage', 'Small house on a street', false),
  cottage('house-cottage-hedged', 'Small house between hedges', true),
  yard,
  park,
  turn,
  junction,
  side,
  stop('street-end', 'End of a street', false),
  stop('street-end-hedged', 'End of a street, past a hedge', true),
];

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
  for (const y of [4.4, 7.5, 10.6])
    d.prop('storage_rack', 4.25, y, 90, 4.5).prop('storage_rack', 10.75, y, 90, 4.5);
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
  d.prop('desk', 2.75, 11.6, 270)
    .prop('desk', 7.1, 11.6, 270)
    .prop('storage_rack', 12.4, 12, 270)
    .prop('pallet_stack', 10.5, 3.4, 90, 3)
    .prop('truck_on_lift', 8.4, 6.3, 0)
    .prop('workbench', 1.8, 7, 0);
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
  d.prop('desk', 2.8, 7.5)
    .prop('desk', 2.8, 10.5)
    .prop('meeting_table', 7.4, 9.6, 0)
    .prop('filing_cabinets', 9.9, 7.6, 180)
    .prop('front_desk', 12.3, 9);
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
  d.prop('storage_rack', 4.1, 4.4)
    .prop('pallet_stack', 4.1, 10.2, 90, 3)
    .prop('pallet_stack', 8.75, 7.3);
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
  d.prop('storage_rack', 4.5, 5.4).prop('storage_rack', 10, 10.5, 180).prop('workbench', 5.2, 9.2);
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
  for (const [x, y] of [
    [3.6, 4.6],
    [6.6, 5.8],
    [11.1, 4.6],
    [5, 9.2],
    [9.8, 9.2],
  ] as const)
    d.prop('mess_table', x, y);
  return d
    .entrance([7.5, 0.5])
    .capture([7.6, 8.2])
    .squad('mess', ['rifleman', 'shotgun', 'rifleman'], [7.6, 7.6], [12.2, 7]);
}

const chunks = ['G', 'C'].flatMap((apron) =>
  [racks, shop, offices, end, corner, tee].map((make) => make(apron)),
);

let bad = 0;
for (const draft of [...lots, warehouse, ...chunks]) {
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
