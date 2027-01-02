import { US_AIRBORNE } from '../army-loadouts';
import { BLOCK_TUNING } from '../tuning';
import { meters } from '../units';
import type { RoleId } from '../../contracts/mission';
import { BLOCK_VERSION, type BlockDef, type BlockItem, type CellRect } from '../../gen/block';
import { floorPlanItems, pave, type FloorPlan } from '../../gen/floorplan';
import { scenarioContent } from '../../gen/scenario';
import type { CoverDef, CoverMaterial, MapDef, ObjectiveDef, SquadDef } from '../../sim/world/map';
import { cottage, manor } from './norman-buildings';

/**
 * "Brécourt Manor", 6 June 1944: four howitzers shelling Utah Beach, and a handful of paratroopers
 * to stop them. What is real and what isn't: `docs/history/brecourt-manor.md`. Up the screen is
 * south, so left is east, toward the beach: three guns point that way, the fourth north.
 *
 * One life keeps the machine guns busy, the next rolls up the trench from its near end.
 *
 *   tile  x: 0       13    24     36          56      75
 *   row   8 │              [barn]  [ manor ]  [barn]   │
 *        21 │ ═══════════════ lane ═══════════════════ │
 *        30 │      ┌──── g4 ──┐  MG                ║   │  the trench, an L
 *        34 │      :    ▒     │              MG    ║   │  hedgerows (▒, :)
 *        44 │      : MG ▒ g3 ─┘                    ║   │
 *        52 │      :    ▒   g2 ┐   open field      ║ x │  x: you land here,
 *        60 │      :    ▒ g1 ──┘ ⚑         MG      ║   │
 *        67 │      :::::::::  :::::::::  ::::::    ║   │
 *        74 │            (patrol)  orchard         ║   │
 *        86 │                   x                  ║   │  or here
 *        94 │ [houses of Le Grand Chemin]          ║   │
 */
const CS = BLOCK_TUNING.cellSize;
const COLS = 76;
const ROWS = 104;

// ---------- Ground ----------

const hedges: CellRect[] = [
  // In front of the guns: they fire over it, and you find them by going round.
  [24, 34, 2, 33],
  // Round the battery's field, with gateways.
  [13, 26, 22, 1],
  [41, 26, 16, 1],
  [13, 27, 1, 22],
  [13, 53, 1, 14],
  [56, 27, 1, 18],
  [56, 49, 1, 18],
  [13, 67, 14, 1],
  [32, 67, 10, 1],
  [47, 67, 10, 1],
  // The orchard and the fields beyond.
  [16, 76, 1, 14],
  [54, 74, 1, 18],
  [1, 70, 9, 1],
  [65, 42, 10, 1],
  [65, 72, 10, 1],
  [1, 44, 10, 1],
];

/** Apple trees, as clumps of green: they hide whoever lands among them. */
const orchard: CellRect[] = [20, 27, 43, 49].flatMap((c) =>
  [78, 83, 88].map((r): CellRect => [c, r, 2, 2]),
);

/** The trench bends so that nobody can fire along all of it; a pit beside it for each gun. */
const trenches: CellRect[] = [
  [29, 57, 1, 9],
  [29, 56, 4, 1],
  [32, 49, 1, 7],
  [29, 48, 4, 1],
  [29, 40, 1, 8],
  [29, 39, 4, 1],
  [32, 31, 1, 8],
  [19, 30, 14, 1],
  [26, 59, 3, 3],
  [29, 51, 3, 3],
  [26, 43, 3, 3],
  [19, 31, 3, 3],
];

const within = (rects: CellRect[], c: number, r: number) =>
  rects.some(([x, y, w, h]) => c >= x && c < x + w && r >= y && r < y + h);

function groundAt(c: number, r: number): string {
  if (within(trenches, c, r)) return 'T';
  if (r === 21 || r === 22 || c === 61 || c === 62) return 'D'; // the lane, and a farm track
  if (c >= 41 && c <= 42 && r >= 13 && r <= 20) return 'D';
  if (c >= 33 && c <= 51 && r >= 14 && r <= 17) return 'D'; // the farmyard
  if (within(hedges, c, r) || within(orchard, c, r)) return 'U';
  return 'G';
}

const ground = Array.from({ length: ROWS }, (_, r) =>
  Array.from({ length: COLS }, (_, c) => groundAt(c, r)).join(''),
);

