import { heightLetter } from '../../sim/world/height-map';
import { borderWalls, type MapDef } from '../../sim/world/map';

/**
 * "Elevation" ([Q94]): what painted heights look like on every kind of ground. Hidden:
 * `?mission=elevation&go=1`. No enemies, and heights do nothing yet: walk about and see whether you
 * can tell what's high. Shoot the bunker on the peak to win.
 *
 *   tiles x: 0        9 10       19
 *      2 ┌────────────────────────┐
 *        │  the peak, 0 to +3     │  snow on top; cliffs on its west side
 *     12 │────────────────────────│
 *        │ trench  │R│ valley     │  the valley is sand, down to -1
 *        │ the pit │O│ 0 to -1    │  the pit is dirt: -1 behind a cliff, -2 in the middle
 *     22 │─────────│A│────────────│
 *        │ hill    │D│ mesa       │  grass, 0 to +1.5; sand, +1 and +2 with cliffs and a ramp
 *     29 └────────  spawn  ───────┘
 */
const CELL = 64;
const COLS = 20;
const ROWS = 32;

/** How many tiles in from the edge of this area (its edge tiles are 1; outside is 0). */
const inside = (c: number, r: number, c0: number, r0: number, c1: number, r1: number) =>
  Math.max(0, Math.min(c - c0, c1 - c, r - r0, r1 - r) + 1);

function heightOf(c: number, r: number): number {
  const hill = inside(c, r, 1, 22, 8, 28);
  if (hill) return Math.min(1.5, hill / 2);
  if (inside(c, r, 14, 22, 17, 24)) return 2;
  if (inside(c, r, 13, 22, 18, 27)) return 1;
  if (r === 25 && c === 12) return 0.5; // the ramp up the mesa
  if (inside(c, r, 3, 17, 5, 18)) return -2;
  if (r === 17 && c === 6) return -1.5; // the ramps down into the pit
  if (inside(c, r, 1, 15, 7, 20)) return r === 17 && c === 7 ? -0.5 : -1;
  const valley = inside(c, r, 12, 14, 18, 20);
  if (valley) return -Math.min(1, valley / 2);
  const peak = Math.min(c - 3, 18 - c, r - 1, 12 - r) + 1; // steep only where it's cut off
  if (c >= 6 && peak > 0) return Math.min(3, peak / 2);
  return 0;
}

function groundOf(c: number, r: number): string {
  if (heightOf(c, r) >= 2.5) return 'N';
  if ((c === 9 || c === 10) && r > 8) return 'R';
  if (c <= 7 && c >= 1 && r >= 15 && r <= 20) return 'D';
  if (c >= 12 && r >= 13 && r <= 28) return 'S';
  if (r === 13 && c >= 2 && c <= 6) return 'T';
  return 'G';
}

const paint = (at: (c: number, r: number) => string) =>
  Array.from({ length: ROWS }, (_, r) => Array.from({ length: COLS }, (_, c) => at(c, r)).join(''));
const tile = (c: number, r: number) => ({ x: (c + 0.5) * CELL, y: (r + 0.5) * CELL });
const W = COLS * CELL;
const H = ROWS * CELL;

export const ELEVATION_LOOK: MapDef = {
  id: 'elevation',
  nameKey: 'map.elevation.name',
  width: W,
  height: H,
  rev: 1,
  economy: { startMoney: 5000 }, // TUNE: enough to try everything
  ground: { cellSize: CELL, rows: paint(groundOf) },
  heights: { cellSize: CELL, rows: paint((c, r) => heightLetter(heightOf(c, r))) },
  walls: borderWalls(W, H, 40),
  water: [],
  objectives: [{ id: 'el-bunker', position: tile(11, 6), radius: 40, maxHp: 300 }],
  spawnPoints: [
    {
      id: 'el-start',
      nameKey: 'spawn.elevation.start',
      position: { x: W / 2, y: 30 * CELL },
      facing: -Math.PI / 2,
      kind: 'initial',
    },
  ],
};
