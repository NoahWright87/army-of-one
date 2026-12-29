import { BRITISH_AIRBORNE } from '../army-loadouts';
import { PROPS, type PropKey } from '../props';
import { BLOCK_TUNING, DEFAULT_TUNING } from '../tuning';
import { meters } from '../units';
import type { RoleId } from '../../contracts/mission';
import { BLOCK_VERSION, type BlockDef, type BlockItem, type CellRect } from '../../gen/block';
import { floorPlanItems, pave, type FloorPlan } from '../../gen/floorplan';
import { scenarioContent } from '../../gen/scenario';
import type {
  CoverDef,
  CoverMaterial,
  MapDef,
  MapTrigger,
  PropPicture,
  Rect,
  SquadDef,
  WallDef,
} from '../../sim/world/map';
import { church, cottage } from './norman-buildings';

/**
 * "Pegasus Bridge" ([D273]): the glider assault on the Caen Canal and Orne bridges, just after
 * midnight on 6 June 1944. What is real and what isn't: `docs/history/pegasus-bridge.md`. Up the
 * screen is west, so left is south. The waters are squeezed until machine guns just reach across
 * them, and the land between until one squad can defend both bridges (owner's calls).
 *
 * Take the inner end of both bridges, then stop what comes over them: tanks from the west, a
 * half-track and raids from the east. Take the road they use and they stop ([D293]). The radio by the
 * canal flag says who is on the way ([D292]).
 *
 *   row  9 │ ═══▶ tanks ══⚑═══════════════════  │  the T-junction: Caen left, the sea right
 *       12 │  church      ║   houses            │  Bénouville
 *       44 │      [Café]  ║   ⚑ café            │
 *       53 │  ─── mg ─────║──── mg ───────────  │  trenches
 *       55 │~~~~~~~~~~~~~~║~~~~~~~~~~~~~~~~~~~  │  the Caen Canal, 10 m
 *       68 │   mg nest    ⚑    pillbox          │  the canal bridge's inner end
 *       81 │ (pond)   ✈   ║                     │  a glider for each bridge
 *       88 │              ║    ✈                │
 *      101 │              ⚑    nest             │  the river bridge's inner end
 *      108 │~~~~~~~~~~~~~~║~~~~~~~~~~~~~~~~~~~  │  the river Orne, 12 m
 *      117 │  pillbox     ║    mg               │
 *      138 │              ⚑                     │  Ranville is off the bottom
 */
const CS = BLOCK_TUNING.cellSize;
const COLS = 64;
const ROWS = 150;
const FT = BLOCK_TUNING.floorPlan.unitsPerFoot;

/** The road, and both bridges on it: columns 30 to 34. */
const ROAD = { from: 30, to: 34, x: 32.5 * CS } as const;

/** Rows (tiles). `canal` and `river`: first and last row of water. */
export const PEGASUS = {
  junction: 9,
  canal: [55, 61],
  nearFlag: 68,
  river: [108, 115],
  horsaFlag: 101,
  westRoad: 11,
  eastRoad: 138,
  roadX: ROAD.x,
  cell: CS,
} as const;

// ---------- Ground ----------

const hedges: CellRect[] = [
  [6, 31, 18, 1],
  [40, 34, 18, 1],
  [58, 14, 1, 18],
  // The fields the gliders came down in.
  [52, 72, 1, 12],
  [4, 92, 12, 1],
  [8, 128, 18, 1],
  [42, 126, 1, 10],
];

/** Fire trenches along the banks; the road cuts them. */
const trenches: CellRect[] = [
  [8, 53, 15, 1],
  [41, 53, 16, 1],
  [14, 64, 15, 1],
  [37, 64, 18, 1],
  [14, 105, 15, 1],
  [37, 105, 16, 1],
  [44, 118, 12, 1],
];

const inside = ([x, y, w, h]: CellRect, c: number, r: number) =>
  c >= x && c < x + w && r >= y && r < y + h;

/** Ponds and drains in the strip between the waterways. */
const ponds: [number, number, number, number][] = [
  [9, 81, 6, 4],
  [58, 90, 4, 4],
];