const house = (plan: FloorPlan, id: string, x: number, y: number) =>
  floorPlanItems({ ...plan, id }, [x, y]);

const buildings: BlockItem[] = [
  ...house(manor, 'manor', 37, 8),
  ...house(cottage, 'barn-1', 26, 9),
  ...house(cottage, 'barn-2', 53, 10),
  ...house(cottage, 'chemin-1', 5, 93),
  ...house(cottage, 'chemin-2', 17, 96),
  ...house(cottage, 'chemin-3', 66, 94),
];

/** One tile's centre, in world units. */
const at = (col: number, row: number) => ({ x: (col + 0.5) * CS, y: (row + 0.5) * CS });

const ORCHARD = at(36, 86);
const WEST_FIELD = at(68, 56);

/** Ground and buildings, as the map editor would write them. */
export const BRECOURT_DOC: BlockDef = {
  v: BLOCK_VERSION,
  id: 'brecourt',
  name: 'Brécourt Manor',
  kind: 'scenario',
  ground: pave(ground, buildings),
  items: [
    ...buildings,
    { id: 'orchard', kind: 'spawn', at: [ORCHARD.x / CS, ORCHARD.y / CS], priority: 0 },
    { id: 'west', kind: 'spawn', at: [WEST_FIELD.x / CS, WEST_FIELD.y / CS], priority: 0 },
  ],
  groups: [],
};

// ---------- Cover (world units) ----------

const cover = (id: string, material: CoverMaterial, x: number, y: number, w: number, h: number) =>
  ({ id: `bre-${id}`, material, rect: { x, y, w, h } }) satisfies CoverDef;

/** Sandbags round whoever is dug in on a tile, open at the back (up). */
const nest = (id: string, col: number, row: number): CoverDef[] => {
  const { x, y } = at(col, row);
  return [
    cover(`${id}-front`, 'sandbags', x - 60, y + 28, 120, 24),
    cover(`${id}-left`, 'sandbags', x - 82, y - 26, 22, 78),
    cover(`${id}-right`, 'sandbags', x + 60, y - 26, 22, 78),
  ];
};

/** The farm's stone wall along the lane. */
const wall = (id: string, col: number, tiles: number) =>
  Array.from({ length: tiles / 3 }, (_, i) =>
    cover(`wall-${id}-${i + 1}`, 'halfWall', (col + i * 3) * CS, 19 * CS, 3 * CS, 24),
  );

const NESTS = { south: [52, 34], north: [50, 57], manor: [38, 24], front: [18, 41] } as const;

// ---------- The guns ----------

const [north, east, south] = [Math.PI / 2, Math.PI, -Math.PI / 2];

/** In the order you reach them. */
const HOWITZERS = [
  { x: 27.2 * CS, y: 60.5 * CS, facing: east },
  { x: 30.2 * CS, y: 52.5 * CS, facing: east },
  { x: 27.2 * CS, y: 44.5 * CS, facing: east },
  { x: 20.5 * CS, y: 32.2 * CS, facing: north },
].map(({ x, y, facing }, i): ObjectiveDef => ({
  id: `bre-howitzer-${i + 1}`,
  position: { x, y },
  radius: meters(0.8),
  maxHp: 240, // TUNE: two grenades, or ten rifle hits
  prop: 'howitzer',
  facing,
  salvo: i,
}));

// ---------- The garrison ----------

/** Squad members by tile. */
const squad = (
  id: string,
  members: [role: RoleId, col: number, row: number, facing?: number][],
  extra: Partial<SquadDef> = {},
): SquadDef => ({
  id: `bre-sq-${id}`,
  members: members.map(([role, col, row, facing]) => ({
    role,
    position: at(col, row),
    facing: facing ?? north,
  })),
  order: { kind: 'guard' },
  ...extra,
});

/** The open field behind the guns. */
const FIELD = { x: 33 * CS, y: 28 * CS, w: 22 * CS, h: 39 * CS };

const base = scenarioContent(BRECOURT_DOC, 'brecourt', 'map.brecourt.name');

