import { BLOCK_VERSION, type BlockDef, type BlockItem } from '../../gen/block';
import { floorPlanItems } from '../../gen/floorplan';
import { scenarioContent } from '../../gen/scenario';
import type { MapDef } from '../../sim/world/map';
import { HOUSE_A, HOUSE_B, HOUSE_C } from '../floorplans';

/**
 * "Suburb": house-to-house fighting through real floor plans, a proof of concept. Hidden:
 * `?mission=suburb&go=1`. Straight north: across the street, through (or between) houses A and B,
 * over the back yards into house C, and take its living room. All sizes in tiles (4 ft each).
 *
 *    0 │  driveway                         │
 *    3 │ ┌─────── house C ───────┬garage─┐ │  the flag is in its family room
 *   18 │ └───────────────────────┴───────┘ │
 *   20 │ ┄┄┄┄ fence ┄┄┄   ┄┄┄┄ fence ┄┄┄┄┄ │  back yards
 *   23 │  ┌ house A ┐        ┌ house B ┐   │  capture B's living room → forward spawn
 *   38 │  └─ porch ─┘        └─ porch ─┘   │
 *   42 │ ═══════════ street ══════════════ │
 *   47 │     spawn      spawn     spawn    │
 */
const COLS = 28;
const ROWS = 49;
const AT = {
  c: [2.5, 3.5],
  a: [2.5, 25.5],
  b: [14.5, 22.5],
} as const satisfies Record<string, [number, number]>;

const ground = Array.from({ length: ROWS }, (_, y) =>
  Array.from({ length: COLS }, (_, x) => {
    if (y >= 41 && y <= 43) return 'R'; // the street
    if (y === 40 || y === 44) return 'C'; // sidewalks
    if (y <= 10 && x >= 19 && x <= 24) return 'C'; // house C's driveway
    if (y >= 32 && y < 40 && x >= 12 && x <= 14) return 'C'; // house B's driveway
    return 'G';
  }).join(''),
);

/** Floors: every tile a roof reaches well into is concrete, so no lawn shows indoors. */
function pave(rows: string[], items: readonly BlockItem[]): string[] {
  const roofs = items.flatMap((i) => (i.kind === 'roof' ? [i.rect] : []));
  const overlap = (a: number, len: number, cell: number) =>
    Math.min(a + len, cell + 1) - Math.max(a, cell);
  const indoors = (x: number, y: number) =>
    roofs.some(([rx, ry, w, h]) => overlap(rx, w, x) > 0.2 && overlap(ry, h, y) > 0.2);
  return rows.map((row, y) => [...row].map((c, x) => (indoors(x, y) ? 'C' : c)).join(''));
}

const fence = (id: string, x: number, y: number, w: number, h: number): BlockItem => ({
  id,
  kind: 'cover',
  material: 'fence',
  rect: [x, y, w, h],
  priority: 0,
});
const bush = (id: string, x: number, y: number, w: number, h: number): BlockItem => ({
  id,
  kind: 'bush',
  rect: [x, y, w, h],
  priority: 0,
});
const rally = (group: string, n: number, at: [number, number]): BlockItem => ({
  id: `${group}-rally-${n}`,
  kind: 'rally',
  group,
  at,
  priority: 0,
});

const houses = [
  ...floorPlanItems(HOUSE_A, [...AT.a]),
  ...floorPlanItems(HOUSE_B, [...AT.b]),
  ...floorPlanItems(HOUSE_C, [...AT.c]),
];

/** The same document the map editor uses, so it can be opened there. */
export const SUBURB_DOC: BlockDef = {
  v: BLOCK_VERSION,
  id: 'suburb',
  name: 'Suburb',
  kind: 'scenario',
  ground: pave(ground, houses),
  items: [
    ...houses,
    fence('yard-fence-1', 1, 20, 9, 0.2),
    fence('yard-fence-2', 13, 20, 12, 0.2),
    fence('yard-fence-3', 12.8, 21, 0.2, 7),
    bush('hedge-1', 11.2, 36, 0.8, 3),
    bush('hedge-2', 1, 23, 2, 1),
    bush('hedge-3', 5, 18.4, 5, 0.8),
    bush('hedge-4', 25.6, 34, 1.2, 4),
    { id: 'west', kind: 'spawn', at: [6, 47], priority: 0 },
    { id: 'centre', kind: 'spawn', at: [13, 47], priority: 0 },
    { id: 'east', kind: 'spawn', at: [21, 47], priority: 0 },
    { id: 'cp-house-b', kind: 'capture', at: [20.3, 29], priority: 0 },
    { id: 'flag', kind: 'objective', at: [8.5, 9.8], priority: 0 },
    rally('sq-a', 1, [5.6, 34]),
    rally('sq-a', 2, [6, 30.6]),
    rally('sq-a', 3, [9, 35.5]),
    rally('sq-b', 1, [20.3, 27]),
    rally('sq-b', 2, [20.6, 32.5]),
    rally('sq-b', 3, [17, 36]),
    rally('sq-yard', 1, [11.5, 22]),
    rally('sq-yard', 2, [22, 19]),
    rally('sq-c', 1, [7.2, 9]),
    rally('sq-c', 2, [13.5, 10.5]),
    rally('sq-c', 3, [17.4, 12.6]),
  ],
  // TUNE: about as many as Compound has per building.
  groups: [
    { id: 'sq-a', units: squad('rifleman', 'smg', 'shotgun', 'rifleman') },
    { id: 'sq-b', units: squad('rifleman', 'smg', 'gunner', 'rifleman') },
    { id: 'sq-yard', units: squad('rifleman', 'rifleman', 'grenadier') },
    { id: 'sq-c', units: squad('rifleman', 'smg', 'shotgun', 'gunner', 'rifleman') },
  ],
};

function squad(...roles: ('rifleman' | 'smg' | 'shotgun' | 'gunner' | 'grenadier')[]) {
  return roles.map((role) => ({ role, priority: 0 as const }));
}

export const SUBURB: MapDef = {
  ...scenarioContent(SUBURB_DOC, 'suburb', 'map.suburb.name'),
  rev: 1,
};
