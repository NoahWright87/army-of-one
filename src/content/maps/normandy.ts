import { defaultFacing, PROPS, type PropKey } from '../props';
import { ARRIVAL, BLOCK_TUNING } from '../tuning';
import { meters } from '../units';
import type { RoleId } from '../../contracts/mission';
import { BLOCK_VERSION, type BlockDef, type BlockItem, type CellRect } from '../../gen/block';
import { floorPlanItems, pave, type FloorPlan } from '../../gen/floorplan';
import { scenarioContent } from '../../gen/scenario';
import type {
  CoverDef,
  CoverMaterial,
  MapDef,
  MineDef,
  Rect,
  SquadDef,
  WallDef,
} from '../../sim/world/map';

/**
 * "Normandy" ([D255]): Utah Beach, 6 June 1944, from the sand to Sainte-Marie-du-Mont. Laid out
 * from the US Army's own maps, much shortened; what is real and what isn't: `docs/history/normandy.md`.
 * Up the screen is inland (west), so right is north.
 *
 *   tile   x: 0        10        20        30        40       50
 *   row  0 ┌───────────────────║────────────────────────────────┐
 *        8 │        ┌church┐   ║      . · drop zone C · .        │  parachutes, 32 m across
 *       19 │ ══════ └──────┘ [Ste-Marie] ══════   ┌ Brécourt ┐  │  the crossroads
 *       24 │ ║               ·   ║ ················ manor ······ │
 *       27 │ ║                   ║        ┌ hedges ──────── g4 ┐ │  four howitzers,
 *       38 │ ║                   ║        └─ g1 ── g2 ── g3 ───┘ │  one trench
 *       42 │ ║ Pouppeville   [Exit 2] Houdienville               │
 *       46 │~║~~~~~~~~~~~~~~~~~\\~~~~~~~~~~~~~~~~~~~~~\\~~~~~~~~│  flooded fields
 *       52 │~║~~~~~~~~~~~~~~~~~~~\\ culvert blown~~~~~~\\~~~~~~~│  two causeways, a marsh track
 *       60 │ ║                      [Belgian gates]               │
 *       61 │ ═════════════════ coast road ═══════════════════════ │
 *       64 │      (flak × 3)        ║       (WN5 command bunker)  │  trenches, mortars
 *       71 │ ▄▄▄[■]▄▄  ▄▄▄▄▄▄▄[■]▄▄   ▄▄▄▄▄  ▄▄▄[■]▄▄▄  ▄▄▄▄▄▄▄▄ │  sea wall, three bunkers
 *       76 │   x  /  x   /  x  /  x   x  /  x  /  x   /  x        │  tank traps, stakes, gates
 *       83 │ ~~~~ Uncle Red ~~~~~~~~~~~~~~~~ Tare Green ~~~~~~~~~ │  boats
 *       90 └──────────────────────────────────────────────────────┘
 */
const CS = BLOCK_TUNING.cellSize;
const COLS = 50;
const ROWS = 90;
export const NORMANDY_W = COLS * CS;
export const NORMANDY_H = ROWS * CS;

/** Layer y coordinates (world units, top = 0). */
export const NORMANDY = {
  townY: 1250,
  batteryY: 2464,
  exitY: 2690,
  floodY: [46 * CS, 60 * CS] as [number, number],
  gateY: 59 * CS + 18,
  coastRoadY: 62 * CS,
  wallY: 4584,
  shoreY: 83 * CS,
} as const;
const WALL_T = 24;
const FT = BLOCK_TUNING.floorPlan.unitsPerFoot;

// ---------- Ground ----------

/** Middle of the Exit 2 causeway (tiles) at a row: it heads inland and south, as it did. */
const causewayCol = (row: number) => 26 - ((60 - row) * 7) / 15;
/** Middle of the marsh track the last regiments waded along. */
const marshCol = (row: number) => (row < 50 ? 43 : row < 55 ? 41 : 43);

