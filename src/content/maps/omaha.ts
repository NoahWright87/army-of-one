import { US_ARMY_OMAHA } from '../army-loadouts';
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
  MountedGunDef,
  MineDef,
  SquadDef,
  WallDef,
} from '../../sim/world/map';
import { church, cottage } from './norman-buildings';

/**
 * "Omaha Beach": the western end of it, 6 June 1944, from the boats to the village of
 * Vierville. Laid out from the US Army's own history; what is real and what isn't:
 * `docs/history/omaha.md`. Up the screen is inland (south), so right is west.
 *
 *   tile   x: 0         20         40         60         80       100
 *   row  0 ┌─────────────────────────────────────────────────────────┐
 *       22 │                                       church             │
 *       31 │ ═════════════ coast road ═════════════[Vierville]══════  │
 *       42 │                                         ║                │
 *       60 │      fields, hedges (patrols)           ║                │  36 m of nobody
 *       82 │  ▂▂▂▂▂▂▂▂▂ trench ▂▂▂▂▂▂ gun ▂▂▂▂       ║      ▂▂▂▂▂▂     │  top of the bluff
 *       91 │     ▂▂▂▂▂▂ (smoke) ▂▂▂▂▂▂▂▂           [draw]    ▂▂▂▂     │  trench halfway up
 *      105 │        marsh, mines, beach villas       ║                │  the flat
 *      113 │ [88>] ══════════ beach road ════════════╬═════════ [<88] │
 *      116 │         ▂▂▂▂▂▂       ▂▂▂▂▂▂    ▂▂▂▂▂▂   ║                │  first trench
 *      118 │ xxxx|xxxxx[MG]xxx|xxx[MG]xx|xx[MG]x|[block]x[MG]|xxxxxxx │  wire, shingle, charges (|)
 *      132 │     x  /  x  =  x  /  x      x  /  x  =  x  /  x         │  34 m of sand
 *      143 │ ~~~~~~~~~~~~~ Dog White ~~~~~~~~~~~~ Dog Green ~~~~~~~~  │  boats
 *      153 └──────────────────────────────────────────────────────────┘
 */
const CS = BLOCK_TUNING.cellSize;
const COLS = 100;
const ROWS = 153;
export const OMAHA_W = COLS * CS;
export const OMAHA_H = ROWS * CS;
const FT = BLOCK_TUNING.floorPlan.unitsPerFoot;

/** Layer y coordinates (world units, top = 0). */
export const OMAHA = {
  villageY: 31 * CS,
  crestY: 82 * CS,
  drawY: 93 * CS,
  wireY: 118 * CS,
  shingleY: 119 * CS + 20,
  shoreY: 143 * CS,
} as const;

// ---------- Ground ----------

/** Middle of the road up the draw (tiles) at a row: a slow bend between the bluffs. */
const drawCol = (row: number) => 76 + (row > 78 ? 2.5 * Math.sin(((row - 78) / 34) * Math.PI) : 0);

const hedges: CellRect[] = [
  // Fields behind the bluff.
  [4, 70, 14, 1],
  [22, 70, 16, 1],
  [38, 56, 1, 14],
  [44, 66, 18, 1],
  [66, 66, 7, 1],
  [80, 62, 14, 1],
  [16, 50, 1, 16],
  [22, 48, 16, 1],
  [56, 48, 1, 14],
  [64, 46, 9, 1],
  [80, 46, 1, 12],
  // Round the village.
  [48, 34, 1, 8],
  [48, 16, 1, 12],
  [54, 12, 18, 1],
  [80, 14, 14, 1],
];

/** Three lines: behind the wire, halfway up, along the top. Then the ways between them. */
const trenches: CellRect[] = [
  [18, 116, 13, 1],
  [40, 116, 13, 1],
  [58, 116, 13, 1],
  [79, 116, 6, 1],
  [8, 91, 20, 1],
  [44, 91, 22, 1],
  [84, 91, 12, 1],
  [6, 82, 58, 1],
  [84, 82, 12, 1],
  [20, 83, 1, 8],
  [60, 83, 1, 8],
  [90, 83, 1, 8],
];

/**
 * Steep places on the slope: go round them. The gaps are the folds people climbed, one straight
 * ahead of each charge.
 */
