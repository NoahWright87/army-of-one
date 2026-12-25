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
 * from the US Army's own maps, about a twentieth of the real distances; what is real and what
 * isn't: `docs/history/normandy.md`. Up the screen is inland (west), so right is north.
 *
 * Each fight has room round it: about 40 m or more of fields, floods or sand to the next.
 *
 *   tile   x: 0         20         40         60         80       100
 *   row  3 ┌─────────────────────────────────────────────────────────┐
 *       24 │                  ·  ·  drop zone C  ·  ·                 │  open fields, 60 m across
 *       45 │                                                          │
 *       58 │             (patrol)                        farm         │
 *       75 │     ┌church┐  ║                          manor           │
 *       90 │ ════╧══[Ste-Marie]════     ──────── lane ──────────────  │
 *      100 │  ║            ║                    └─ g1 ─ g2 ─ g3 ┘ g4   │  Brécourt's howitzers
 *      118 │  ║             ║       fields (patrol)                    │
 *      138 │  ║ Pouppeville  [Exit 2]                                 │
 *      150 │~~║~~~~~~~~~~~~~~~~~\\~~~~~~~~~~~~~~~~~~~~~~~~\\~~~~~~~~~│  flooded fields:
 *      169 │~~║~~~~~~~~~~~~~~~~~~~~\\ culvert blown~~~~~~~\\~~~~~~~~~│  two causeways, a marsh track
 *      189 │  ║                      [Belgian gates]                  │
 *      196 │ ══════════════════ coast road ═════════════════════════  │
 *      204 │        flak × 3            ║     (WN5)       Red House    │  trenches, mortars
 *      215 │ ▄▄▄▄▄[■]▄▄o▄▄▄▄▄▄▄▄▄[■]▄▄[gate]▄▄o▄▄o▄[■]▄▄▄▄▄o▄▄▄▄▄▄▄▄  │  concrete, bunkers, weak spots (o)
 *          │     x  /  x  =  x  /  x       x  /  x  =  x  /  x        │  37 m of sand
 *      241 │ ~~~~~~~~ Uncle Red ~~~~~~~~~~~~~~~~ Tare Green ~~~~~~~~  │  boats
 *      250 └──────────────────────────────────────────────────────────┘
 */
const CS = BLOCK_TUNING.cellSize;
const COLS = 100;
const ROWS = 250;
export const NORMANDY_W = COLS * CS;
export const NORMANDY_H = ROWS * CS;

/** Layer y coordinates (world units, top = 0). */
export const NORMANDY = {
  townY: 90 * CS,
  batteryY: 99.5 * CS,
  exitY: 138 * CS,
  floodY: [150 * CS, 190 * CS] as [number, number],
  gateY: 189 * CS + 18,
  wallY: 13800,
  shoreY: 241 * CS,
} as const;
const WALL_T = 24;
const FT = BLOCK_TUNING.floorPlan.unitsPerFoot;

// ---------- Ground ----------

/** Middle of the Exit 2 causeway (tiles) at a row: it heads inland and south, as it did. */
const causewayCol = (row: number) => 51.5 - ((190 - row) * 12) / 40;
/** Middle of the road from the causeway up to town. */
const roadCol = (row: number) => (row <= 104 ? 26 : 26 + ((row - 104) * 13.5) / 46);
/** Middle of the marsh track the last regiments waded along. */
const marshCol = (row: number) => (row < 162 ? 86 : row < 176 ? 83 : 86);

const hedges: CellRect[] = [
  // Round the drop zone, and two field boundaries across it.
  [26, 4, 1, 14],
  [26, 24, 1, 20],
  [74, 6, 1, 16],
  [74, 28, 1, 18],
  [30, 48, 14, 1],
  [52, 48, 20, 1],
  [38, 26, 10, 1],
  [60, 14, 1, 10],
  // Fields between the drop zone and the town.
  [8, 56, 16, 1],
  [36, 58, 1, 12],
  [46, 64, 14, 1],
  [92, 66, 1, 14],
  [78, 54, 1, 10],
  // The battery's field, a gateway on each side.
  [63, 101, 6, 1],
  [71, 101, 10, 1],
  [80, 89, 1, 5],
  [80, 96, 1, 5],
  [63, 88, 7, 1],
  [72, 88, 9, 1],
  [62, 89, 1, 4],
  [62, 95, 1, 6],
  // Fields down to the floods.
  [12, 114, 12, 1],
  [46, 108, 1, 14],
  [54, 120, 16, 1],
  [76, 110, 1, 14],
  [84, 126, 12, 1],
  [58, 136, 12, 1],
  [18, 126, 8, 1],
];