const hedges: CellRect[] = [
  // The battery's field, ringed with hedgerows, a gateway on each side.
  [29, 39, 6, 1],
  [37, 39, 10, 1],
  [46, 27, 1, 5],
  [46, 34, 1, 5],
  [29, 26, 7, 1],
  [38, 26, 9, 1],
  [28, 27, 1, 4],
  [28, 33, 1, 6],
  // Small fields under the drop zone and round the town.
  [24, 3, 9, 1],
  [36, 3, 10, 1],
  [35, 4, 1, 4],
  [35, 10, 1, 5],
  [26, 13, 7, 1],
  [40, 13, 8, 1],
  [3, 5, 1, 10],
  [6, 24, 9, 1],
  [8, 31, 7, 1],
  [8, 32, 1, 5],
  [23, 28, 1, 8],
  [12, 37, 4, 1],
];

/** The battery's L of trenches: three guns to the east (down), one round the corner. */
const trenches: CellRect[] = [
  [31, 37, 13, 1],
  [43, 29, 1, 8],
  // The strongpoint: a firing trench behind the sea wall, saps back to the guns.
  [4, 69, 20, 1],
  [28, 69, 18, 1],
  [12, 65, 1, 4],
  [16, 65, 1, 4],
  [16, 65, 7, 1],
  [22, 66, 1, 3],
  [31, 65, 1, 4],
  [40, 64, 1, 5],
];

const inside = ([x, y, w, h]: CellRect, c: number, r: number) =>
  c >= x && c < x + w && r >= y && r < y + h;

function groundAt(c: number, r: number): string {
  if (r >= 83) return 'W';
  if (r >= 72) return 'S';
  if (trenches.some((t) => inside(t, c, r))) return 'T';
  if (r >= 61) {
    if (r <= 62 || (c >= 25 && c <= 27)) return 'R';
    if (r >= 70) return 'S';
    // Dunes: hollows of bare sand in the grass.
    return Math.sin(c * 0.55 + r * 0.9) + Math.sin(c * 0.31 - r * 0.7) > 0.9 ? 'S' : 'G';
  }
  if (r === 60 && Math.abs(c - 26) <= 2) return 'R';
  if (r === 60) return c >= 4 && c <= 6 ? 'D' : 'G';
  if (r >= 46 && r <= 59) {
    if (Math.abs(c - causewayCol(r)) <= 2) return r === 52 || r === 53 ? 'M' : 'R'; // the blown culvert: a muddy ford
    if (c >= 4 && c <= 6) return 'D'; // Exit 1
    const m = c - marshCol(r);
    if (Math.abs(m) <= 1) return 'M';
    if (Math.abs(m) <= 2) return 'U'; // reeds
    return 'W';
  }
  if (hedges.some((h) => inside(h, c, r))) return 'U';
  if (c >= 18 && c <= 20) return 'R'; // from Exit 2 through town and off the map
  if (r === 19 || r === 20) return c <= 31 ? 'R' : 'G'; // town's cross street
  if ((c === 5 || c === 4) && r > 20) return 'D'; // up from Exit 1
  if (r === 24 && c > 20) return 'D'; // the lane between battery and manor
  if (c >= 14 && c <= 25 && r >= 16 && r <= 23) return 'C'; // the square
  return 'G';
}

// ---------- Buildings (feet) ----------

const cottage: FloorPlan = {
  id: 'cottage',
  name: 'Norman cottage',
  source: 'Drawn for this map after the usual one-storey Norman longhouse; not a real building.',
  walls: [
    {
      from: [0, 0],
      to: [24, 0],
      openings: [
        ['window', 4, 4],
        ['door', 13, 4],
      ],
    },
    {
      from: [0, 18],
      to: [24, 18],
      openings: [
        ['door', 6, 4],
        ['window', 15, 4],
      ],
    },
    { from: [0, 0], to: [0, 18], openings: [['window', 7, 4]] },
    { from: [24, 0], to: [24, 18], openings: [['window', 7, 4]] },
  ],
  fixtures: [{ name: 'breakfast table', rect: [17, 9, 4, 4] }],
  roofs: [[0, 0, 24, 18]],
};