function groundAt(c: number, r: number): string {
  if (c >= ROAD.from && c <= ROAD.to && r >= PEGASUS.junction) return 'R';
  if (r >= PEGASUS.junction - 1 && r <= PEGASUS.junction + 2) return 'R';
  if (r >= PEGASUS.canal[0] && r <= PEGASUS.canal[1]) return 'W';
  if (r >= PEGASUS.river[0] && r <= PEGASUS.river[1]) return 'W';
  if (trenches.some((t) => inside(t, c, r))) return 'T';
  // Towpaths along the canal, mud along the river.
  if (r === 54 || r === 62) return 'D';
  if (r === 106 || r === 107 || r === 116) return 'M';
  for (const [x, y, rx, ry] of ponds) {
    const d = Math.hypot((c + 0.5 - x) / rx, (r + 0.5 - y) / ry);
    if (d < 1) return 'W';
    if (d < 1.3) return 'U'; // reeds
  }
  if (hedges.some((h) => inside(h, c, r))) return 'U';
  // A ditch, crossed anywhere: mud slows you down, that's all.
  if (r > 90 && r < 100 && Math.abs(r - (96 + Math.sin(c * 0.3))) < 0.8) return 'M';
  // The café's yard and the path to it.
  if (r >= 43 && r <= 50 && c >= 26 && c <= 38) return 'D';
  return 'G';
}

// ---------- Buildings (feet) ----------

const cafe: FloorPlan = {
  id: 'cafe',
  name: 'Café Gondrée',
  source: 'Drawn for this map: a small two-storey brick café, here its ground floor. Not the plan.',
  walls: [
    {
      from: [0, 0],
      to: [28, 0],
      openings: [
        ['window', 4, 4],
        ['window', 19, 4],
      ],
    },
    {
      from: [0, 24],
      to: [28, 24],
      openings: [
        ['window', 5, 5],
        ['window', 18, 5],
      ],
    },
    { from: [0, 0], to: [0, 24], openings: [['door', 10, 4]] },
    {
      from: [28, 0],
      to: [28, 24],
      openings: [
        ['window', 3, 4],
        ['door', 10, 5],
        ['window', 18, 4],
      ],
    },
  ],
  fixtures: [
    { name: 'breakfast table', rect: [4, 4, 4, 4] },
    { name: 'breakfast table', rect: [4, 16, 4, 4] },
    { name: 'breakfast table', rect: [17, 16, 4, 4] },
  ],
  roofs: [[0, 0, 28, 24]],
};

const house = (plan: FloorPlan, id: string, x: number, y: number) =>
  floorPlanItems({ ...plan, id }, [x, y]);

const buildings: BlockItem[] = [
  ...house(cafe, 'cafe', 19, 43),
  ...house(church, 'church', 12, 14),
  ...house(cottage, 'benouville-1', 21, 15),
  ...house(cottage, 'benouville-2', 38, 14),
  ...house(cottage, 'benouville-3', 47, 16),
  ...house(cottage, 'benouville-4', 38, 26),
  ...house(cottage, 'barn', 44, 41),
  ...house(cottage, 'river-1', 6, 95),
  ...house(cottage, 'river-2', 48, 95),
];

const at = (col: number, row: number) => ({ x: (col + 0.5) * CS, y: (row + 0.5) * CS });
const road = (row: number) => ({ x: ROAD.x, y: row * CS });

/** Where the gliders stop: one for each bridge, its nose toward it. */
const GLIDERS = {
  canal: { x: 22 * CS, y: 81.6 * CS },
  river: { x: 43 * CS, y: 87.4 * CS },
} as const;

/** Ground and buildings, as the map editor would write them. */
export const PEGASUS_DOC: BlockDef = {
  v: BLOCK_VERSION,
  id: 'pegasus',
  name: 'Pegasus Bridge',
  kind: 'scenario',
  ground: pave(
    Array.from({ length: ROWS }, (_, r) =>
      Array.from({ length: COLS }, (_, c) => groundAt(c, r)).join(''),
    ),
    buildings,
  ),
  items: [
    ...buildings,
    ...Object.entries(GLIDERS).map(([id, p]) => ({
      id,
      kind: 'spawn' as const,
      at: [p.x / CS, p.y / CS] as [number, number],
      priority: 0 as const,
    })),
  ],
  groups: [],
};

// ---------- Bridges, trenches and wire (world units) ----------

const cover = (id: string, material: CoverMaterial, x: number, y: number, w: number, h: number) =>
  ({ id: `peg-${id}`, material, rect: { x, y, w, h } }) satisfies CoverDef;

const BRIDGE = { left: ROAD.from * CS, right: (ROAD.to + 1) * CS, girder: 24 };

/** Steel girders down both sides of a bridge, from the first row of water to the last. */
const girders = (id: string, [from, to]: readonly [number, number]): CoverDef[] => {
  const n = Math.round((to + 1 - from) / 4);
  const h = ((to + 1 - from) * CS) / n;
  return Array.from({ length: n * 2 }, (_, i) => ({
    ...cover(
      `${id}-girder-${i + 1}`,
      'halfWall',
      i % 2 ? BRIDGE.right - BRIDGE.girder : BRIDGE.left,
      from * CS + Math.floor(i / 2) * h,
      BRIDGE.girder,
      h,
    ),
    prop: 'bridge_girder' as const,
    facing: 0,
  }));
};

