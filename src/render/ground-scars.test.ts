import { describe, expect, it } from 'vitest';
import type { BlastEvent } from '../sim/events';
import { GroundScarIndex, MAX_VISIBLE_SCARS } from './ground-scars';

const map = { width: 10_000, height: 10_000, water: [] };
const wholeMap = { x: 0, y: 0, width: map.width, height: map.height };

function blast(x: number, y: number, tick: number, mortar = false): BlastEvent {
  return {
    kind: 'grenadeExploded',
    id: 'blast-' + tick,
    by: 's1',
    x,
    y,
    tick,
    radius: mortar ? 80 : 50,
    fragments: [],
    ...(mortar ? { mortar: true as const } : {}),
  };
}

describe('ground scars', () => {
  it('restores the scorch underneath a later crater when scrubbing back', () => {
    const scars = new GroundScarIndex(map);
    scars.add(blast(92, 85, 4));
    scars.add(blast(91, 85, 7)); // repeated scorch in the same cell
    scars.add(blast(90, 82, 12, true));
    const peak = scars.query(5000, wholeMap);
    expect(peak).toMatchObject([{ tick: 12, crater: true }]);
    expect(scars.query(12, wholeMap)).toBe(peak);
    const earlier = scars.query(11.99, wholeMap);
    expect(earlier).toMatchObject([{ tick: 4, crater: false }]);
    expect(scars.query(4, wholeMap)).toBe(earlier);
    expect(scars.query(3.99, wholeMap)).toHaveLength(0);
    expect(scars.query(12, wholeMap)).toEqual(peak);
  });

  it('uses soot on roadway and skips water and solid cells', () => {
    const scars = new GroundScarIndex({
      width: 640,
      height: 128,
      water: [{ x: 512, y: 0, w: 128, h: 128 }],
      ground: { cellSize: 128, rows: ['GRCXG'] },
    });
    for (let col = 0; col < 5; col++) scars.add(blast(col * 128 + 64, 64, 5, true));
    expect(scars.query(5, wholeMap)).toMatchObject([
      { x: 64, crater: true },
      { x: 192, crater: false },
      { x: 320, crater: false },
    ]);
    scars.add({ ...blast(192, 64, 8), crater: true });
    expect(scars.query(8, wholeMap).find((mark) => mark.x === 192)).toMatchObject({ crater: true });
    expect(scars.query(7, wholeMap).find((mark) => mark.x === 192)).toMatchObject({
      crater: false,
    });
  });

  it('bounds the draw count with thousands of impacts and culls to the moving viewport', () => {
    const scars = new GroundScarIndex(map);
    for (let i = 0; i < 8000; i++) {
      scars.add(blast((i % 100) * 64 + 32, Math.floor(i / 100) * 64 + 32, i, true));
    }
    const wide = scars.query(7999, { x: 0, y: 0, width: 6400, height: 5120 });
    expect(wide.length).toBeLessThanOrEqual(MAX_VISIBLE_SCARS);
    expect(wide.length).toBeGreaterThan(20);
    expect(wide.some((scar) => scar.x > 5600 && scar.y > 3900)).toBe(true);
    const nearCamera = scars.query(7999, { x: 3200, y: 2500, width: 220, height: 220 });
    expect(nearCamera.length).toBeGreaterThan(0);
    expect(nearCamera.length).toBeLessThan(MAX_VISIBLE_SCARS);
    expect(nearCamera.every((scar) => scar.x > 3000 && scar.x < 3600)).toBe(true);
    expect(scars.query(7999, { x: 8000, y: 8000, width: 500, height: 500 })).toHaveLength(0);
  });
});