const manor: FloorPlan = {
  id: 'manor',
  name: 'Manor house',
  source: 'Drawn for this map; Brécourt Manor stands here, but this is not its real plan.',
  walls: [
    {
      from: [0, 0],
      to: [40, 0],
      openings: [
        ['window', 4, 4],
        ['door', 17, 5],
        ['window', 31, 4],
      ],
    },
    {
      from: [0, 20],
      to: [40, 20],
      openings: [
        ['window', 4, 4],
        ['window', 11, 4],
        ['door', 18, 5],
        ['window', 31, 4],
      ],
    },
    { from: [0, 0], to: [0, 20], openings: [['window', 8, 4]] },
    { from: [40, 0], to: [40, 20], openings: [['window', 8, 4]] },
    { from: [26, 0], to: [26, 20], openings: [['door', 8, 5]] },
  ],
  fixtures: [
    { name: 'dining table', rect: [6, 8, 7, 4] },
    { name: 'bed', rect: [33, 2, 5.25, 6] },
  ],
  roofs: [[0, 0, 40, 20]],
};

const church: FloorPlan = {
  id: 'church',
  name: 'Church of Sainte-Marie-du-Mont',
  source: 'Drawn for this map: nave, tower to the west. Not the real plan.',
  walls: [
    { from: [0, 10], to: [26, 10], openings: [['door', 10.5, 5]] },
    { from: [0, 46], to: [26, 46], openings: [['window', 11, 4]] },
    {
      from: [0, 10],
      to: [0, 46],
      openings: [
        ['window', 5, 4],
        ['window', 25, 4],
      ],
    },
    {
      from: [26, 10],
      to: [26, 46],
      openings: [
        ['window', 5, 4],
        ['door', 15, 5],
        ['window', 27, 4],
      ],
    },
    // The tower, open to the nave.
    { from: [7, 0], to: [19, 0] },
    { from: [7, 0], to: [7, 10], openings: [['window', 3, 4]] },
    { from: [19, 0], to: [19, 10], openings: [['window', 3, 4]] },
  ],
  fixtures: [16, 21, 31, 36].flatMap((y) => [
    { name: 'church pew', rect: [3, y, 7, 2] as [number, number, number, number] },
    { name: 'church pew', rect: [15.5, y, 7, 2] as [number, number, number, number] },
  ]),
  roofs: [
    [0, 10, 26, 36],
    [7, 0, 12, 10],
  ],
};

const house = (plan: FloorPlan, id: string, x: number, y: number) =>
  floorPlanItems({ ...plan, id }, [x, y]);

const buildings: BlockItem[] = [
  ...house(church, 'church', 8, 6.5),
  ...house(cottage, 'town-1', 23.5, 11),
  ...house(cottage, 'town-2', 23.5, 21.5),
  ...house(cottage, 'town-3', 9, 21.5),
  ...house(manor, 'manor', 35, 17.5),
  ...house(cottage, 'houdienville', 23, 39.5),
  ...house(cottage, 'pouppeville', 8, 39.5),
  ...house(cottage, 'red-house', 43, 64),
];

const ground = Array.from({ length: ROWS }, (_, r) =>
  Array.from({ length: COLS }, (_, c) => groundAt(c, r)).join(''),
);

/** Ground and buildings, as the map editor would write them. */
export const NORMANDY_DOC: BlockDef = {
  v: BLOCK_VERSION,
  id: 'normandy',
  name: 'Normandy',
  kind: 'scenario',
  ground: pave(ground, buildings),
  items: [
    ...buildings,
    { id: 'red', kind: 'spawn', at: [13.3, 80], priority: 0 },
    { id: 'green', kind: 'spawn', at: [36.7, 80], priority: 0 },
    { id: 'drop', kind: 'spawn', at: [29, 12.5], priority: 0 },
  ],
  groups: [],
};