const scarps: CellRect[] = [
  [1, 96, 7, 1],
  [13, 95, 8, 1],
  [31, 96, 8, 1],
  [46, 95, 7, 1],
  [58, 96, 8, 1],
  [84, 95, 5, 1],
  [93, 96, 6, 1],
  [2, 87, 8, 1],
  [18, 87, 6, 1],
  [31, 86, 8, 1],
  [48, 86, 5, 1],
  [58, 87, 6, 1],
  [93, 87, 6, 1],
];

/** Faint trails up from the gaps in the wire (tiles). */
const TRAILS = [27, 43.3, 55.1] as const;

/** Scrub in the folds and down the draw's sides. */
const scrub: CellRect[] = [
  [11, 88, 2, 3],
  [34, 93, 2, 3],
  [39, 88, 2, 3],
  [30, 99, 4, 2],
  [50, 98, 2, 2],
  [66, 85, 2, 5],
  [69, 93, 2, 4],
  [83, 85, 2, 4],
  [83, 98, 2, 3],
  [71, 80, 2, 2],
  [81, 79, 2, 3],
];

/** Wet ground at the foot of the bluff. */
const marsh: CellRect[] = [
  [12, 101, 11, 4],
  [45, 101, 7, 3],
  [58, 102, 7, 3],
];

const inside = ([x, y, w, h]: CellRect, c: number, r: number) =>
  c >= x && c < x + w && r >= y && r < y + h;
const within = (list: readonly CellRect[], c: number, r: number) =>
  list.some((t) => inside(t, c, r));

function groundAt(c: number, r: number): string {
  if (r >= 143) return 'W';
  if (Math.abs(c - drawCol(r)) <= 1.5 && r >= 31 && r <= 120) return 'R';
  if (r >= 117) return 'S';
  if (within(trenches, c, r)) return 'T';
  if (r === 113 || r === 114) return c < 28 ? 'D' : 'R'; // paved at the village end only
  if (r === 30 || r === 31) return 'R';
  if (within(scarps, c, r)) return 'K';
  if (within(scrub, c, r) || within(hedges, c, r)) return 'U';
  if (within(marsh, c, r)) return 'M';
  if (r >= 108)
    return Math.sin(c * 0.55 + r * 0.9) + Math.sin(c * 0.31 - r * 0.7) > 0.4 ? 'S' : 'G';
  if (r >= 83 && r <= 107 && TRAILS.some((t) => Math.abs(c + 0.5 - t) < 1)) return 'D';
  if (r >= 84 && r <= 98) return 'H'; // the bluff: bare, burnt grass
  if (c >= 70 && c <= 82 && r >= 26 && r <= 36) return 'C'; // the square
  return 'G';
}

// ---------- Buildings ----------

const house = (plan: FloorPlan, id: string, x: number, y: number) =>
  floorPlanItems({ ...plan, id }, [x, y]);

const buildings: BlockItem[] = [
  ...house(church, 'church', 57, 17),
  ...house(cottage, 'village-1', 62, 34),
  ...house(cottage, 'village-2', 83, 34),
  ...house(cottage, 'village-3', 84, 22),
  ...house(cottage, 'village-4', 52, 34),
  ...house(cottage, 'farm', 26, 24),
  // What is left of the villas behind the beach road.
  ...house(cottage, 'villa-1', 64, 106),
  ...house(cottage, 'villa-2', 84, 105),
];

const ground = Array.from({ length: ROWS }, (_, r) =>
  Array.from({ length: COLS }, (_, c) => groundAt(c, r)).join(''),
);

/** The grass on the bluff caught fire: thick smoke, and the safest way up. */
const SMOKE: { at: CellRect; coat: string }[] = [
  { at: [26, 85, 19, 21], coat: '2' },
  { at: [22, 88, 27, 15], coat: '1' },
];
const smokeAt = (c: number, r: number) => SMOKE.find((s) => inside(s.at, c, r))?.coat ?? '0';

/** Two landing beaches: one runs up to the smoke, the other straight at the road's guns. */
const BEACHES = [
  { id: 'white', x: 2400 },
  { id: 'green', x: 4200 },
] as const;

/** Ground and buildings, as the map editor would write them. */
export const OMAHA_DOC: BlockDef = {
  v: BLOCK_VERSION,
  id: 'omaha',
  name: 'Omaha Beach',
  kind: 'scenario',
  ground: pave(ground, buildings),
  mist: Array.from({ length: ROWS }, (_, r) =>
    Array.from({ length: COLS }, (_, c) => smokeAt(c, r)).join(''),
  ),
  items: [
    ...buildings,
    ...BEACHES.map((b) => ({
      id: b.id,
      kind: 'spawn' as const,
      at: [b.x / CS, 140] as [number, number],
      priority: 0 as const,
    })),
  ],
  groups: [],
};

