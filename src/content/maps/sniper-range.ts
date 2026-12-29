import { borderWalls, type MapDef } from '../../sim/world/map';

/**
 * "Sniper range" ([D292]-[D295]): a test mission for long shots and high ground. Hidden:
 * `?mission=sniper-range&go=1`. You start behind a hill. Four foes look your way: one behind
 * sandbags, one in a trench, one behind a hedge, and one with a machine gun at the back, which only
 * reaches you, or you it, from up there. Kill them all to win.
 *
 *          x: 0    300    600    900   1200
 *      420 │          gun nest             │
 *      760 │ sandbags  trench   hedge      │
 *     1420 │        ( the hill )           │
 *     1800 └─────────  spawn ──────────────┘
 */
const W = 1200;
const H = 1950;
const facing = Math.PI / 2;

export const SNIPER_RANGE: MapDef = {
  id: 'sniper-range',
  nameKey: 'map.sniperRange.name',
  width: W,
  height: H,
  rev: 1,
  economy: { startMoney: 5000 }, // TUNE: enough to try everything
  walls: borderWalls(W, H, 40),
  water: [],
  hills: [{ rect: { x: 330, y: 1400, w: 540, h: 330 } }],
  concealment: [
    { id: 'sr-trench', kind: 'trench', rect: { x: 520, y: 720, w: 160, h: 80 } },
    { id: 'sr-hedge', kind: 'bush', rect: { x: 850, y: 790, w: 200, h: 80 } },
  ],
  cover: [
    { id: 'sr-bags', material: 'sandbags', rect: { x: 170, y: 800, w: 160, h: 22 } },
    { id: 'sr-nest', material: 'sandbags', rect: { x: 520, y: 460, w: 160, h: 22 } },
  ],
  squads: [
    {
      id: 'sr-sq-front',
      members: [
        { position: { x: 250, y: 772 }, facing },
        { position: { x: 600, y: 760 }, facing },
        { position: { x: 950, y: 760 }, facing },
      ],
      order: { kind: 'guard' },
      hold: true,
    },
    {
      id: 'sr-sq-nest',
      members: [{ role: 'gunner', position: { x: 600, y: 432 }, facing }],
      order: { kind: 'guard' },
      hold: true,
    },
  ],
  winByKillAll: true,
  spawnPoints: [
    {
      id: 'sr-start',
      nameKey: 'spawn.sniperRange.start',
      position: { x: 600, y: 1830 },
      facing: -Math.PI / 2,
      kind: 'initial',
    },
  ],
};