const solidProp = (prop: PropKey, x: number, y: number): PropPicture => {
  const [w, h] = PROPS[prop].size;
  return {
    prop,
    rect: { x: x - (w * FT) / 2, y: y - (h * FT) / 2, w: w * FT, h: h * FT },
    facing: 90,
  };
};

/** The lifting gear at the bridge's west end, a leg on each side of the road. */
const TOWERS = [BRIDGE.left, BRIDGE.right].map((x) => solidProp('bridge_tower', x, 56.5 * CS));

/** The field gun by the bridge: its crew never got to it. Only a picture. */
const FIELD_GUN = solidProp('howitzer', 25 * CS, 70 * CS);

/** A concrete box with a slit on one side and a door on the other. `up`: the slit faces up. */
const BOX = { w: 220, h: 170, t: 28, slit: 120, door: 76 };
interface Pillbox {
  x: number;
  y: number;
  up?: true;
}
const PILLBOXES: readonly Pillbox[] = [
  { x: 42 * CS, y: 65.4 * CS },
  { x: 23 * CS, y: 116.4 * CS, up: true }, // it looks over the river
];

const boxWalls = ({ x: cx, y, up }: Pillbox): WallDef[] => {
  const { w, h, t, slit, door } = BOX;
  const x = cx - w / 2;
  const side = (w - slit) / 2;
  const back = (w - door) / 2;
  const doorY = up ? y + h - t : y;
  const slitY = up ? y : y + h - t;
  return [
    { x, y: doorY, w: back, h: t },
    { x: x + back + door, y: doorY, w: back, h: t },
    { x, y, w: t, h },
    { x: x + w - t, y, w: t, h },
    { x, y: slitY, w: side, h: t },
    { x: x + w - side, y: slitY, w: side, h: t },
  ];
};
const boxRoof = ({ x, y }: { x: number; y: number }): Rect => ({
  x: x - BOX.w / 2 + BOX.t,
  y: y + BOX.t,
  w: BOX.w - 2 * BOX.t,
  h: BOX.h - 2 * BOX.t,
});
const inBox = ({ x, y, up }: Pillbox) => ({ x, y: y + BOX.h / 2 + (up ? -8 : 8) });

/** A round of sandbags facing down the map (`up`: up it), open at the back. */
const nest = (id: string, { x, y }: { x: number; y: number }, w = 120, up = false): CoverDef[] => [
  cover(`${id}-front`, 'sandbags', x - w / 2, up ? y - 52 : y + 28, w, 24),
  cover(`${id}-left`, 'sandbags', x - w / 2 - 22, up ? y - 52 : y - 26, 22, 78),
  cover(`${id}-right`, 'sandbags', x + w / 2, up ? y - 52 : y - 26, 22, 78),
];

/** Wire in front of the canal defences, with a gap where the glider's nose went through. */
const wire: CoverDef[] = [14, 17, 20, 24, 40, 44, 47].map((c, i) => ({
  ...cover(`wire-${i + 1}`, 'fence', c * CS, 75 * CS, 128, 32),
  prop: 'barbed_wire' as const,
  facing: 90,
}));

// Each pair of guns is just within reach of the bank across the water (`mg.range`, mounted).
const WEST_GUNS = [at(26, 53), at(38, 53)];
const HORSA_GUN = { x: 40.5 * CS, y: 116.8 * CS };
/** Covers the left-hand field, as the pillbox does the right. */
const NEAR_GUN = at(20, 67);
const RIVER_GUN = at(38, 102);
/** Sandbags along both inner banks: dig in here and shoot across. */
const BANKS = [20, 27.5, 35.6, 44];

// ---------- Soldiers ----------

const down = Math.PI / 2;
const up = -Math.PI / 2;

const squad = (
  id: string,
  members: [RoleId, { x: number; y: number }, number?][],
  extra: Partial<SquadDef> = {},
): SquadDef => ({
  id: `peg-sq-${id}`,
  members: members.map(([role, position, facing]) => ({
    role,
    position,
    facing: facing ?? down,
  })),
  order: { kind: 'guard' },
  ...extra,
});
/** A squad whose first man fires a flare once he spots you ([D294]). */
const lookout = (...args: Parameters<typeof squad>): SquadDef => {
  const sq = squad(...args);
  return { ...sq, members: sq.members.map((m, i) => (i ? m : { ...m, flare: true })) };
};
const man = (role: RoleId, col: number, row: number, facing?: number) =>
  [role, at(col, row), facing] as [RoleId, { x: number; y: number }, number?];