// ---------- Pieces (world units) ----------

const cover = (id: string, material: CoverMaterial, x: number, y: number, w: number, h: number) =>
  ({ id: `oma-${id}`, material, rect: { x, y, w, h } }) satisfies CoverDef;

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

/** One tile's centre, in world units. */
const at = (col: number, row: number) => ({ x: (col + 0.5) * CS, y: (row + 0.5) * CS });

const down = Math.PI / 2;
const up = -Math.PI / 2;

/** Where the draw's road reaches the sand: walled off with concrete until the draw is ours. */
const ROAD = { x: 74 * CS, w: 5 * CS };

/**
 * Charges under the wire, each at a break in the shingle: shoot one, and there is your gap. The
 * four in the middle are straight ahead of the first two boats on each beach (`arrivalSpot`).
 */
const CHARGES = [640, ...BEACHES.flatMap(({ x }) => [x - 673, x + 374]), 5504];
const GAP_W = 190; // TUNE: room for a few men abreast

/** Splits [0, map width] round the gaps into pieces about `piece` long. */
function pieces(gaps: readonly { a: number; b: number }[], piece: number) {
  const out: { x: number; w: number }[] = [];
  let x = 20;
  for (const g of [...gaps, { a: OMAHA_W - 20, b: OMAHA_W }].sort((p, q) => p.a - q.a)) {
    const n = Math.max(1, Math.round((g.a - x) / piece));
    for (let i = 0; i < n; i++) out.push({ x: x + (i * (g.a - x)) / n, w: (g.a - x) / n });
    x = g.b;
  }
  return out;
}
/** Pillboxes at the top of the sand, in line with the shingle: a slit to the sea, a door behind. */
const PILLBOXES = [18.5, 35, 49.5, 63.5, 82].map((col) => col * CS);
const PILLBOX = { w: 240, h: 170, t: 28, slit: 130, door: 76 };
const pillboxY = OMAHA.shingleY + 56 - PILLBOX.h;
const pillboxWalls = (cx: number): WallDef[] => {
  const { w, h, t, slit, door } = PILLBOX;
  const x = cx - w / 2;
  const side = (w - slit) / 2;
  const back = (w - door) / 2;
  return [
    { x, y: pillboxY, w: back, h: t },
    { x: x + back + door, y: pillboxY, w: back, h: t },
    { x, y: pillboxY, w: t, h },
    { x: x + w - t, y: pillboxY, w: t, h },
    { x, y: pillboxY + h - t, w: side, h: t },
    { x: x + w - side, y: pillboxY + h - t, w: side, h: t },
  ];
};
const pillboxGaps = PILLBOXES.map((x) => ({ a: x - PILLBOX.w / 2, b: x + PILLBOX.w / 2 }));
const roadGap = { a: ROAD.x, b: ROAD.x + ROAD.w };
const chargeGaps = CHARGES.map((x) => ({ a: x - GAP_W / 2, b: x + GAP_W / 2 }));

/** The bank of stones at the top of the sand: the first real shelter. */
const shingle: CoverDef[] = pieces([roadGap, ...pillboxGaps, ...chargeGaps], 160).map(
  ({ x, w }, i) => ({
    ...cover(`shingle-${i + 1}`, 'halfWall', x, OMAHA.shingleY, w, 56),
    hp: 5000, // TUNE: it's a heap of stones, nothing clears it
    prop: 'shingle_bank' as const,
    facing: 90,
  }),
);

/** Wire behind it, from one end to the other: thick, but a charge takes a stretch out. */
const wire: CoverDef[] = [
  ...pieces([roadGap, ...pillboxGaps, ...chargeGaps], 128).map((p) => ({ ...p, hp: 500 })), // TUNE
  ...chargeGaps.flatMap(({ a }) =>
    [0, 1].map((i) => ({ x: a + (i * GAP_W) / 2, w: GAP_W / 2, hp: 90 })),
  ), // TUNE
].map(({ x, w, hp }, i) => ({
  ...cover(`wire-${i + 1}`, 'fence', x, OMAHA.wireY, w, 32),
  hp,
  prop: 'barbed_wire' as const,
  facing: 90,
}));