/** The battery's L of trenches: three guns to the east (down), one round the corner. */
const trenches: CellRect[] = [
  [65, 99, 13, 1],
  [77, 91, 1, 8],
  // The strongpoint: a firing trench behind the sandbags, saps back to the guns.
  [8, 212, 40, 1],
  [56, 212, 38, 1],
  [20, 204, 1, 8],
  [33, 204, 1, 8],
  [20, 204, 14, 1],
  [44, 206, 1, 6],
  [62, 205, 1, 7],
  [78, 204, 1, 8],
];

const inside = ([x, y, w, h]: CellRect, c: number, r: number) =>
  c >= x && c < x + w && r >= y && r < y + h;

function groundAt(c: number, r: number): string {
  if (r >= 241) return 'W';
  if (r >= 216) return 'S';
  if (trenches.some((t) => inside(t, c, r))) return 'T';
  if (r >= 190) {
    if (r === 195 || r === 196 || (c >= 50 && c <= 53)) return 'R';
    if (r <= 194 && c >= 8 && c <= 10) return 'D';
    if (r >= 213) return 'S';
    // Dunes: hollows of bare sand in the grass.
    return r > 196 && Math.sin(c * 0.55 + r * 0.9) + Math.sin(c * 0.31 - r * 0.7) > 0.9 ? 'S' : 'G';
  }
  if (r >= 150) {
    if (Math.abs(c - causewayCol(r)) <= 2.5) return r >= 168 && r <= 170 ? 'M' : 'R'; // the blown culvert: a muddy ford
    if (c >= 8 && c <= 10) return 'D'; // Exit 1
    const m = Math.abs(c - marshCol(r));
    if (m <= 1) return 'M';
    if (m <= 2) return 'U'; // reeds
    return 'W';
  }
  if (hedges.some((h) => inside(h, c, r))) return 'U';
  if (r >= 80 && Math.abs(c - roadCol(r)) <= 1.5) return 'R'; // from Exit 2 up to town
  if ((r === 89 || r === 90) && c <= 46) return 'R'; // the crossroads, and off the map to les Forges
  if (c >= 8 && c <= 9 && r > 90) return 'D'; // up from Exit 1
  if (r === 86 && c >= 44) return 'D'; // the lane between battery and manor
  if (c >= 44 && c <= 45 && r > 86 && r < 91) return 'D';
  if (c >= 20 && c <= 32 && r >= 84 && r <= 95) return 'C'; // the square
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
  ...house(church, 'church', 13, 76.5),
  ...house(cottage, 'town-1', 31, 77),
  ...house(cottage, 'town-2', 30, 93),
  ...house(cottage, 'town-3', 14, 93),
  ...house(cottage, 'town-4', 36, 83.5),
  ...house(manor, 'manor', 69, 78),
  ...house(cottage, 'farm', 84, 56),
  ...house(cottage, 'houdienville-1', 41, 133),
  ...house(cottage, 'houdienville-2', 27, 134),
  ...house(cottage, 'pouppeville-1', 12, 139),
  ...house(cottage, 'pouppeville-2', 13, 131),
  ...house(cottage, 'red-house', 86, 201),
];

const ground = Array.from({ length: ROWS }, (_, r) =>
  Array.from({ length: COLS }, (_, c) => groundAt(c, r)).join(''),
);

/** The two landing beaches of the day, south and north of the Exit 2 road. */
const BEACHES = [
  { id: 'red', x: 1900 },
  { id: 'green', x: 4500 },
] as const;
/** Drop Zone C: open fields, well away from anyone. */
const DROP = { x: 50 * CS, y: 24 * CS };