/** Down from the junction and over the canal, to the flag on our side. */
const OVER_THE_BRIDGE = [12, 24, 36, 47, 55, 62, PEGASUS.nearFlag].map(road);

/** The infantry keep to the side of the road, or their own tanks run them over. */
const BESIDE = (dx: number) =>
  [14, 24, 36, 47, 54, 63, 66].map((row) => ({ x: ROAD.x + dx, y: row * CS }));

/** The same from the east, over the river. */
const OVER_THE_RIVER = (dx: number) =>
  [132, 118, 106, 102].map((row) => ({ x: ROAD.x + dx, y: row * CS }));

/**
 * TUNE: seconds after the canal bridge falls that each pair of tanks turns up at the junction.
 * Seventeen tried to reach the bridge that day; thirteen were destroyed.
 */
const TANK_WAVES = [6, 38, 70, 102, 134, 166] as const; // all before the commandos are here
/** TUNE: ...and four infantry between them, on alternate sides of the road. */
const FOOT_WAVES = [22, 54, 86, 118, 150] as const;
/** TUNE: seconds after the river bridge falls: smaller raids from the east. */
const RAIDS = [35, 95, 155] as const;
/**
 * TUNE: old captured French tanks, not Panthers: two rockets each. (A tank at full strength takes
 * about seventeen: nothing the first lives can buy would stop one.)
 */
const OLD_TANK = { enemyHpScale: 0.1 };
/**
 * TUNE: most of the garrison was asleep: slow, shaky and easily hit.
 */
const DROWSY = { reactionSeconds: 1.6, aimError: 0.4, enemyHpScale: 0.25 };
/** TUNE: two rockets. */
const HALF_TRACK = { enemyHpScale: 0.5 };

/** The machine guns across the water keep a sharp eye on the far bank: just as far as they reach. */
const LOOKOUT = { sightRange: 660 }; // TUNE

/**
 * The far bank sleeps too. Once a guard's flare is up ([D294]), or the bridge's flag is ours, the gun
 * crews across the water run to their guns after this many seconds. Until then the near bank is safe.
 */
const TO_THE_GUNS = 3; // TUNE
const CREWS = [
  { id: 'west-gun-1', flare: 'look-canal', flag: 'cp-canal', from: at(26, 41), gun: WEST_GUNS[0]! },
  { id: 'west-gun-2', flare: 'look-canal', flag: 'cp-canal', from: at(38, 42), gun: WEST_GUNS[1]! },
  { id: 'horsa-gun', flare: 'look-river', flag: 'cp-horsa', from: at(41, 130), gun: HORSA_GUN },
];

/**
 * A flare also brings these running over the bridge, `after` seconds later (TUNE). Stop the guard who
 * has it and they sleep on.
 */
const ALARMS = [
  { id: 'left', flare: 'look-canal', after: 4, dx: -60, row: 37, route: BESIDE(-60).slice(3) },
  { id: 'right', flare: 'look-canal', after: 14, dx: 60, row: 37, route: BESIDE(60).slice(3) },
  {
    id: 'river',
    flare: 'look-river',
    after: 4,
    dx: 60,
    row: 132,
    route: OVER_THE_RIVER(60).slice(1),
  },
];

/**
 * Two gunboats on the canal ([D295]), one from each side. They stop short of the bridge, since they
 * can't pass under it. TUNE: seconds after the canal bridge is ours, when the tanks are busy too.
 */
const BOAT_LENGTH = DEFAULT_TUNING.boat.length;
const CANAL_Y = ((PEGASUS.canal[0] + PEGASUS.canal[1] + 1) / 2) * CS;
const BOATS = [
  { id: 'sea', after: 60, from: COLS * CS - BOAT_LENGTH / 2, bow: -1 }, // from the sea: right
  { id: 'caen', after: 140, from: BOAT_LENGTH / 2, bow: 1 },
].map((b) => ({ ...b, stop: ROAD.x - b.bow * meters(11) }));
/** Who is aboard: metres from the middle, toward the bow and to the right as you look at it. */
const BOAT_CREW: [RoleId, number, number, number][] = [
  ['gunner', 3.4, 0.4, down],
  ['rifleman', 1.8, -0.8, up],
  ['mortar', 0, 0, down],
  ['smg', -1.8, 0.8, down],
  ['rifleman', -3, 0.8, down],
];
/** The bank they keep under fire: ours, as far as a mortar reaches. */
const OUR_BANK = { x: 0, y: 62 * CS, w: COLS * CS, h: 20 * CS };

const call = (id: string, captured: string, delaySeconds: number, who = id): MapTrigger => ({
  id: `peg-call-${id}`,
  when: { captured },
  reinforce: `peg-sq-${who}`,
  delaySeconds,
});