const BEACH_WIDTH = meters(31); // TUNE: ten boats abreast
const BOAT = meters(ARRIVAL.boatSpacingM);

/** `prop`s every `gap` along the sand, a little out of line, clear of the road. */
const row = (id: string, prop: PropKey, from: number, gap: number, y: number, facing?: number) =>
  Array.from({ length: Math.ceil((OMAHA_W - 120 - from) / gap) }, (_, i) => ({
    x: from + i * gap + ((i * 37) % 60),
    y: y + ((i * 53) % 90) - 45,
    i,
  }))
    .filter(({ x }) => x < ROAD.x - 90 || x > ROAD.x + ROAD.w + 90)
    .filter(({ x }) => CHARGES.every((c) => Math.abs(x - c) > 130)) // open sand all the way up
    .map(({ x, y: py, i }) => thing(`${id}-${i + 1}`, prop, x, py, facing));

/** Rows of obstacles from the water to the shingle, a dash apart. TUNE: spacing. */
const obstacles: CoverDef[] = [
  // Between the boats' lanes, so straight ahead off the ramp is open sand.
  ...BEACHES.flatMap(({ id, x }) =>
    [-4, -2, 0, 2, 4].map((k, i) =>
      thing(`trap-${id}-${i + 1}`, 'tank_trap', x + k * BOAT, OMAHA.shoreY - 330 - (i % 2) * 24),
    ),
  ),
  ...row('belgian', 'belgian_gate', 250, 560, OMAHA.shoreY - 540, 90),
  ...row('stake', 'beach_stake', 200, 330, OMAHA.shoreY - 760),
  ...row('trap-mid', 'tank_trap', 140, 400, OMAHA.shoreY - 980),
  ...row('trap-top', 'tank_trap', 360, 520, OMAHA.shoreY - 1200).filter(({ rect }) =>
    // Nothing right in front of a slit: the crew would have cleared it.
    PILLBOXES.every((x) => Math.abs(rect.x + rect.w / 2 - x) > 130),
  ),
  thing('tank-1', 'wrecked_tank', 51 * CS, 128 * CS, 270),
  thing('tank-2', 'wrecked_tank', 81.5 * CS, 126 * CS, 270),
  thing('tank-3', 'wrecked_tank', 21 * CS, 125 * CS, 270),
  thing('boat-1', 'landing_craft', 52 * CS, 138 * CS, 90),
  thing('boat-2', 'landing_craft', 87 * CS, 138 * CS, 90),
  thing('boat-3', 'landing_craft', 15 * CS, 137 * CS, 90),
];

/** A round of sandbags, open to the back, for whoever is dug in at (x, y). */
const nest = (id: string, { x, y }: { x: number; y: number }, w = 120): CoverDef[] => [
  cover(`${id}-front`, 'sandbags', x - w / 2, y + 28, w, 24),
  cover(`${id}-left`, 'sandbags', x - w / 2 - 22, y - 26, 22, 78),
  cover(`${id}-right`, 'sandbags', x + w / 2, y - 26, 22, 78),
];

/**
 * An 88 at each end of the beach in a concrete box: a blind wall to the sea, the slit along the
 * sand, the door on the far side. You can't touch the gun from the front.
 */
const BOX = { w: 340, h: 250, t: 30, slit: 170, door: 84 };
const BOXES = [
  { id: '1', cx: 5 * CS, cy: 114.5 * CS, inward: 1 },
  { id: '2', cx: 95 * CS, cy: 114.5 * CS, inward: -1 },
] as const;
type Box = (typeof BOXES)[number];

/** The upright of a box's wall on the side the gun looks (`inward`) or the other. */
const sideX = ({ cx, inward }: Box, slit: boolean) =>
  cx + (slit ? 1 : -1) * inward * (BOX.w / 2 - BOX.t / 2) - BOX.t / 2;

const boxWalls = (b: Box): WallDef[] => {
  const { w, h, t, slit, door } = BOX;
  const x = b.cx - w / 2;
  const y = b.cy - h / 2;
  const s = (h - slit) / 2;
  // The door is in the landward wall, at the end away from the slit.
  const doorX = b.inward > 0 ? x + t : x + w - t - door;
  return [
    { x, y: y + h - t, w, h: t },
    { x, y, w: doorX - x, h: t },
    { x: doorX + door, y, w: x + w - doorX - door, h: t },
    { x: sideX(b, false), y, w: t, h },
    { x: sideX(b, true), y, w: t, h: s },
    { x: sideX(b, true), y: y + h - s, w: t, h: s },
  ];
};
const boxSlit = (b: Box) =>
  cover(`slit-${b.id}`, 'bunkerWindow', sideX(b, true), b.cy - BOX.slit / 2, BOX.t, BOX.slit);
