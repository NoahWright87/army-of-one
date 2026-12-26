import { PROPS, type PropKey } from '../props';
import { BLOCK_TUNING } from '../tuning';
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
 * "Pegasus Bridge" ([D259]): the glider assault on the Caen Canal and Orne bridges, just after
 * midnight on 6 June 1944. What is real and what isn't: `docs/history/pegasus-bridge.md`. Up the
 * screen is west, so left is south. The canal, the river and both bridges are their real size; the
 * land between is about a third of it.
 *
 * Take the near side of the canal bridge and tanks come down from Bénouville and over it.
 *
 *   row  9 │ ═══▶ tanks ══╦═══════════════════  │  the T-junction: Caen left, the sea right
 *       12 │  church      ║   houses            │  Bénouville
 *       44 │      [Café]  ║   ⚑ café            │
 *       52 │  ─── mg ─────║──── mg ───────────  │  trenches
 *       55 │~~~~~~~~~~~~~~║~~~~~~~~~~~~~~~~~~~  │  the Caen Canal, 46 m
 *       87 │~~~~~~~~~~~~~~║~~~~~~~~~~~~~~~~~~~  │
 *       93 │   mg nest    ⚑    pillbox          │  the near side
 *      118 │ (pond)   ✈   ║   ✈                 │  43 m from the bridge: a glider each side
 *          │              ║     marsh, ditches  │
 *          │              ║                     │
 *      190 │~~~~~~~~~~~~~~║~~~~~~~~~~~~~~~~~~~  │  the river Orne, 49 m
 *      231 │  pillbox     ⚑   mg                │  Horsa Bridge; Ranville is off the bottom
 */
const CS = BLOCK_TUNING.cellSize;
const COLS = 64;
const ROWS = 252;
const FT = BLOCK_TUNING.floorPlan.unitsPerFoot;

/** The road, and both bridges on it: columns 30 to 34. */
const ROAD = { from: 30, to: 34, x: 32.5 * CS } as const;

/** Rows (tiles). `canal` and `river`: first and last row of water. */
export const PEGASUS = {
  junction: 9,
  canal: [55, 86],
  nearFlag: 93,
  river: [190, 223],
  horsaFlag: 231,
  roadX: ROAD.x,
  cell: CS,
} as const;

// ---------- Ground ----------

const hedges: CellRect[] = [
  [6, 31, 18, 1],
  [40, 34, 18, 1],
  [58, 14, 1, 18],
  // The fields the gliders came down in: hedges south and north, none across.
  [50, 104, 1, 14],
  [50, 124, 1, 12],
  [4, 142, 20, 1],
  [40, 144, 18, 1],
  [54, 150, 1, 20],
  [6, 178, 16, 1],
  [42, 180, 14, 1],
  [8, 240, 18, 1],
  [42, 238, 1, 10],
];

/** Fire trenches along the banks; the road cuts them. */
const trenches: CellRect[] = [
  [14, 52, 15, 1],
  [37, 52, 16, 1],
  [14, 90, 15, 1],
  [37, 90, 18, 1],
  [38, 226, 12, 1],
];

const inside = ([x, y, w, h]: CellRect, c: number, r: number) =>
  c >= x && c < x + w && r >= y && r < y + h;

/** Ponds and drains in the strip between the waterways. */
const ponds: [number, number, number, number][] = [
  [14, 112, 8, 5],
  [56, 134, 5, 4],
  [10, 158, 6, 4],
];

function groundAt(c: number, r: number): string {
  if (c >= ROAD.from && c <= ROAD.to && r >= PEGASUS.junction) return 'R';
  if (r >= PEGASUS.junction - 1 && r <= PEGASUS.junction + 2) return 'R';
  if (r >= PEGASUS.canal[0] && r <= PEGASUS.canal[1]) return 'W';
  if (r >= PEGASUS.river[0] && r <= PEGASUS.river[1]) return 'W';
  if (trenches.some((t) => inside(t, c, r))) return 'T';
  // Towpaths along the canal, mud along the river.
  if (r === 54 || r === 87) return 'D';
  if (r === 189 || r === 188 || r === 224) return 'M';
  for (const [x, y, rx, ry] of ponds) {
    const d = Math.hypot((c + 0.5 - x) / rx, (r + 0.5 - y) / ry);
    if (d < 1) return 'W';
    if (d < 1.3) return 'U'; // reeds
  }
  if (hedges.some((h) => inside(h, c, r))) return 'U';
  // Two ditches, crossed anywhere: mud slows you down, that's all.
  if (r > 100 && r < 186) {
    if (Math.abs(r - (135 + Math.sin(c * 0.3) * 2)) < 0.8) return 'M';
    if (Math.abs(r - (152 + Math.sin(c * 0.2 + 2) * 3)) < 0.8) return 'M';
  }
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
  ...house(cottage, 'river-1', 22, 180),
  ...house(cottage, 'river-2', 38, 183),
];

