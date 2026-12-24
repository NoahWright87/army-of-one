import { describe, expect, it } from 'vitest';
import { DEFAULT_TUNING } from '../../content/tuning';
import { createWorld } from '../../sim/sim';
import { findPath } from '../../sim/world/nav';
import { BLOCK_VERSION, blockToJson, parseBlock, validateBlock, type BlockDef } from '../block';
import { floorPlanItems, type FloorPlan } from '../floorplan';
import { scenarioMap } from '../scenario';

/** Two rooms, 24 × 16 ft: a front door, a door between them, a window. */
const hut = (doors = true): FloorPlan => ({
  id: 'hut',
  name: 'Hut',
  source: 'test',
  walls: [
    { from: [0, 0], to: [24, 0], openings: [['window', 4, 4]] },
    { from: [0, 16], to: [24, 16], openings: doors ? [['door', 4, 3]] : [] },
    { from: [0, 0], to: [0, 16] },
    { from: [24, 0], to: [24, 16] },
    { from: [12, 0], to: [12, 16], openings: [['door', 2, 2.5]] },
  ],
  fixtures: [{ name: 'sofa', rect: [15, 12, 6, 2], material: 'halfWall' }],
  roofs: [[0, 0, 24, 16]],
});

const scenario = (plan: FloorPlan): BlockDef => ({
  v: BLOCK_VERSION,
  id: 'hut-test',
  name: 'Hut test',
  kind: 'scenario',
  ground: Array.from({ length: 12 }, () => 'G'.repeat(12)),
  items: [
    ...floorPlanItems(plan, [3, 3]),
    { id: 'start', kind: 'spawn', at: [6, 10], priority: 0 },
  ],
  groups: [],
});

describe('floor plans', () => {
  it('become a valid scenario the editor can load', () => {
    const doc = scenario(hut());
    expect(validateBlock(doc)).toEqual([]);
    expect(parseBlock(blockToJson(doc)).ok).toBe(true);
  });

  it('soldiers can walk in through the doors, and only through them', () => {
    const inside = { x: 8 * 64, y: 4.5 * 64 }; // the far room
    for (const doors of [true, false]) {
      const map = scenarioMap(scenario(hut(doors)), 'hut-test')!;
      const w = createWorld(map, DEFAULT_TUNING);
      const path = findPath(w, map.spawnPoints[0]!.position, inside);
      const end = path?.at(-1);
      const arrives = !!end && Math.hypot(end.x - inside.x, end.y - inside.y) < 32;
      expect(arrives, `doors: ${doors}`).toBe(doors);
    }
  });

  it('refuses slanted walls and overlapping openings', () => {
    const bad = (wall: FloorPlan['walls'][number]) => () =>
      floorPlanItems({ ...hut(), walls: [wall] });
    expect(bad({ from: [0, 0], to: [5, 5] })).toThrow();
    expect(
      bad({ from: [0, 0], to: [20, 0], openings: [['door', 2, 4], ['window', 4, 4]] }), // prettier-ignore
    ).toThrow();
  });
});