/** The radio in the camp we take ([D292]), by the canal flag and clear of the way over the bridge. */
const RADIO = solidProp('field_radio', 39.5 * CS, 70 * CS).rect;
/** TUNE: it gives a wave away this many seconds before it turns up on the map. */
const RADIO_LEAD = 5;

/** A wave down one of their roads: the radio gives it away, and holding the road stops both. */
const wave = (
  id: string,
  captured: 'cp-canal' | 'cp-horsa',
  delaySeconds: number,
  line: string,
): MapTrigger[] => {
  const unless = { captured: captured === 'cp-canal' ? 'cp-west-road' : 'cp-east-road' };
  return [
    {
      id: `peg-radio-${id}`,
      when: { captured },
      unless,
      delaySeconds: delaySeconds - RADIO_LEAD,
      say: { key: `say.pegasus.${line}`, from: 'peg-radio', whileCaptured: 'cp-canal' },
    },
    { ...call(id, captured, delaySeconds), unless },
  ];
};
const tankLine = (i: number) =>
  i === 0 ? 'tanks.0' : i === TANK_WAVES.length - 1 ? 'tanks.last' : `tanks.${1 + (i % 2)}`;

/** Tells you what taking their road did. */
const roadCut = (side: 'west' | 'east'): MapTrigger => ({
  id: `peg-${side}-cut`,
  when: { captured: `cp-${side}-road` },
  say: { key: `say.pegasus.${side}Cut`, from: `cp-${side}-road` },
});

/**
 * TUNE: "hold until relieved" ([D296]): seconds that both bridges have to be ours, in all, before
 * help comes. Lose one and the clock stands still.
 */
const RELIEF = { paras: 90, commandos: 180 };
/** TUNE: who comes. */
const HELPERS: readonly RoleId[] = [
  'rifleman',
  'smg',
  'gunner',
  'rifleman',
  'bazooka',
  'smg',
  'rifleman',
  'rifleman',
];
const relief = (who: keyof typeof RELIEF, from: string): MapTrigger => ({
  id: `peg-relief-${who}`,
  when: { captured: ['cp-canal', 'cp-horsa'] },
  delaySeconds: RELIEF[who],
  reinforce: `peg-sq-${who}`,
  countdown: { key: `hud.pegasus.${who}`, pausedKey: 'hud.pegasus.paused' },
  say: { key: `say.pegasus.${who}`, from },
});

const glider = (id: keyof typeof GLIDERS, facing: number) => {
  const end = GLIDERS[id];
  const back = meters(75);
  return {
    id,
    nameKey: `spawn.pegasus.${id}`,
    position: {
      x: end.x + Math.cos(facing) * meters(4),
      y: end.y + Math.sin(facing) * meters(4),
    },
    facing,
    kind: 'initial' as const,
    arrival: {
      kind: 'glider' as const,
      path: [{ x: end.x - Math.cos(facing) * back, y: end.y - Math.sin(facing) * back }, end],
      width: 0,
      disembarkSeconds: 0.3, // TUNE
    },
  };
};

const base = scenarioContent(PEGASUS_DOC, 'pegasus', 'map.pegasus.name');