// ---------- The beach and the strongpoint (world units) ----------

const cover = (id: string, material: CoverMaterial, x: number, y: number, w: number, h: number) =>
  ({ id: `nor-${id}`, material, rect: { x, y, w, h } }) satisfies CoverDef;

/** A prop as cover, centred on (x, y), its front toward `facing` (degrees; 90 = the sea). */
function thing(id: string, prop: PropKey, x: number, y: number, facing?: number): CoverDef {
  const plays = PROPS[prop].plays;
  if (plays === 'none' || plays === 'solid' || plays === 'hedge')
    throw new Error(`${prop} is not cover`);
  const f = facing ?? defaultFacing(prop, PROPS[prop].size[0], PROPS[prop].size[1]);
  const sideways = f % 180 === 0;
  const [pw, ph] = PROPS[prop].size;
  const w = (sideways ? ph : pw) * FT;
  const h = (sideways ? pw : ph) * FT;
  return { ...cover(id, plays, x - w / 2, y - h / 2, w, h), prop, facing: f };
}

/** Three concrete bunkers in the line of the sea wall, a slit to the sea and a door behind. */
const BUNKERS = [560, 1360, 2560] as const;
const BUNKER = { w: 240, h: 170, t: 28, slit: 130, door: 76 };
const bunkerY = NORMANDY.wallY + WALL_T - BUNKER.h;

const bunkerWalls = (cx: number): WallDef[] => {
  const { w, h, t, slit, door } = BUNKER;
  const x = cx - w / 2;
  const side = (w - slit) / 2;
  const back = (w - door) / 2;
  return [
    { x, y: bunkerY, w: back, h: t },
    { x: x + back + door, y: bunkerY, w: back, h: t },
    { x, y: bunkerY, w: t, h },
    { x: x + w - t, y: bunkerY, w: t, h },
    { x, y: bunkerY + h - t, w: side, h: t },
    { x: x + w - side, y: bunkerY + h - t, w: side, h: t },
  ];
};

/** Ways through the sea wall: the road, and the gaps the engineers blew. */
const WALL_GAPS: [number, number][] = [
  [860, 990],
  [25 * CS, 28 * CS],
  [2130, 2260],
  [2900, 3010],
];

/** The sea wall, in lengths short enough that blowing one up opens a gap of your own. */
function seaWall(): CoverDef[] {
  const holes = [
    ...WALL_GAPS,
    ...BUNKERS.map((x): [number, number] => [x - BUNKER.w / 2, x + BUNKER.w / 2]),
  ].sort((a, b) => a[0] - b[0]);
  const out: CoverDef[] = [];
  let x = 20;
  for (const [a, b] of [...holes, [NORMANDY_W - 20, NORMANDY_W] as [number, number]]) {
    const n = Math.max(1, Math.round((a - x) / 170));
    for (let i = 0; i < n; i++) {
      const w = (a - x) / n;
      out.push(
        cover(`seawall-${out.length + 1}`, 'halfWall', x + i * w, NORMANDY.wallY, w, WALL_T),
      );
    }
    x = b;
  }
  return out;
}

/** The two landing beaches of the day, south and north of the Exit 2 road. */
const BEACHES = [
  { id: 'red', x: 850 },
  { id: 'green', x: 2350 },
] as const;
const BEACH_WIDTH = meters(26); // TUNE: eight boats abreast on each beach
const BOAT = meters(ARRIVAL.boatSpacingM);
/** Halfway between one boat and the next, across a beach. */
const BOAT_GAPS = [-3, -2, -1, 0, 1, 2, 3].map((k) => k * BOAT);

/** Rows of obstacles between the water and the wall, the traps first: somewhere to dive for
 * a second after the ramp drops. TUNE: spacing. */