export const MISSION_BRECOURT: MapDef = {
  ...base,
  rev: 1,
  roles: US_AIRBORNE,
  cover: [
    ...(base.cover ?? []),
    ...Object.entries(NESTS).flatMap(([id, [c, r]]) => nest(`mg-${id}`, c, r)),
    ...wall('left', 30, 9),
    ...wall('right', 44, 12),
    // Ammunition by the guns, and a few things to run to on the way.
    cover('ammo-1', 'crate', 31 * CS, 62 * CS, 56, 56),
    cover('ammo-2', 'crate', 34 * CS, 52 * CS, 56, 56),
    cover('ammo-3', 'crate', 31 * CS, 42 * CS, 56, 56),
    cover('ammo-4', 'crate', 23 * CS, 32 * CS, 56, 56),
    cover('field-1', 'sandbags', 37 * CS, 47 * CS, 130, 24),
    cover('field-2', 'halfWall', 42 * CS, 62 * CS, 130, 24),
    cover('field-3', 'crate', 44 * CS, 43 * CS, 56, 56),
    cover('field-4', 'halfWall', 17 * CS, 46 * CS, 130, 24),
    cover('orchard-1', 'halfWall', 39 * CS, 77 * CS, 150, 24),
  ],
  objectives: HOWITZERS,
  spawnPoints: [
    {
      id: 'orchard',
      nameKey: 'spawn.brecourt.orchard',
      position: ORCHARD,
      facing: south,
      kind: 'initial',
      arrival: { kind: 'parachute', width: meters(6) }, // TUNE
    },
    {
      id: 'west',
      nameKey: 'spawn.brecourt.west',
      position: WEST_FIELD,
      facing: east,
      kind: 'initial',
      arrival: { kind: 'parachute', width: meters(5) }, // TUNE
    },
    {
      // More men came up as the fight went on.
      id: 'dog',
      nameKey: 'spawn.brecourt.dog',
      position: at(30, 69),
      facing: south,
      kind: 'capture',
      capturePointId: 'cp-first-gun',
      arrival: { kind: 'run', path: [at(36, 110), at(34, 88), at(31, 72)] },
    },
  ],
  capturePoints: [
    { id: 'cp-first-gun', nameKey: 'capture.brecourt.firstGun', position: at(34, 60) },
  ],
  triggers: [
    {
      // Halfway along the trench, the manor wakes up.
      id: 'bre-manor-alarm',
      when: { destroyed: ['bre-howitzer-2'] },
      reinforce: 'bre-sq-reserve',
    },
  ],
  squads: [
    squad(
      'patrol',
      [
        ['rifleman', 24, 73],
        ['rifleman', 25, 74],
      ],
      {
        order: { kind: 'patrol', route: [at(24, 73), at(36, 73), at(47, 73)] },
      },
    ),
    // The crews, each by its gun.
    squad(
      'gun-1',
      [
        ['rifleman', 29, 58],
        ['smg', 29, 63],
        ['rifleman', 31, 60],
      ],
      {
        capturePointId: 'cp-first-gun',
      },
    ),
    squad('gun-2', [
      ['rifleman', 32, 50],
      ['grenadier', 32, 55],
      ['rifleman', 30, 56],
    ]),
    squad('gun-3', [
      ['rifleman', 29, 41],
      ['smg', 29, 46],
      ['rifleman', 31, 48],
    ]),
    squad('gun-4', [
      ['rifleman', 24, 30],
      ['smg', 28, 30],
      ['rifleman', 32, 34],
    ]),
    // Machine guns at their backs: they rake the field while anyone is on it.
    squad(
      'mg-field',
      [
        ['gunner', ...NESTS.south, east],
        ['gunner', ...NESTS.north, north],
      ],
      {
        hold: true,
        fireZone: FIELD,
      },
    ),
    squad('mg-manor', [['gunner', ...NESTS.manor]], { hold: true, fireZone: FIELD }),
    // The fourth keeps anyone from strolling up in front of the guns.
    squad('mg-front', [['gunner', ...NESTS.front]], { hold: true }),
    squad('front', [
      ['rifleman', 21, 55],
      ['rifleman', 16, 49],
    ]),
    squad('manor', [
      ['rifleman', 41, 16],
      ['sniper', 46, 18],
    ]),
    squad(
      'reserve',
      [
        ['rifleman', 40, 5],
        ['smg', 42, 5],
        ['rifleman', 44, 5],
        ['grenadier', 46, 5],
      ],
      {
        reserve: true,
        order: { kind: 'advance', route: [at(35, 7), at(34, 16), at(42, 21), at(36, 36)] },
      },
    ),
  ],
};