const inwardFacing = (b: Box) => (b.inward > 0 ? 0 : Math.PI);

const MORTARS = [at(21, 111), at(37, 110), at(59, 111)];
const FIELD_GUN = at(62, 80);

const squad = (
  id: string,
  members: [RoleId, number, number, number?][],
  extra: Partial<SquadDef> = {},
  guns: readonly string[] = [],
): SquadDef => ({
  id: `oma-sq-${id}`,
  members: members.map(([role, x, y, facing], i) => ({
    role,
    position: { x, y },
    facing: facing ?? down,
    ...(guns[i] ? { gun: guns[i] } : {}),
  })),
  order: { kind: 'guard' },
  ...(extra.hold ? {} : { skill: SHAKEN }),
  ...extra,
});

/** What makes the sand a killing ground, and ours once its crews are dead. */
const mountedGuns: MountedGunDef[] = [
  ...PILLBOXES.map((x, i) => ({
    id: `oma-mg-${i + 1}`,
    kind: 'hmg' as const,
    position: { x, y: pillboxY + PILLBOX.h - PILLBOX.t - 2 }, // its muzzle in the slit
    facing: down,
  })),
  ...MORTARS.map((position, i) => ({
    id: `oma-mortar-${i + 1}`,
    kind: 'mortar' as const,
    position,
    facing: down,
  })),
];

/**
 * Everyone but the machine guns and mortars. TUNE: a squad of ours should be able to take each
 * stage, or the fight for the beach is followed by three more like it.
 */
const SHAKEN: SquadDef['skill'] = { reactionSeconds: 0.9, aimError: 0.2, enemyHpScale: 0.5 };

/** Squad members by tile. */
const man = (role: RoleId, col: number, r: number, facing?: number) =>
  [role, at(col, r).x, at(col, r).y, facing] as [RoleId, number, number, number?];

/** Two staggered rows of mines. */
const minefield = (id: string, col: number, r: number, cols: number): MineDef[] =>
  Array.from({ length: cols * 2 }, (_, i) => ({
    id: `oma-mine-${id}-${i + 1}`,
    position: {
      x: col * CS + (i % cols) * 120 + (i >= cols ? 60 : 0),
      y: r * CS + (i >= cols ? 80 : 0),
    },
  }));

const base = scenarioContent(OMAHA_DOC, 'omaha', 'map.omaha.name');

/** The sand: under fire from the pillboxes, the 88s' machine guns and the mortars while anyone is on it. */
const SAND = { x: 0, y: OMAHA.wireY, w: OMAHA_W, h: OMAHA.shoreY - OMAHA.wireY };

const beach = (id: string, x: number) => ({
  id,
  nameKey: `spawn.omaha.${id}`,
  position: { x, y: OMAHA.shoreY - meters(3.5) },
  facing: up,
  kind: 'initial' as const,
  arrival: {
    kind: 'beach' as const,
    path: [
      { x, y: OMAHA_H + meters(8) },
      { x, y: OMAHA.shoreY + 20 },
    ],
    width: BEACH_WIDTH,
    vehicleGapSeconds: 1, // TUNE: wave after wave
    onFoot: true as const,
    disembarkSeconds: 0.3, // TUNE
  },
});

/** It doesn't shoot, it's there to be blown up; its crew fights. */
const gun = (id: string, prop: PropKey, x: number, y: number, facing: number) => ({
  id: `oma-${id}`,
  position: { x, y },
  radius: meters(0.8),
  maxHp: 240, // TUNE: two grenades, or ten rifle hits
  prop,
  facing,
});