const obstacles: CoverDef[] = [
  // Between the boats' lanes, so straight ahead off the ramp is open sand.
  ...BEACHES.flatMap(({ id, x }) =>
    BOAT_GAPS.map((dx, i) =>
      thing(`trap-${id}-${i + 1}`, 'tank_trap', x + dx, 5050 - (i % 2) * 24),
    ),
  ),
  ...[180, 480, 780, 1080, 1360, 1600, 1980, 2280, 2580, 2860, 3040].map((x, i) =>
    thing(`stake-${i + 1}`, 'beach_stake', x, 4940 + (i % 3) * 14),
  ),
  ...[240, 1000, 1500, 2060, 2660].map((x, i) =>
    thing(`belgian-${i + 1}`, 'belgian_gate', x, 4850 + (i % 2) * 20, 90),
  ),
  ...[440, 720, 1220, 1840, 2380, 2900].map((x, i) =>
    thing(`trap-top-${i + 1}`, 'tank_trap', x, 4760 + (i % 2) * 24),
  ),
];

const wire: CoverDef[] = [
  [150, 128 * 2],
  [1060, 128],
  [1960, 128],
  [2320, 100],
  [2720, 128],
].map(([x, w], i) => ({
  ...cover(`wire-${i + 1}`, 'fence', x!, 4660, w!, 32),
  prop: 'barbed_wire' as const,
  facing: 90,
}));

/** A round of sandbags, open to the back, for whoever is dug in at (x, y). */
const nest = (id: string, x: number, y: number, w = 120): CoverDef[] => [
  cover(`${id}-front`, 'sandbags', x - w / 2, y + 28, w, 24),
  cover(`${id}-left`, 'sandbags', x - w / 2 - 22, y - 26, 22, 78),
  cover(`${id}-right`, 'sandbags', x + w / 2, y - 26, 22, 78),
];

const FLAK = [
  { x: 800, y: 4290 },
  { x: 1230, y: 4110 },
  { x: 1480, y: 4250 },
] as const;
const MORTARS = [
  { x: 480, y: 4200 },
  { x: 2668, y: 4210 },
] as const;
/** In the trench: three face the beach, the fourth guards the north flank, as they stood. */
const HOWITZERS = [
  { x: 32.5 * CS, y: 37.5 * CS, facing: Math.PI / 2 },
  { x: 36.5 * CS, y: 37.5 * CS, facing: Math.PI / 2 },
  { x: 40.5 * CS, y: 37.5 * CS, facing: Math.PI / 2 },
  { x: 43.5 * CS, y: 31 * CS, facing: 0 },
] as const;

const down = Math.PI / 2;
const up = -Math.PI / 2;

const squad = (
  id: string,
  members: [RoleId, number, number, number?][],
  extra: Partial<SquadDef> = {},
): SquadDef => ({
  id: `nor-sq-${id}`,
  members: members.map(([role, x, y, facing]) => ({
    role,
    position: { x, y },
    facing: facing ?? down,
  })),
  order: { kind: 'guard' },
  ...extra,
});

const minefield = (id: string, x: number, y: number, cols: number): MineDef[] =>
  Array.from({ length: cols * 2 }, (_, i) => ({
    id: `nor-mine-${id}-${i + 1}`,
    position: { x: x + (i % cols) * 120 + (i >= cols ? 60 : 0), y: y + (i >= cols ? 80 : 0) },
  }));

/** One tile's centre, in world units. */
const at = (col: number, row: number) => ({ x: (col + 0.5) * CS, y: (row + 0.5) * CS });

const base = scenarioContent(NORMANDY_DOC, 'normandy', 'map.normandy.name');

const GATE: Rect = {
  x: Math.floor(causewayCol(59) - 2) * CS,
  y: NORMANDY.gateY,
  w: 6 * CS,
  h: 28,
};