const at = (col: number, row: number) => ({ x: (col + 0.5) * CS, y: (row + 0.5) * CS });
const road = (row: number) => ({ x: ROAD.x, y: row * CS });

/** Where the gliders stop, one each side of the road, noses toward the canal bridge. */
const GLIDERS = {
  left: { x: 22 * CS, y: 122 * CS },
  right: { x: 43 * CS, y: 122 * CS },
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
const TOWERS = [BRIDGE.left, BRIDGE.right].map((x) => solidProp('bridge_tower', x, 60 * CS));

/** The field gun by the bridge: its crew never got to it. Only a picture. */
const FIELD_GUN = solidProp('howitzer', 26 * CS, 95 * CS);

/** A concrete box with a slit on one side (down) and a door on the other. */
const BOX = { w: 220, h: 170, t: 28, slit: 120, door: 76 };
const PILLBOXES = [
  { x: 42 * CS, y: 92 * CS },
  { x: 23 * CS, y: 227 * CS },
] as const;

const boxWalls = ({ x: cx, y }: { x: number; y: number }): WallDef[] => {
  const { w, h, t, slit, door } = BOX;
  const x = cx - w / 2;
  const side = (w - slit) / 2;
  const back = (w - door) / 2;
  return [
    { x, y, w: back, h: t },
    { x: x + back + door, y, w: back, h: t },
    { x, y, w: t, h },
    { x: x + w - t, y, w: t, h },
    { x, y: y + h - t, w: side, h: t },
    { x: x + w - side, y: y + h - t, w: side, h: t },
  ];
};
const boxRoof = ({ x, y }: { x: number; y: number }): Rect => ({
  x: x - BOX.w / 2 + BOX.t,
  y: y + BOX.t,
  w: BOX.w - 2 * BOX.t,
  h: BOX.h - 2 * BOX.t,
});
const inBox = ({ x, y }: { x: number; y: number }) => ({ x, y: y + BOX.h / 2 + 8 });

/** A round of sandbags facing down the map, open at the back. */
const nest = (id: string, { x, y }: { x: number; y: number }, w = 120): CoverDef[] => [
  cover(`${id}-front`, 'sandbags', x - w / 2, y + 28, w, 24),
  cover(`${id}-left`, 'sandbags', x - w / 2 - 22, y - 26, 22, 78),
  cover(`${id}-right`, 'sandbags', x + w / 2, y - 26, 22, 78),
];

/** Wire in front of the near side, with a gap where the first glider's nose went through. */
const wire: CoverDef[] = [14, 17, 20, 24, 40, 44, 47].map((c, i) => ({
  ...cover(`wire-${i + 1}`, 'fence', c * CS, 103 * CS, 128, 32),
  prop: 'barbed_wire' as const,
  facing: 90,
}));

const WEST_GUNS = [at(26, 50), at(38, 50)];
const HORSA_GUN = at(40, 229);
/** Covers the left-hand field, as the pillbox does the right. */
const NEAR_GUN = at(20, 93);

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
const man = (role: RoleId, col: number, row: number, facing?: number) =>
  [role, at(col, row), facing] as [RoleId, { x: number; y: number }, number?];

/** Down from the junction and over the canal, to the flag on our side. */
const OVER_THE_BRIDGE = [12, 24, 36, 47, 58, 69, 80, PEGASUS.nearFlag].map(road);

/** The infantry keep to the side of the road, or their own tanks run them over. */
const BESIDE = (dx: number) =>
  [14, 24, 36, 47, 55, 64, 78, 88].map((row) => ({ x: ROAD.x + dx, y: row * CS }));

/** TUNE: seconds after the near side falls that each tank turns up at the junction. */
const TANKS = [2, 9, 17] as const;
const TANK_START = at(25, 10);
/**
 * TUNE: old captured French tanks, not Panthers: two rockets each. (A tank at full strength takes
 * about seventeen: nothing the first lives can buy would stop one.)
 */
const OLD_TANK = { enemyHpScale: 0.1 };
/**
 * TUNE: most of the near side was asleep: slow, shaky and easily hit. Six to eight riflemen take it
 * from them about half the time.
 */
const DROWSY = { reactionSeconds: 1.2, aimError: 0.25, enemyHpScale: 0.35 };
/** TUNE: two rockets. */
const HALF_TRACK = { enemyHpScale: 0.5 };

const call = (id: string, captured: string, delaySeconds: number): MapTrigger => ({
  id: `peg-call-${id}`,
  when: { captured },
  reinforce: `peg-sq-${id}`,
  delaySeconds,
});

const glider = (id: keyof typeof GLIDERS, facing: number) => {
  const end = GLIDERS[id];
  // In from the river, low over the fields.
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
  rev: 1, // both gliders by the canal bridge, a bigger garrison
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
    ...PILLBOXES.map(({ x, y }, i) =>
      cover(`slit-${i + 1}`, 'bunkerWindow', x - BOX.slit / 2, y + BOX.h - BOX.t, BOX.slit, BOX.t),
    ),
    ...girders('canal', PEGASUS.canal),
    ...girders('river', PEGASUS.river),
    // Something to duck behind on the way over; a tank gets past all of it.
    cover('deck-1', 'sandbags', BRIDGE.left + 24, 82 * CS, 100, 24),
    cover('deck-2', 'sandbags', BRIDGE.right - 124, 75 * CS, 100, 24),
    cover('deck-3', 'crate', BRIDGE.left + 28, 68 * CS, 52, 52),
    cover('deck-4', 'drum', BRIDGE.right - 58, 67 * CS, 30, 30),
    cover('deck-5', 'drum', BRIDGE.right - 58, 67.6 * CS, 30, 30),
    cover('deck-6', 'sandbags', BRIDGE.right - 124, 58 * CS, 100, 24),
    cover('river-1', 'crate', BRIDGE.left + 28, 198 * CS, 52, 52),
    cover('river-2', 'sandbags', BRIDGE.right - 124, 206 * CS, 100, 24),
    cover('river-3', 'sandbags', BRIDGE.left + 24, 215 * CS, 100, 24),
    // The near side: good places to wait for a tank.
    cover('near-1', 'sandbags', 27.5 * CS, 88.4 * CS, 130, 24),
    cover('near-2', 'sandbags', 35.6 * CS, 88.4 * CS, 130, 24),
    cover('near-3', 'crate', 36 * CS, 95 * CS, 56, 56),
    cover('near-4', 'sandbags', 27 * CS, 97.6 * CS, 130, 24),
    cover('near-5', 'drum', 29 * CS, 91.4 * CS, 30, 30),
    ...wire,
    cover('field-1', 'crate', 41 * CS, 111 * CS, 56, 56),
    cover('field-2', 'sandbags', 28 * CS, 108 * CS, 110, 24),
    ...WEST_GUNS.flatMap((p, i) => nest(`west-${i + 1}`, p)),
    cover('west-3', 'drum', 29.2 * CS, 52.4 * CS, 30, 30),
    cover('west-4', 'drum', 35.3 * CS, 52.4 * CS, 30, 30),
    cover('west-5', 'crate', 36 * CS, 44 * CS, 56, 56),
    ...nest('near', NEAR_GUN),
    ...nest('horsa', HORSA_GUN),
    cover('horsa-1', 'sandbags', 27 * CS, 234 * CS, 130, 24),
    cover('horsa-2', 'crate', 36.5 * CS, 233 * CS, 56, 56),
    // The street through Bénouville.
    cover('street-1', 'crate', 28.6 * CS, 22 * CS, 56, 56),
    cover('street-2', 'sandbags', 35.4 * CS, 34 * CS, 130, 24),
  ],
  spawnPoints: [
    glider('left', (-72 * Math.PI) / 180),
    glider('right', (-108 * Math.PI) / 180),
    {
      // The 7th Parachute Battalion, up the road from the drop zones.
      id: 'bridge',
      nameKey: 'spawn.pegasus.bridge',
      position: road(106),
      facing: up,
      kind: 'capture',
      capturePointId: 'cp-canal',
      arrival: { kind: 'run', path: [road(124)] },
    },
    {
      id: 'horsa',
      nameKey: 'spawn.pegasus.horsa',
      position: road(183),
      facing: down,
      kind: 'capture',
      capturePointId: 'cp-horsa',
      arrival: { kind: 'run', path: [road(168)] },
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
  ],
  triggers: [
    ...TANKS.map((s, i) => call(`tank-${i + 1}`, 'cp-canal', s)),
    call('grenadiers-1', 'cp-canal', 4),
    call('grenadiers-2', 'cp-canal', 11),
    call('halftrack', 'cp-horsa', 10),
    ...['near-left', 'near-right'].map((side, i): MapTrigger => ({
      id: `peg-call-alarm-${i + 1}`,
      when: { squadDead: `peg-sq-${side}` },
      reinforce: `peg-sq-alarm-${i + 1}`,
    })),
  ],
  squads: [
    // Most guns faced east (down): that's where they expected trouble.
    squad('sentries', [man('rifleman', 31, 84), man('rifleman', 33, 72, up)], { skill: DROWSY }),
    squad('pillbox', [['gunner', inBox(PILLBOXES[0])]], {
      hold: true,
      skill: DROWSY,
    }),
    // The trenches either side of the road.
    squad('near-left', [man('rifleman', 22, 90), man('rifleman', 26, 90), man('smg', 29, 95)], {
      capturePointId: 'cp-canal',
      skill: DROWSY,
    }),
    squad('near-right', [man('rifleman', 38, 90), man('rifleman', 46, 90)], {
      capturePointId: 'cp-canal',
      skill: DROWSY,
    }),
    squad('near-gun', [['smg', NEAR_GUN]], { hold: true, skill: DROWSY }),
    // The ones asleep over in the village come running, half of them for each side that falls.
    ...[-60, 60].map((dx, i) =>
      squad(
        `alarm-${i + 1}`,
        [0, 1, 2, 3].map((n): [RoleId, { x: number; y: number }] => [
          n % 2 ? 'smg' : 'rifleman',
          { x: ROAD.x + dx, y: (37 + 1.5 * n) * CS },
        ]),
        {
          reserve: true,
          order: { kind: 'advance', route: BESIDE(dx).slice(3) },
          capturePointId: 'cp-canal',
        },
      ),
    ),
    squad(
      'west-guns',
      WEST_GUNS.map((p) => ['gunner', p]),
      { hold: true },
    ),
    squad(
      'cafe',
      [
        man('rifleman', 24, 52),
        man('rifleman', 18, 52),
        man('rifleman', 41, 52),
        man('rifleman', 47, 52),
        man('smg', 35, 46),
        man('grenadier', 29, 44),
      ],
      { capturePointId: 'cp-cafe' },
    ),
    squad('steeple', [man('sniper', 14, 15)], { hold: true }),
    squad('patrol', [man('rifleman', 36, 20), man('rifleman', 37, 21)], {
      order: { kind: 'patrol', route: [at(36, 21), at(36, 35), at(27, 35), at(27, 25)] },
    }),
    squad('village', [man('rifleman', 28, 26), man('smg', 37, 32), man('rifleman', 43, 38)]),
    // The river bridge: they were awake, but not for long.
    squad('horsa-box', [['gunner', inBox(PILLBOXES[1])]], { hold: true }),
    squad('horsa-gun', [['gunner', HORSA_GUN, up]], { hold: true }),
    squad(
      'horsa',
      [
        man('rifleman', 32, 226, up),
        man('rifleman', 36, 230, up),
        man('rifleman', 43, 226, up),
        man('rifleman', 48, 226, up),
        man('smg', 29, 230, up),
        man('smg', 35, 236, up),
        man('grenadier', 31, 238, up),
      ],
      {
        capturePointId: 'cp-horsa',
      },
    ),
    // ---- What comes when the bridges fall ([D258]) ----
    ...TANKS.map((_, i) =>
      squad(`tank-${i + 1}`, [['tank', TANK_START, 0]], {
        reserve: true,
        objective: true,
        skill: OLD_TANK,
        order: { kind: 'advance', route: OVER_THE_BRIDGE },
        capturePointId: 'cp-canal',
      }),
    ),
    ...[-90, 90].map((dx, i) =>
      squad(
        `grenadiers-${i + 1}`,
        [man('rifleman', i ? 40 : 27, 8), man(i ? 'smg' : 'rifleman', i ? 42 : 25, 8)],
        {
          reserve: true,
          order: { kind: 'advance', route: BESIDE(dx) },
          capturePointId: 'cp-canal',
        },
      ),
    ),
    // Major Schmidt's half-track and its motorcycle, back from Ranville in a hurry.
    squad(
      'halftrack',
      [
        ['truck', road(245), up],
        ['sidecar', { x: ROAD.x, y: 248 * CS }, up],
      ],
      {
        reserve: true,
        skill: HALF_TRACK,
        order: {
          kind: 'advance',
          route: [232, 218, 204, 190, 176, 162, 148, 134, 120, 107, PEGASUS.nearFlag].map(road),
        },
      },
    ),
  ],
};