export const MISSION_OMAHA: MapDef = {
  ...base,
  rev: 4, // ...the machine guns and mortars are there to be taken
  roles: US_ARMY_OMAHA,
  economy: { startMoney: 150 }, // TUNE
  mountedGuns,
  walls: [...base.walls, ...BOXES.flatMap(boxWalls), ...PILLBOXES.flatMap(pillboxWalls)],
  roofs: [
    ...(base.roofs ?? []),
    ...BOXES.map((b) => ({
      x: b.cx - BOX.w / 2 + BOX.t,
      y: b.cy - BOX.h / 2 + BOX.t,
      w: BOX.w - 2 * BOX.t,
      h: BOX.h - 2 * BOX.t,
    })),
    ...PILLBOXES.map((cx) => ({
      x: cx - PILLBOX.w / 2 + PILLBOX.t,
      y: pillboxY + PILLBOX.t,
      w: PILLBOX.w - 2 * PILLBOX.t,
      h: PILLBOX.h - 2 * PILLBOX.t,
    })),
  ],
  cover: [
    ...(base.cover ?? []),
    ...BOXES.map(boxSlit),
    ...shingle,
    ...wire,
    ...CHARGES.map((x, i) => ({
      ...thing(`charge-${i + 1}`, 'bangalore', x, OMAHA.wireY + 50, 180),
      charge: true as const,
      fireOverFrom: { x: 0, y: 0, w: 0, h: 0 }, // from nowhere: right up against it, you still hit it
    })),
    ...obstacles,
    ...PILLBOXES.map((x, i) =>
      cover(
        `pillbox-${i + 1}`,
        'bunkerWindow',
        x - PILLBOX.slit / 2,
        pillboxY + PILLBOX.h - PILLBOX.t,
        PILLBOX.slit,
        PILLBOX.t,
      ),
    ),
    ...MORTARS.flatMap((m, i) => nest(`mortar-${i + 1}`, m)),
    ...nest('field-gun', FIELD_GUN, 150),
    // On the flat: something to run to between the wire and the bluff.
    cover('flat-1', 'sandbags', 33 * CS, 109 * CS, 130, 24),
    cover('flat-2', 'crate', 38 * CS, 106 * CS, 56, 56),
    cover('flat-3', 'sandbags', 52 * CS, 107 * CS, 130, 24),
    cover('flat-4', 'sandbags', 11 * CS, 108 * CS, 130, 24),
    cover('flat-5', 'crate', 73 * CS, 109 * CS, 56, 56),
    // Up the draw: road blocks and a machine gun nest above the road.
    cover('draw-1', 'sandbags', 77 * CS, 103 * CS, 150, 24),
    cover('draw-2', 'sandbags', 75 * CS, 97 * CS, 130, 24),
    cover('draw-3', 'crate', 80 * CS, 94 * CS, 60, 60),
    cover('draw-4', 'sandbags', 77.5 * CS, 88 * CS, 130, 24),
    ...nest('draw-mg', at(72, 97)),
    // The village.
    cover('village-1', 'sandbags', 74 * CS, 38 * CS, 130, 24),
    cover('village-2', 'sandbags', 70 * CS, 29 * CS, 24, 130),
    cover('village-3', 'crate', 80 * CS, 33 * CS, 56, 56),
    cover('village-4', 'sandbags', 78 * CS, 26 * CS, 130, 24),
    cover('village-5', 'crate', 73 * CS, 27 * CS, 56, 56),
    ...[0, 1, 2, 3, 4, 5].map((i) =>
      thing(
        `grave-${i + 1}`,
        'gravestone',
        51 * CS + (i % 3) * 64,
        20 * CS + Math.floor(i / 3) * 90,
      ),
    ),
  ],
  gates: [
    {
      id: 'oma-block',
      rect: { x: ROAD.x, y: OMAHA.wireY - 4, w: ROAD.w, h: 36 },
      initiallyOpen: false,
    },
  ],
  triggers: [
    { id: 'oma-open', when: { captured: 'cp-draw' }, openGate: 'oma-block' },
    // The next wave of defenders comes down from the village once the top is lost.
    {
      id: 'oma-counter',
      when: { captured: 'cp-crest' },
      reinforce: 'oma-sq-counter',
      delaySeconds: 12,
    }, // TUNE
  ],
  objectives: [
    ...BOXES.map((b) =>
      gun(`gun-${b.id}`, 'gun_88', b.cx + b.inward * 40, b.cy - 30, inwardFacing(b)),
    ),
    gun('field-gun', 'howitzer', FIELD_GUN.x, FIELD_GUN.y, down),
  ],
  mines: [
    ...minefield('flat-1', 17, 107, 4),
    ...minefield('flat-2', 46, 107, 3),
    ...minefield('flat-3', 57, 99, 3),
    ...minefield('flat-4', 88, 101, 4),
    ...minefield('crest', 10, 78, 4),
  ],
  spawnPoints: [
    ...BEACHES.map(({ id, x }) => beach(id, x)),
    {
      id: 'crest',
      nameKey: 'spawn.omaha.crest',
      position: at(36, 84),
      facing: up,
      kind: 'capture',
      capturePointId: 'cp-crest',
      arrival: {
        kind: 'run',
        path: [at(36, 112), at(36, 98), at(36, 85)],
        width: meters(4),
        onFoot: true,
      },
    },
    {
      // The first way up for anything on wheels.
      id: 'draw',
      nameKey: 'spawn.omaha.draw',
      position: at(drawCol(99), 99),
      facing: up,
      kind: 'capture',
      capturePointId: 'cp-draw',
      arrival: {
        kind: 'road',
        path: [{ x: 76.5 * CS, y: OMAHA.shoreY }, at(76, 116), at(drawCol(101), 101)],
      },
    },
  ],
  capturePoints: [
    { id: 'cp-crest', nameKey: 'capture.omaha.crest', position: at(36, 79) },
    {
      id: 'cp-draw',
      nameKey: 'capture.omaha.draw',
      position: at(drawCol(93), 93),
      objective: true,
    },
    {
      id: 'cp-village',
      nameKey: 'capture.omaha.village',
      position: { x: 76.5 * CS, y: OMAHA.villageY },
      objective: true,
    },
  ],
  squads: [
    squad(
      'guns',
      [
        ...PILLBOXES.map((x): [RoleId, number, number] => [
          'gunner',
          x,
          pillboxY + PILLBOX.h - PILLBOX.t - 32,
        ]),
        ...MORTARS.map((m): [RoleId, number, number] => ['mortar', m.x, m.y - 32]),
      ],
      { hold: true, fireZone: SAND },
      mountedGuns.map((g) => g.id),
    ),
    // Each 88 has a machine gun beside it, looking the same way: along the shingle.
    ...BOXES.map((b) =>
      squad(`box-${b.id}`, [['gunner', b.cx + b.inward * 112, b.cy + 55, inwardFacing(b)]], {
        hold: true,
        fireZone: SAND,
      }),
    ),
    squad('trench-1', [
      man('rifleman', 20, 116),
      man('rifleman', 48, 116),
      man('rifleman', 60, 116),
      man('rifleman', 69, 116),
    ]),
    squad('trench-2-east', [man('rifleman', 12, 91), man('rifleman', 24, 91)]),
    squad('trench-2-west', [
      man('rifleman', 46, 91),
      man('grenadier', 54, 91),
      man('rifleman', 64, 91),
      man('rifleman', 86, 91),
    ]),
    squad(
      'crest',
      [
        man('rifleman', 34, 82),
        man('smg', 40, 82),
        man('rifleman', 50, 82),
        man('rifleman', 56, 82),
      ],
      { capturePointId: 'cp-crest' },
    ),
    squad('gun-crew', [man('rifleman', 60, 79), man('smg', 65, 80)]),
    squad('box-guard-1', [man('smg', 5, 108)]),
    squad('box-guard-2', [man('smg', 95, 108), man('rifleman', 91, 88)]),
    squad('draw-mg', [man('gunner', 72, 97)], { hold: true }),
    squad(
      'draw',
      [
        man('rifleman', 76, 95),
        man('smg', 80, 97),
        man('shotgun', 77, 90),
        man('grenadier', 79, 87),
        man('rifleman', 74, 86),
      ],
      { capturePointId: 'cp-draw' },
    ),
    squad(
      'counter',
      [
        man('rifleman', 36, 40),
        man('rifleman', 38, 41),
        man('smg', 40, 40),
        man('grenadier', 42, 41),
        man('rifleman', 44, 40),
      ],
      { reserve: true, order: { kind: 'advance', route: [at(42, 53), at(42, 66), at(38, 77)] } },
    ),
    squad(
      'village',
      [
        man('rifleman', 72, 36),
        man('smg', 81, 31),
        man('rifleman', 78, 28),
        man('gunner', 75, 36),
        man('shotgun', 73, 31),
        man('rifleman', 84, 32),
        man('grenadier', 70, 33),
        man('sniper', 66, 32),
      ],
      { capturePointId: 'cp-village' },
    ),
    // Two men in the fields, to bump into.
    squad('patrol', [man('rifleman', 60, 58), man('smg', 61, 59)], {
      order: { kind: 'patrol', route: [at(60, 58), at(70, 56), at(70, 62), at(52, 60)] },
    }),
  ],
};