const beach = (id: string, x: number) => ({
  id,
  nameKey: `spawn.normandy.${id}`,
  position: { x, y: NORMANDY.shoreY - meters(3.5) },
  facing: up,
  kind: 'initial' as const,
  arrival: {
    kind: 'beach' as const,
    path: [
      { x, y: NORMANDY_H + meters(8) },
      { x, y: NORMANDY.shoreY + 20 },
    ],
    width: BEACH_WIDTH,
    vehicleGapSeconds: 1, // TUNE: wave after wave
    disembarkSeconds: 0.3, // TUNE
  },
});

export const MISSION_NORMANDY: MapDef = {
  ...base,
  rev: 1,
  economy: { startMoney: 150 }, // TUNE
  walls: [...base.walls, ...BUNKERS.flatMap(bunkerWalls)],
  roofs: [
    ...(base.roofs ?? []),
    ...BUNKERS.map((cx) => ({
      x: cx - BUNKER.w / 2 + BUNKER.t,
      y: bunkerY + BUNKER.t,
      w: BUNKER.w - 2 * BUNKER.t,
      h: BUNKER.h - 2 * BUNKER.t,
    })),
  ],
  cover: [
    ...(base.cover ?? []),
    ...BUNKERS.map((cx, i) =>
      cover(
        `slit-${i + 1}`,
        'bunkerWindow',
        cx - BUNKER.slit / 2,
        bunkerY + BUNKER.h - BUNKER.t,
        BUNKER.slit,
        BUNKER.t,
      ),
    ),
    ...seaWall(),
    ...obstacles,
    ...wire,
    ...MORTARS.flatMap((m, i) => nest(`mortar-${i + 1}`, m.x, m.y)),
    ...FLAK.flatMap((m, i) => nest(`flak-${i + 1}`, m.x, m.y, 130)),
    // The strongpoint's yard.
    cover('yard-1', 'sandbags', 1960, 4180, 150, 24),
    cover('yard-2', 'sandbags', 2330, 4200, 150, 24),
    cover('yard-3', 'crate', 2060, 4040, 60, 60),
    cover('yard-4', 'crate', 1880, 4330, 60, 60),
    cover('yard-5', 'drum', 1130, 4330, 30, 30),
    // Along the causeway: things to hide behind, or it's a shooting gallery. The tank was knocked
    // out here and pushed off the road.
    thing('dd-tank', 'wrecked_tank', causewayCol(55) * CS - 130, 55 * CS, 270),
    cover('cause-1', 'crate', causewayCol(57) * CS + 90, 57 * CS, 56, 56),
    cover('cause-2', 'sandbags', causewayCol(50) * CS + 30, 50 * CS + 20, 110, 24),
    thing('cause-3', 'tank_trap', causewayCol(48) * CS - 70, 48 * CS + 20),
    // The far bank.
    cover('bank-1', 'sandbags', 1050, 45.6 * CS, 150, 24),
    cover('bank-2', 'sandbags', 1500, 45.6 * CS, 150, 24),
    cover('bank-3', 'sandbags', 2560, 45.6 * CS, 130, 24),
    cover('exit1-1', 'crate', 270, 53 * CS, 56, 56),
    cover('exit1-2', 'sandbags', 330, 47 * CS, 110, 24),
    // Machine guns behind the battery, along the lane.
    ...nest('mg-lane-1', 30.5 * CS, 28 * CS),
    ...nest('mg-lane-2', 38.5 * CS, 28.5 * CS),
    // The square and the churchyard.
    cover('square-1', 'sandbags', 1010, 1500, 130, 24),
    cover('square-2', 'sandbags', 1420, 1130, 24, 130),
    cover('square-3', 'crate', 1000, 1100, 56, 56),
    cover('square-4', 'sandbags', 1150, 960, 130, 24),
    ...[0, 1, 2, 3, 4, 5].map((i) =>
      thing(`grave-${i + 1}`, 'gravestone', 330 + (i % 3) * 64, 640 + Math.floor(i / 3) * 90),
    ),
  ],
  gates: [{ id: 'nor-gate-exit2', rect: GATE, initiallyOpen: false }],
  // Take the strongpoint and the engineers blow the steel gates across the causeway.
  triggers: [{ id: 'nor-open-exit2', when: { captured: 'cp-wn5' }, openGate: 'nor-gate-exit2' }],
  turrets: [
    { id: 'nor-gun-r667', position: { x: 530, y: 4552 }, facing: down },
    { id: 'nor-gun-north', position: { x: 2590, y: 4552 }, facing: down },
    { id: 'nor-gun-pak', position: { x: 1290, y: 45 * CS }, facing: down }, // held the causeway
    ...FLAK.map((p, i) => ({
      id: `nor-flak-${i + 1}`,
      position: { ...p },
      facing: down,
      prop: 'flak_gun' as const,
    })),
    ...HOWITZERS.map(({ facing, ...p }, i) => ({
      id: `nor-howitzer-${i + 1}`,
      position: p,
      facing,
      prop: 'howitzer' as const,
    })),
  ],
  mines: [
    ...minefield('south', 180, 63.6 * CS, 2),
    ...minefield('north', 2480, 3990, 2),
    ...minefield('exit1', 330, 50 * CS, 1),
  ],
  spawnPoints: [
    ...BEACHES.map(({ id, x }) => beach(id, x)),
    {
      id: 'drop',
      nameKey: 'spawn.normandy.drop',
      position: { x: 1860, y: 800 },
      facing: down,
      kind: 'initial',
      // TUNE: 10 of the 81 planes found this zone; the rest came down all over.
      arrival: { kind: 'parachute', width: meters(16) },
    },
    {
      id: 'beachhead',
      nameKey: 'spawn.normandy.beachhead',
      position: { x: 26.5 * CS, y: 4120 },
      facing: up,
      kind: 'capture',
      capturePointId: 'cp-wn5',
      // Off a landing craft and up the road: the first place armour can come ashore.
      arrival: {
        kind: 'road',
        path: [
          { x: 26.5 * CS, y: NORMANDY.shoreY },
          { x: 26.5 * CS, y: 4300 },
        ],
      },
    },
    {
      id: 'exit2',
      nameKey: 'spawn.normandy.exit2',
      position: { x: 19.5 * CS, y: 43.5 * CS },
      facing: up,
      kind: 'capture',
      capturePointId: 'cp-exit2',
      arrival: {
        kind: 'road',
        path: [at(causewayCol(58), 58), at(causewayCol(52), 52), at(19, 45)],
      },
    },
  ],
  capturePoints: [
    { id: 'cp-wn5', nameKey: 'capture.normandy.wn5', position: { x: 2150, y: 4110 } },
    {
      id: 'cp-flak',
      nameKey: 'capture.normandy.flak',
      position: { x: 1040, y: 4200 },
      antiAirTurrets: FLAK.map((_, i) => `nor-flak-${i + 1}`),
      objective: true,
    },
    {
      id: 'cp-exit2',
      nameKey: 'capture.normandy.exit2',
      position: { x: 19.5 * CS, y: NORMANDY.exitY },
      objective: true,
    },
    {
      id: 'cp-battery',
      nameKey: 'capture.normandy.battery',
      taskKey: 'capture.destroyHowitzers',
      position: { x: 38 * CS, y: 33.5 * CS },
      antiAirTurrets: HOWITZERS.map((_, i) => `nor-howitzer-${i + 1}`),
      objective: true,
    },
    {
      id: 'cp-town',
      nameKey: 'capture.normandy.town',
      position: { x: 19.5 * CS, y: NORMANDY.townY },
      objective: true,
    },
  ],
  squads: [
    // A machine gun in each bunker, mortars behind: they share what they see.
    squad(
      'guns',
      [
        ['gunner', 600, 4552],
        ['gunner', 1360, 4552],
        ['gunner', 2525, 4552],
        ['mortar', MORTARS[0].x, MORTARS[0].y],
        ['mortar', MORTARS[1].x, MORTARS[1].y],
      ],
      { hold: true },
    ),
    squad('trench-south', [
      ['rifleman', 340, 4450],
      ['rifleman', 1130, 4450],
      ['rifleman', 1520, 4450],
    ]),
    squad('trench-north', [
      ['rifleman', 1880, 4450],
      ['grenadier', 2420, 4450],
      ['rifleman', 2840, 4450],
    ]),
    squad(
      'command',
      [
        ['smg', 2080, 4150],
        ['rifleman', 2230, 4070],
        ['shotgun', 2160, 4020],
        ['rifleman', 2380, 4150],
      ],
      { capturePointId: 'cp-wn5' },
    ),
    squad('flak', [
      ['rifleman', 900, 4180],
      ['rifleman', 1110, 4180],
      ['smg', 1340, 4180],
    ]),
    squad(
      'causeway',
      [
        ['gunner', 1575, 2890],
        ['rifleman', 1110, 2890],
      ],
      { hold: true },
    ),
    squad(
      'exit2',
      [
        ['rifleman', 1150, 2660],
        ['smg', 1340, 2640],
        ['grenadier', 1240, 2560],
        ['rifleman', 1390, 2760],
      ],
      { capturePointId: 'cp-exit2' },
    ),
    squad(
      'pouppeville',
      [
        ['rifleman', 340, 2900],
        ['gunner', 400, 2960],
        ['rifleman', 450, 2620],
        ['smg', 300, 2560],
      ],
      {
        rally: [
          { x: 340, y: 2900 },
          { x: 440, y: 2560 },
          { x: 330, y: 2350 },
        ],
      },
    ),
    squad('marsh', [
      ['rifleman', 2640, 2840],
      ['sniper', 2500, 2820],
    ]),
    // Brécourt: the crews in their trench, two machine guns at their backs, more in the manor.
    squad('battery', [
      ['rifleman', 34.5 * CS, 37.5 * CS],
      ['rifleman', 38.5 * CS, 37.5 * CS],
      ['grenadier', 42.3 * CS, 37.5 * CS],
      ['rifleman', 43.5 * CS, 34 * CS, 0],
      ['rifleman', 43.5 * CS, 29.6 * CS, 0],
    ]),
    squad(
      'battery-mg',
      [
        ['gunner', 30.5 * CS, 28 * CS],
        ['gunner', 38.5 * CS, 28.5 * CS],
      ],
      { hold: true },
    ),
    squad('manor', [
      ['rifleman', 36 * CS, 22 * CS],
      ['gunner', 38.2 * CS, 21.6 * CS],
      ['smg', 43 * CS, 20 * CS],
    ]),
    squad(
      'town',
      [
        ['rifleman', 1080, 1420],
        ['rifleman', 1390, 1190, 0],
        ['smg', 1180, 1330],
        ['rifleman', 1210, 910, up],
        ['gunner', 1330, 1420],
        ['shotgun', 1050, 1200],
        ['sniper', 720, 520, up],
      ],
      { capturePointId: 'cp-town' },
    ),
    // Two patrols blundering about among the parachutes.
    squad(
      'patrol-west',
      [
        ['rifleman', 1500, 500],
        ['rifleman', 1540, 460],
      ],
      {
        order: {
          kind: 'patrol',
          route: [
            { x: 1500, y: 500 },
            { x: 2160, y: 420 },
            { x: 2160, y: 1000 },
            { x: 1500, y: 720 },
          ],
        },
      },
    ),
    squad(
      'patrol-north',
      [
        ['rifleman', 2700, 1000],
        ['smg', 2740, 960],
      ],
      {
        order: {
          kind: 'patrol',
          route: [
            { x: 2700, y: 1000 },
            { x: 2050, y: 1480 },
            { x: 2900, y: 1560 },
          ],
        },
      },
    ),
  ],
};