/** Ground and buildings, as the map editor would write them. */
export const NORMANDY_DOC: BlockDef = {
  v: BLOCK_VERSION,
  id: 'normandy',
  name: 'Normandy',
  kind: 'scenario',
  ground: pave(ground, buildings),
  items: [
    ...buildings,
    ...BEACHES.map((b) => ({
      id: b.id,
      kind: 'spawn' as const,
      at: [b.x / CS, 238] as [number, number],
      priority: 0 as const,
    })),
    { id: 'drop', kind: 'spawn', at: [DROP.x / CS, DROP.y / CS], priority: 0 },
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
const BUNKERS = [1500, 3000, 4900] as const;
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

/** Where the Exit 2 road crosses the sea wall: shut by steel gates until WN5 falls. */
const ROAD = { x: 50 * CS, w: 4 * CS };

/** Weak spots in the wall: sandbags with oil drums stacked behind. Shoot them: there's your way in. */
const DRUMS = [980, 2160, 3960, 4420, 5620] as const;
const WEAK_W = 240;

/** The sea wall: concrete, but for the bunkers, the road's gates and the weak spots. */
function seaWall(): CoverDef[] {
  const stops = [
    { a: ROAD.x, b: ROAD.x + ROAD.w, weak: false },
    ...BUNKERS.map((x) => ({ a: x - BUNKER.w / 2, b: x + BUNKER.w / 2, weak: false })),
    ...DRUMS.map((x) => ({ a: x - WEAK_W / 2, b: x + WEAK_W / 2, weak: true })),
  ].sort((p, q) => p.a - q.a);
  const out: CoverDef[] = [];
  let x = 20;
  for (const { a, b, weak } of [...stops, { a: NORMANDY_W - 20, b: NORMANDY_W, weak: false }]) {
    const n = Math.max(1, Math.round((a - x) / 200));
    const w = (a - x) / n;
    for (let i = 0; i < n; i++) {
      out.push(
        cover(`seawall-${out.length + 1}`, 'halfWall', x + i * w, NORMANDY.wallY, w, WALL_T),
      );
    }
    for (let i = 0; weak && i < 2; i++) {
      out.push({
        ...cover(
          `weak-${a}-${i + 1}`,
          'sandbags',
          a + (i * WEAK_W) / 2,
          NORMANDY.wallY,
          WEAK_W / 2,
          WALL_T,
        ),
        hp: 160, // TUNE: a stack of drums breaks it, or a few rockets or grenades
      });
    }
    x = b;
  }
  return out;
}

const BEACH_WIDTH = meters(31); // TUNE: ten boats abreast on each beach
const BOAT = meters(ARRIVAL.boatSpacingM);
/** Halfway between one boat and the next, across a beach. */
const BOAT_GAPS = [-4, -3, -2, -1, 0, 1, 2, 3, 4].map((k) => k * BOAT);

/** `prop`s every `gap` along the sand, a little out of line, clear of the road. */
const row = (id: string, prop: PropKey, from: number, gap: number, y: number, facing?: number) =>
  Array.from({ length: Math.ceil((NORMANDY_W - 120 - from) / gap) }, (_, i) => ({
    x: from + i * gap + ((i * 37) % 60),
    y: y + ((i * 53) % 90) - 45,
    i,
  }))
    .filter(({ x }) => x < ROAD.x - 90 || x > ROAD.x + ROAD.w + 90)
    .map(({ x, y: py, i }) => thing(`${id}-${i + 1}`, prop, x, py, facing));

/** Rows of obstacles from the water to the wall, a dash apart. TUNE: spacing. */
const obstacles: CoverDef[] = [
  // Between the boats' lanes, so straight ahead off the ramp is open sand.
  ...BEACHES.flatMap(({ id, x }) =>
    BOAT_GAPS.map((dx, i) =>
      thing(`trap-${id}-${i + 1}`, 'tank_trap', x + dx, NORMANDY.shoreY - 330 - (i % 2) * 24),
    ),
  ),
  ...row('stake', 'beach_stake', 200, 330, NORMANDY.shoreY - 530),
  ...row('belgian', 'belgian_gate', 330, 560, NORMANDY.shoreY - 740, 90),
  ...row('trap-mid', 'tank_trap', 140, 400, NORMANDY.shoreY - 960),
  ...row('trap-top', 'tank_trap', 360, 480, NORMANDY.shoreY - 1200),
];

const wire: CoverDef[] = [260, 1130, 1840, 2560, 3700, 4180, 5300, 5960].map((x, i) => ({
  ...cover(`wire-${i + 1}`, 'fence', x, NORMANDY.wallY + 100, 128, 32),
  prop: 'barbed_wire' as const,
  facing: 90,
}));

/** A round of sandbags, open to the back, for whoever is dug in at (x, y). */
const nest = (id: string, x: number, y: number, w = 120): CoverDef[] => [
  cover(`${id}-front`, 'sandbags', x - w / 2, y + 28, w, 24),
  cover(`${id}-left`, 'sandbags', x - w / 2 - 22, y - 26, 22, 78),
  cover(`${id}-right`, 'sandbags', x + w / 2, y - 26, 22, 78),
];

/** One tile's centre, in world units. */
const at = (col: number, row: number) => ({ x: (col + 0.5) * CS, y: (row + 0.5) * CS });

const FLAK = [at(16, 202), at(27, 201), at(40, 203)];
const MORTARS = [at(29, 208), at(70, 208)];
/** In the trench: three face the beach, the fourth guards the north flank, as they stood. */
const HOWITZERS = [
  { ...at(66, 99), facing: Math.PI / 2 },
  { ...at(70, 99), facing: Math.PI / 2 },
  { ...at(74, 99), facing: Math.PI / 2 },
  { ...at(77, 93), facing: 0 },
];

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

/**
 * A few mines on the sand, each beside an obstacle: that's where they were found. None by the row
 * the boats land behind. TUNE: every third obstacle.
 */
const beachMines: MineDef[] = obstacles
  .filter((o) => !/trap-(red|green)-/.test(o.id))
  .filter((_, i) => i % 3 === 1)
  .map(({ rect }, i) => ({
    id: `nor-mine-beach-${i + 1}`,
    position: {
      x: i % 2 ? rect.x - 16 : rect.x + rect.w + 16,
      y: rect.y + rect.h / 2,
    },
  }));

/** Squad members by tile. */
const man = (role: RoleId, col: number, row: number, facing?: number) =>
  [role, at(col, row).x, at(col, row).y, facing] as [RoleId, number, number, number?];

const base = scenarioContent(NORMANDY_DOC, 'normandy', 'map.normandy.name');

/** Steel gates, both opened by taking WN5: the road through the wall, and onto the causeway. */
const GATES: Rect[] = [
  { x: ROAD.x, y: NORMANDY.wallY - 2, w: ROAD.w, h: 28 },
  { x: 48 * CS, y: NORMANDY.gateY, w: 7 * CS, h: 28 },
];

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

/** A gun with its crew gone to ground: it doesn't shoot, it's there to be blown up. */
const gun = (
  id: string,
  prop: PropKey,
  { x, y, facing }: { x: number; y: number; facing?: number },
) => ({
  id: `nor-${id}`,
  position: { x, y },
  radius: meters(0.8),
  maxHp: 240, // TUNE: two grenades, or ten rifle hits
  prop,
  facing: facing ?? down,
});

export const MISSION_NORMANDY: MapDef = {
  ...base,
  rev: 3,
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
    ...DRUMS.flatMap((x, k) =>
      [-34, 0, 34].map((dx, i) =>
        cover(`drum-${k + 1}-${i + 1}`, 'drum', x + dx - 15, NORMANDY.wallY - 36, 30, 30),
      ),
    ),
    ...obstacles,
    ...wire,
    ...MORTARS.flatMap((m, i) => nest(`mortar-${i + 1}`, m.x, m.y)),
    ...FLAK.flatMap((m, i) => nest(`flak-${i + 1}`, m.x, m.y, 150)),
    // The strongpoint's yard.
    cover('yard-1', 'sandbags', 3860, 13140, 150, 24),
    cover('yard-2', 'sandbags', 4300, 13100, 150, 24),
    cover('yard-3', 'crate', 3900, 12860, 60, 60),
    cover('yard-4', 'crate', 4260, 12820, 60, 60),
    cover('yard-5', 'drum', 4180, 13160, 30, 30),
    cover('yard-6', 'drum', 1760, 13240, 30, 30),
    // Along the causeway: things to hide behind, or it's a shooting gallery. The tank was knocked
    // out here and pushed off the road.
    thing('dd-tank', 'wrecked_tank', causewayCol(172) * CS - 150, 172 * CS, 270),
    cover('cause-1', 'crate', causewayCol(184) * CS + 60, 184 * CS, 56, 56),
    cover('cause-2', 'sandbags', causewayCol(178) * CS - 110, 178 * CS, 110, 24),
    cover('cause-3', 'sandbags', causewayCol(164) * CS + 40, 164 * CS, 110, 24),
    thing('cause-4', 'tank_trap', causewayCol(158) * CS - 50, 158 * CS),
    cover('exit1-1', 'crate', 9 * CS, 178 * CS, 56, 56),
    cover('exit1-2', 'sandbags', 8.6 * CS, 164 * CS, 110, 24),
    // The far bank.
    ...nest('bank-1', at(35, 147).x, at(35, 147).y),
    cover('bank-2', 'sandbags', 44 * CS, 147 * CS, 150, 24),
    cover('bank-3', 'sandbags', 84 * CS, 147 * CS, 130, 24),
    cover('bank-4', 'sandbags', 10.5 * CS, 146 * CS, 130, 24),
    // Machine guns behind the battery, along the lane.
    ...nest('mg-lane-1', at(64, 90).x, at(64, 90).y),
    ...nest('mg-lane-2', at(72, 91).x, at(72, 91).y),
    // The square and the churchyard.
    cover('square-1', 'sandbags', 22 * CS, 94 * CS, 130, 24),
    cover('square-2', 'sandbags', 30 * CS, 87 * CS, 24, 130),
    cover('square-3', 'crate', 22 * CS, 86 * CS, 56, 56),
    cover('square-4', 'sandbags', 25 * CS, 82 * CS, 130, 24),
    ...[0, 1, 2, 3, 4, 5].map((i) =>
      thing(
        `grave-${i + 1}`,
        'gravestone',
        9 * CS + (i % 3) * 64,
        80 * CS + Math.floor(i / 3) * 90,
      ),
    ),
  ],
  gates: GATES.map((rect, i) => ({ id: `nor-gate-${i + 1}`, rect, initiallyOpen: false })),
  triggers: GATES.map((_, i) => ({
    id: `nor-open-${i + 1}`,
    when: { captured: 'cp-wn5' },
    openGate: `nor-gate-${i + 1}`,
  })),
  objectives: [
    ...FLAK.map((p, i) => gun(`flak-gun-${i + 1}`, 'flak_gun', p)),
    ...HOWITZERS.map((p, i) => gun(`howitzer-${i + 1}`, 'howitzer', p)),
  ],
  mines: [
    ...beachMines,
    ...minefield('south', 11 * CS, 198 * CS, 3),
    ...minefield('north', 73 * CS, 199 * CS, 3),
    ...minefield('exit1', 8.8 * CS, 171 * CS, 1),
  ],
  spawnPoints: [
    ...BEACHES.map(({ id, x }) => beach(id, x)),
    {
      id: 'drop',
      nameKey: 'spawn.normandy.drop',
      position: DROP,
      facing: down,
      kind: 'initial',
      // TUNE: 10 of the 81 planes found this zone; the rest came down all over.
      arrival: { kind: 'parachute', width: meters(30) },
    },
    {
      id: 'beachhead',
      nameKey: 'spawn.normandy.beachhead',
      position: { x: 52 * CS, y: 201 * CS },
      facing: up,
      kind: 'capture',
      capturePointId: 'cp-wn5',
      // Off a landing craft and up the road: the first place armour can come ashore.
      arrival: {
        kind: 'road',
        path: [
          { x: 52 * CS, y: NORMANDY.shoreY },
          { x: 52 * CS, y: 204 * CS },
        ],
      },
    },
    {
      id: 'exit2',
      nameKey: 'spawn.normandy.exit2',
      position: at(roadCol(144), 144),
      facing: up,
      kind: 'capture',
      capturePointId: 'cp-exit2',
      arrival: {
        kind: 'road',
        path: [at(causewayCol(186), 186), at(causewayCol(152), 152), at(roadCol(146), 146)],
      },
    },
    {
      // More of the 101st, once the town can cover them.
      id: 'town',
      nameKey: 'spawn.normandy.town',
      position: at(47, 98),
      facing: down,
      kind: 'capture',
      capturePointId: 'cp-town',
      arrival: { kind: 'parachute', width: meters(6) },
    },
  ],
  capturePoints: [
    { id: 'cp-wn5', nameKey: 'capture.normandy.wn5', position: { x: 4090, y: 12980 } },
    {
      id: 'cp-exit2',
      nameKey: 'capture.normandy.exit2',
      position: at(roadCol(138), 138),
      objective: true,
    },
    {
      id: 'cp-town',
      nameKey: 'capture.normandy.town',
      position: { x: 26.5 * CS, y: NORMANDY.townY },
      objective: true,
    },
  ],
  squads: [
    // A machine gun in each bunker, mortars behind: they rake the sand while anyone is on it.
    squad(
      'guns',
      [
        ...BUNKERS.map((x): [RoleId, number, number] => ['gunner', x, NORMANDY.wallY - 32]),
        ...MORTARS.map((m): [RoleId, number, number] => ['mortar', m.x, m.y]),
      ],
      {
        hold: true,
        fireZone: {
          x: 0,
          y: NORMANDY.wallY + WALL_T,
          w: NORMANDY_W,
          h: NORMANDY.shoreY - NORMANDY.wallY,
        },
      },
    ),
    squad('trench-south', [
      man('rifleman', 13, 212),
      man('rifleman', 30, 212),
      man('rifleman', 41, 212),
    ]),
    squad('trench-north', [
      man('rifleman', 58, 212),
      man('grenadier', 72, 212),
      man('rifleman', 84, 212),
    ]),
    squad(
      'command',
      [
        man('smg', 62, 203),
        man('rifleman', 66, 201),
        man('shotgun', 60, 199),
        man('rifleman', 69, 203),
      ],
      { capturePointId: 'cp-wn5' },
    ),
    // The guns' crews.
    squad('flak', [man('rifleman', 18, 200), man('rifleman', 29, 203), man('smg', 38, 201)]),
    squad('causeway', [man('gunner', 35, 147)], { hold: true }),
    squad(
      'exit2',
      [
        man('rifleman', 45, 145),
        man('smg', 39, 135),
        man('grenadier', 34, 136),
        man('rifleman', 40, 141),
      ],
      { capturePointId: 'cp-exit2' },
    ),
    squad(
      'pouppeville',
      [
        man('gunner', 11, 144),
        man('rifleman', 7, 142),
        man('rifleman', 10, 134),
        man('smg', 20, 137),
      ],
      { rally: [at(10, 145), at(10, 136), at(20, 137)] },
    ),
    squad('marsh', [man('sniper', 85, 145), man('rifleman', 88, 145)]),
    // Brécourt: the crews in their trench, two machine guns at their backs, more in the manor.
    squad('battery', [
      man('rifleman', 68, 99),
      man('rifleman', 72, 99),
      man('grenadier', 76, 99),
      man('rifleman', 77, 96, 0),
      man('rifleman', 77, 91, 0),
    ]),
    squad('battery-mg', [man('gunner', 64, 90, up), man('gunner', 72, 91, up)], { hold: true }),
    squad('manor', [man('rifleman', 71, 84, up), man('smg', 74, 80, up)]),
    squad(
      'town',
      [
        man('rifleman', 22, 95),
        man('rifleman', 28, 88, up),
        man('smg', 24, 93),
        man('rifleman', 25, 83, up),
        man('gunner', 28, 82, up),
        man('shotgun', 22, 89),
        man('sniper', 16, 78, up),
      ],
      { capturePointId: 'cp-town' },
    ),
    // Two men on each road between, to bump into.
    squad('patrol-west', [man('rifleman', 20, 62, up), man('rifleman', 21, 63, up)], {
      order: { kind: 'patrol', route: [at(20, 62), at(33, 64), at(33, 72), at(20, 70)] },
    }),
    squad('patrol-north', [man('rifleman', 64, 58, up), man('smg', 65, 59, up)], {
      order: { kind: 'patrol', route: [at(64, 58), at(82, 63), at(66, 72)] },
    }),
    squad('patrol-fields', [man('rifleman', 50, 114), man('rifleman', 51, 115)], {
      order: { kind: 'patrol', route: [at(50, 114), at(70, 116), at(52, 128)] },
    }),
  ],
};
