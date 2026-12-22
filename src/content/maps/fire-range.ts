import { borderWalls, type MapDef } from '../../sim/world/map';

/**
 * "Fire range" (PHASE26, [D222]-[D226]): a test mission to play with fire. Hidden:
 * `?mission=fire-range&go=1`. Lanes of different ground side by side (watch how far a Molotov's
 * fire creeps in each), a hedge with two foes in it (their backs turned), crates, sandbags, a halfWall and a row of oil
 * drums beside a gun nest. Burn or shoot the bunker at the top to win.
 *
 *          x: 0     400     800    1200    1600
 *      200 │             [ bunker ]         │
 *      420 │   foes      sandbags    foes   │
 *      640 │      drums drums (gun nest)    │
 *      900 │ ▒▒▒▒▒▒▒▒▒ hedge + foes ▒▒▒▒▒▒▒ │
 *     1150 │ crates   sandbags   halfWall   │
 *     1500 │ road  │ grass │ dry   │ sand   │
 *     1800 └────────── spawn ───────────────┘
 */
const W = 1600;
const H = 1900;
const CELL = 100;
const LANES = ['R', 'G', 'H', 'S'] as const;

const rows = Array.from({ length: H / CELL }, (_, r) =>
  Array.from({ length: W / CELL }, (_, c) =>
    r >= 12 && r < 17 ? LANES[Math.floor(c / 4)]! : 'G',
  ).join(''),
);

export const FIRE_RANGE: MapDef = {
  id: 'fire-range',
  nameKey: 'map.fireRange.name',
  width: W,
  height: H,
  rev: 1,
  ground: { cellSize: CELL, rows },
  economy: { startMoney: 5000 }, // TUNE: enough to try everything
  walls: borderWalls(W, H, 40),
  water: [],
  concealment: [
    { id: 'fr-hedge', kind: 'bush', rect: { x: 300, y: 860, w: 1000, h: 110 } },
    { id: 'fr-tuft', kind: 'bush', rect: { x: 560, y: 1330, w: 130, h: 100 } },
  ],
  cover: [
    { id: 'fr-crate-1', material: 'crate', rect: { x: 180, y: 1120, w: 50, h: 50 } },
    { id: 'fr-crate-2', material: 'crate', rect: { x: 234, y: 1120, w: 50, h: 50 } },
    { id: 'fr-crate-3', material: 'crate', rect: { x: 207, y: 1066, w: 50, h: 50 } },
    { id: 'fr-bags', material: 'sandbags', rect: { x: 700, y: 1130, w: 200, h: 22 } },
    { id: 'fr-half', material: 'halfWall', rect: { x: 1220, y: 1130, w: 200, h: 18 } },
    ...[0, 1, 2, 3].map((i) => ({
      id: `fr-drum-${i + 1}`,
      material: 'drum' as const,
      rect: { x: 690 + i * 62, y: 660, w: 30, h: 30 },
    })),
    { id: 'fr-nest', material: 'sandbags', rect: { x: 690, y: 440, w: 220, h: 22 } },
  ],
  squads: [
    {
      id: 'fr-sq-hedge',
      members: [480, 1120].map((x) => ({ position: { x, y: 915 }, facing: -Math.PI / 2 })),
      order: { kind: 'guard' },
      hold: true,
    },
    {
      id: 'fr-sq-nest',
      members: [
        { role: 'gunner', position: { x: 760, y: 600 }, facing: Math.PI / 2 },
        { position: { x: 850, y: 600 }, facing: Math.PI / 2 },
      ],
      order: { kind: 'guard' },
      hold: true,
    },
  ],
  spawnPoints: [
    {
      id: 'fr-start',
      nameKey: 'spawn.fireRange.start',
      position: { x: 800, y: 1770 },
      facing: -Math.PI / 2,
      kind: 'initial',
    },
  ],
  objectives: [{ id: 'fr-bunker', position: { x: W / 2, y: 240 }, radius: 64, maxHp: 300 }],
};