export const MISSION_PEGASUS: MapDef = {
  ...base,
  rev: 6, // ...gunboats, a clock with help at the end of it, and a way out for them
  roles: BRITISH_AIRBORNE, // [D297]
  economy: { startMoney: 200 }, // TUNE: three bazookas and change
  walls: [
    ...base.walls,
    ...PILLBOXES.flatMap(boxWalls),
    ...TOWERS.map(({ rect }) => ({ ...rect })),
  ],
  roofs: [...(base.roofs ?? []), ...PILLBOXES.map(boxRoof)],
  props: [...(base.props ?? []), ...TOWERS, FIELD_GUN],
  cover: [
    ...(base.cover ?? []),
    ...PILLBOXES.map(({ x, y, up }, i) =>
      cover(
        `slit-${i + 1}`,
        'bunkerWindow',
        x - BOX.slit / 2,
        up ? y : y + BOX.h - BOX.t,
        BOX.slit,
        BOX.t,
      ),
    ),
    ...girders('canal', PEGASUS.canal),
    ...girders('river', PEGASUS.river),
    // Something to duck behind on the way over; a tank gets past all of it.
    cover('deck-1', 'sandbags', BRIDGE.left + 24, 60 * CS, 100, 24),
    cover('deck-2', 'crate', BRIDGE.right - 80, 57.6 * CS, 52, 52),
    cover('river-1', 'sandbags', BRIDGE.right - 124, 109 * CS, 100, 24),
    cover('river-2', 'crate', BRIDGE.left + 28, 112.6 * CS, 52, 52),
    ...BANKS.flatMap((col, i) => [
      cover(`canal-bank-${i + 1}`, 'sandbags', col * CS, 62.1 * CS, 130, 24),
      cover(`river-bank-${i + 1}`, 'sandbags', col * CS, 107.4 * CS, 130, 24),
    ]),
    // Two grenades or a rocket silence it; stray bullets rarely do.
    {
      id: 'peg-radio',
      material: 'furniture',
      hp: 110,
      rect: RADIO,
      prop: 'field_radio',
      facing: 90,
    },
    // Good places to wait for a tank.
    cover('near-3', 'crate', 36 * CS, 70 * CS, 56, 56),
    cover('near-4', 'sandbags', 27 * CS, 72.6 * CS, 130, 24),
    cover('near-5', 'drum', 29 * CS, 66.4 * CS, 30, 30),
    ...wire,
    cover('field-1', 'crate', 40 * CS, 79 * CS, 56, 56),
    cover('field-2', 'sandbags', 27 * CS, 86 * CS, 110, 24),
    ...WEST_GUNS.flatMap((p, i) => nest(`west-${i + 1}`, p)),
    cover('west-3', 'drum', 29.2 * CS, 53.2 * CS, 30, 30),
    cover('west-4', 'drum', 35.3 * CS, 53.2 * CS, 30, 30),
    cover('west-5', 'crate', 36 * CS, 44 * CS, 56, 56),
    ...nest('near', NEAR_GUN),
    ...nest('river-near', RIVER_GUN, 120, true),
    ...nest('horsa', HORSA_GUN, 120, true),
    cover('horsa-1', 'sandbags', 27 * CS, 98 * CS, 130, 24),
    cover('horsa-2', 'crate', 36.5 * CS, 121 * CS, 56, 56),
    cover('horsa-3', 'sandbags', 27 * CS, 124 * CS, 130, 24),
    // The street through Bénouville.
    cover('street-1', 'crate', 28.6 * CS, 22 * CS, 56, 56),
    cover('street-2', 'sandbags', 35.4 * CS, 34 * CS, 130, 24),
  ],
  spawnPoints: [
    glider('canal', (-72 * Math.PI) / 180),
    glider('river', (108 * Math.PI) / 180),
    {
      // The rest of the company, from the fields.
      id: 'bridge',
      nameKey: 'spawn.pegasus.bridge',
      position: road(76),
      facing: up,
      kind: 'capture',
      capturePointId: 'cp-canal',
      arrival: { kind: 'run', path: [road(88)] },
    },
    {
      id: 'horsa',
      nameKey: 'spawn.pegasus.horsa',
      position: road(93),
      facing: down,
      kind: 'capture',
      capturePointId: 'cp-horsa',
      arrival: { kind: 'run', path: [road(81)] },
    },
    {
      id: 'cafe',
      nameKey: 'spawn.pegasus.cafe',
      position: at(52, 47),
      facing: Math.PI,
      kind: 'capture',
      capturePointId: 'cp-cafe',
      arrival: { kind: 'parachute', width: meters(4) },
    },
  ],
  capturePoints: [
    {
      id: 'cp-canal',
      nameKey: 'capture.pegasus.bridge',
      position: road(PEGASUS.nearFlag),
      objective: true,
    },
    {
      id: 'cp-horsa',
      nameKey: 'capture.pegasus.horsa',
      position: road(PEGASUS.horsaFlag),
      objective: true,
    },
    // Not needed to win: a way to get behind the tanks.
    { id: 'cp-cafe', nameKey: 'capture.pegasus.cafe', position: road(46) },
    // Not needed either: where their waves come in ([D293]).
    {
      id: 'cp-west-road',
      nameKey: 'capture.pegasus.westRoad',
      position: road(PEGASUS.westRoad),
    },
    {
      id: 'cp-east-road',
      nameKey: 'capture.pegasus.eastRoad',
      position: road(PEGASUS.eastRoad),
    },
  ],
  triggers: [
    ...TANK_WAVES.flatMap((s, i) => wave(`tanks-${i + 1}`, 'cp-canal', s, tankLine(i))),
    ...FOOT_WAVES.flatMap((s, i) => wave(`foot-${i + 1}`, 'cp-canal', s, `foot.${i % 2}`)),
    ...wave('halftrack', 'cp-horsa', 10, 'halftrack'),
    ...RAIDS.flatMap((s, i) => wave(`raid-${i + 1}`, 'cp-horsa', s, 'raid')),
    ...BOATS.flatMap(({ id, after }, i): MapTrigger[] => [
      {
        id: `peg-radio-boat-${id}`,
        when: { captured: 'cp-canal' },
        delaySeconds: after - RADIO_LEAD,
        say: { key: `say.pegasus.boat.${i}`, from: 'peg-radio', whileCaptured: 'cp-canal' },
      },
      call(`boat-${id}`, 'cp-canal', after),
    ]),
    relief('paras', 'cp-horsa'),
    { ...relief('commandos', 'cp-canal'), theyRetreat: true },
    roadCut('west'),
    roadCut('east'),
    ...CREWS.flatMap(({ id, flare, flag }): MapTrigger[] => [
      {
        id: `peg-call-${id}`,
        when: { flare: `peg-sq-${flare}` },
        reinforce: `peg-sq-${id}`,
        delaySeconds: TO_THE_GUNS,
      },
      call(`${id}-flag`, flag, TO_THE_GUNS, id),
    ]),
    // Why the far side woke up, said from over there.
    ...[
      { side: 'west', flare: 'look-canal', from: 'peg-west-1-front' },
      { side: 'horsa', flare: 'look-river', from: 'peg-horsa-front' },
    ].map(({ side, flare, from }): MapTrigger => ({
      id: `peg-alarm-${side}`,
      when: { flare: `peg-sq-${flare}` },
      delaySeconds: 1.5, // TUNE: after "FLARE!"
      say: { key: 'say.pegasus.gunCrews', from },
    })),
    ...ALARMS.map(({ id, flare, after }): MapTrigger => ({
      id: `peg-call-alarm-${id}`,
      when: { flare: `peg-sq-${flare}` },
      reinforce: `peg-sq-alarm-${id}`,
      delaySeconds: after,
    })),
  ],
  // Back the way they came: left or right at the junction, or down the road to Ranville.
  exits: [
    [...[PEGASUS.nearFlag, 54, 40, 26, 14].map(road), at(25, 10), at(1, 10)],
    [...[PEGASUS.nearFlag, 54, 40, 26, 14].map(road), at(40, 10), at(COLS - 2, 10)],
    [92, 106, 118, 132, 147].map(road),
  ],
  boats: BOATS.map(({ id, from, stop }) => ({
    id: `peg-boat-${id}`,
    squad: `peg-sq-boat-${id}`,
    path: [
      { x: from, y: CANAL_Y },
      { x: stop, y: CANAL_Y },
    ],
    stopAt: Math.abs(stop - from),
  })),
  squads: [
    // ---- The canal bridge, inner end. Most guns faced east (down): there they expected trouble. ----
    squad('sentries', [man('rifleman', 31, 66), man('rifleman', 33, 59, up)], { skill: DROWSY }),
    squad('pillbox', [['gunner', inBox(PILLBOXES[0]!)]], { hold: true, skill: DROWSY }),
    squad('near-left', [man('rifleman', 22, 64), man('rifleman', 26, 64), man('smg', 29, 70)], {
      capturePointId: 'cp-canal',
      skill: DROWSY,
    }),
    squad('near-right', [man('rifleman', 38, 64), man('rifleman', 48, 64)], {
      capturePointId: 'cp-canal',
      skill: DROWSY,
    }),
    squad('near-gun', [['smg', NEAR_GUN]], { hold: true, skill: DROWSY }),
    // "What was that noise?" A pair from each bridge strolls over to look; the first has a flare gun.
    lookout('look-canal', [man('rifleman', 33, 67), man('rifleman', 34, 68)], {
      order: { kind: 'patrol', route: [at(33, 68), at(27, 78)] },
      skill: DROWSY,
    }),
    // ---- Across the canal ----
    squad(
      'cafe',
      [
        man('rifleman', 21, 53),
        man('rifleman', 15, 53),
        man('rifleman', 43, 53),
        man('rifleman', 49, 53),
        man('smg', 35, 46),
        man('grenadier', 29, 44),
      ],
      { capturePointId: 'cp-cafe', skill: DROWSY },
    ),
    squad('steeple', [man('sniper', 14, 15)], { hold: true }),
    squad('patrol', [man('rifleman', 36, 20), man('rifleman', 37, 21)], {
      order: { kind: 'patrol', route: [at(36, 21), at(36, 35), at(27, 35), at(27, 25)] },
    }),
    squad('village', [man('rifleman', 28, 26), man('smg', 37, 32), man('rifleman', 43, 38)]),
    // ---- The river bridge, inner end ----
    squad(
      'river-near',
      [
        man('rifleman', 22, 105, up),
        man('rifleman', 27, 105, up),
        man('rifleman', 42, 105, up),
        man('smg', 30, 103, up),
      ],
      { capturePointId: 'cp-horsa', skill: DROWSY },
    ),
    squad('river-gun', [['smg', RIVER_GUN, up]], { hold: true, skill: DROWSY }),
    lookout('look-river', [man('rifleman', 33, 102, up), man('rifleman', 34, 103, up)], {
      order: { kind: 'patrol', route: [at(33, 102), at(38, 93)] },
      skill: DROWSY,
    }),
    // ---- Across the river ----
    squad('horsa-box', [['gunner', inBox(PILLBOXES[1]!), up]], { hold: true, skill: LOOKOUT }),
    squad(
      'horsa',
      [
        man('rifleman', 46, 118, up),
        man('rifleman', 51, 118, up),
        man('smg', 35, 122, up),
        man('grenadier', 30, 125, up),
      ],
      { skill: DROWSY },
    ),
    // ---- What comes later ([D272]) ----
    ...CREWS.map(({ id, from, gun }) =>
      squad(id, [['gunner', from, id === 'horsa-gun' ? up : down]], {
        reserve: true,
        skill: LOOKOUT,
        // Right up against the sandbags, or it can't see over them.
        order: {
          kind: 'advance',
          route: [{ x: gun.x, y: gun.y + (id === 'horsa-gun' ? -12 : 12) }],
        },
        hold: true,
      }),
    ),
    // The ones asleep further off come running, called by a flare.
    ...ALARMS.map(({ id, dx, row, route }) =>
      squad(
        `alarm-${id}`,
        [0, 1, 2, 3].map((n): [RoleId, { x: number; y: number }] => [
          n % 2 ? 'smg' : 'rifleman',
          { x: ROAD.x + dx, y: (row + 1.5 * n) * CS },
        ]),
        {
          reserve: true,
          order: { kind: 'advance', route },
          capturePointId: id === 'river' ? 'cp-horsa' : 'cp-canal',
        },
      ),
    ),
    ...TANK_WAVES.map((_, i) =>
      squad(
        `tanks-${i + 1}`,
        [
          ['tank', at(25, 10), 0],
          ['tank', at(19, 10), 0],
        ],
        {
          reserve: true,
          objective: true,
          skill: OLD_TANK,
          order: { kind: 'advance', route: OVER_THE_BRIDGE },
          capturePointId: 'cp-canal',
        },
      ),
    ),
    ...FOOT_WAVES.map((_, i) =>
      squad(
        `foot-${i + 1}`,
        [0, 1, 2, 3].map((n) =>
          man(n === 3 ? 'smg' : 'rifleman', i % 2 ? 40 + 1.5 * n : 27 - 1.5 * n, 8),
        ),
        {
          reserve: true,
          order: { kind: 'advance', route: BESIDE(i % 2 ? 90 : -90) },
          capturePointId: 'cp-canal',
        },
      ),
    ),
    // Major Schmidt's half-track and its motorcycle, back from Ranville in a hurry.
    squad(
      'halftrack',
      [
        ['truck', road(144), up],
        ['sidecar', { x: ROAD.x, y: 148 * CS }, up],
      ],
      {
        reserve: true,
        skill: HALF_TRACK,
        order: {
          kind: 'advance',
          route: [132, 118, 106, 92, 80, PEGASUS.nearFlag].map(road),
        },
      },
    ),
    ...RAIDS.map((_, i) =>
      squad(
        `raid-${i + 1}`,
        [0, 1, 2].map((n) => man(n === 2 ? 'smg' : 'rifleman', 31 + 1.5 * n, 146, up)),
        {
          reserve: true,
          order: { kind: 'advance', route: OVER_THE_RIVER(i % 2 ? 80 : -80) },
          capturePointId: 'cp-horsa',
        },
      ),
    ),
    // ---- Ours ([D296]): paratroopers over the river, then commandos through the village. ----
    ...(['paras', 'commandos'] as const).map((who) =>
      squad(
        who,
        HELPERS.map((role, n) => {
          const across = ((n % 4) - 1.5) * 60;
          const back = Math.floor(n / 4) * 2;
          return who === 'paras'
            ? [role, { x: ROAD.x + across, y: (143 + back) * CS }, up]
            : [role, { x: ROAD.x + across, y: (9 - back) * CS }, down];
        }),
        {
          team: 'player',
          reserve: true,
          order: {
            kind: 'advance',
            route: (who === 'paras'
              ? [132, 118, 106, PEGASUS.horsaFlag]
              : [24, 36, 47, 54, 63, PEGASUS.nearFlag]
            ).map(road),
          },
        },
      ),
    ),
    ...BOATS.map(({ id, from, bow }) =>
      squad(
        `boat-${id}`,
        BOAT_CREW.map(([role, ahead, down, facing]) => [
          role,
          { x: from + bow * meters(ahead), y: CANAL_Y + meters(down) },
          facing,
        ]),
        { reserve: true, hold: true, fireZone: OUR_BANK },
      ),
    ),
  ],
};
