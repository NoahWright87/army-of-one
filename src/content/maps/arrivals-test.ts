import { borderWalls, type MapDef } from '../../sim/world/map';
import { meters } from '../units';

/**
 * "Arrivals" (PHASE25, [D210]-[D215]): a test mission with one spawn point of each arrival kind,
 * side by side, so they can be compared in the live game. Hidden: `?mission=arrivals&go=1`. No
 * enemies; shoot the bunker at the top to win. Plenty of money, so vehicles can be tried too.
 *
 *          x: 0     400     800    1200    1600
 *   y    0 ┌───────────────────────────────┐
 *      300 │             [ bunker ]         │
 *          │                                │
 *     1900 │ sand │       │       │         │
 *     2100 │ ~~~~ │ road  │       │         │
 *     2400 └──B───┴───R───┴───F───┴────P────┘  beach / road / run in / parachute
 */

const W = 1600;
const H = 2400;
const LANE = [200, 600, 1000, 1400] as const; // x of each spawn
const SPAWN_Y = 1960;
const SHORE_Y = 2080; // sand above, sea below (left lane)
const OFF = H + meters(6); // where rides and runners start, off the bottom edge

const CELL = 100;
const rows = Array.from({ length: H / CELL }, (_, r) => {
  const y = r * CELL + CELL / 2;
  return Array.from({ length: W / CELL }, (_, c) => {
    const x = c * CELL + CELL / 2;
    if (x < 400 && y > SHORE_Y) return 'W';
    if (x < 400 && y > 1800) return 'S';
    if (Math.abs(x - LANE[1]) < 100 && y > 1500) return 'R';
    return 'G';
  }).join('');
});

export const ARRIVALS_TEST: MapDef = {
  id: 'arrivals',
  nameKey: 'map.arrivals.name',
  width: W,
  height: H,
  rev: 1,
  ground: { cellSize: CELL, rows },
  economy: { startMoney: 5000 }, // TUNE: enough to try every vehicle
  walls: borderWalls(W, H, 40),
  water: [{ x: 40, y: SHORE_Y, w: 360, h: H - SHORE_Y - 40 }],
  spawnPoints: [
    {
      id: 'arr-beach',
      nameKey: 'spawn.arrivals.beach',
      position: { x: LANE[0], y: SPAWN_Y },
      facing: -Math.PI / 2,
      kind: 'initial',
      arrival: {
        kind: 'beach',
        path: [
          { x: LANE[0], y: OFF },
          { x: LANE[0], y: SHORE_Y + 20 },
        ],
        width: meters(4),
      },
    },
    {
      id: 'arr-road',
      nameKey: 'spawn.arrivals.road',
      position: { x: LANE[1], y: SPAWN_Y },
      facing: -Math.PI / 2,
      kind: 'initial',
      arrival: {
        kind: 'road',
        path: [
          { x: LANE[1], y: OFF },
          { x: LANE[1], y: SPAWN_Y + meters(3) },
        ],
        width: meters(3),
      },
    },
    {
      id: 'arr-run',
      nameKey: 'spawn.arrivals.run',
      position: { x: LANE[2], y: SPAWN_Y },
      facing: -Math.PI / 2,
      kind: 'initial',
      arrival: {
        kind: 'run',
        path: [
          { x: LANE[2], y: OFF },
          { x: LANE[2], y: SPAWN_Y + meters(2) },
        ],
        width: meters(4),
      },
    },
    {
      id: 'arr-para',
      nameKey: 'spawn.arrivals.parachute',
      position: { x: LANE[3], y: SPAWN_Y },
      facing: -Math.PI / 2,
      kind: 'initial',
      arrival: { kind: 'parachute', width: meters(3) },
    },
  ],
  objectives: [{ id: 'arr-bunker', position: { x: W / 2, y: 300 }, radius: 64, maxHp: 300 }],
};
