import { describe, expect, it } from 'vitest';
import { FogGrid, placeGrid, type GridPlace } from './fog-grid';

const PLACE: GridPlace = { cell: 4, cx: 0, cy: 0, cols: 16, rows: 8 };

/** The wanted darkness, as the canvas gives it: alpha per cell. */
function goal(p: GridPlace, dark: (x: number, y: number) => number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(p.cols * p.rows * 4);
  for (let y = 0; y < p.rows; y++)
    for (let x = 0; x < p.cols; x++) out[4 * (y * p.cols + x) + 3] = 255 * dark(x, y);
  return out;
}

describe('the fading fog ([D242])', () => {
  it('starts as it should be, then darkens slowly and lightens quickly', () => {
    const g = new FogGrid();
    g.moveTo(PLACE);
    g.fade(
      goal(PLACE, () => 0),
      0,
      0.1,
      0.5,
    );
    expect(g.darkAt(10, 10)).toBe(0);
    const night = goal(PLACE, () => 1);
    g.fade(night, 0, 0.1, 0.5);
    g.fade(night, 0, 0.1, 0.5);
    expect(g.darkAt(10, 10)).toBeCloseTo(0.2);
    for (let i = 0; i < 10; i++) g.fade(night, 0, 0.1, 0.5);
    expect(g.darkAt(10, 10)).toBe(1);
    g.fade(
      goal(PLACE, () => 0),
      0,
      0.1,
      0.5,
    );
    expect(g.darkAt(10, 10)).toBe(0.5);
  });

  it('softens an edge evenly, both ways', () => {
    const g = new FogGrid();
    g.moveTo(PLACE);
    g.fade(
      goal(PLACE, (x) => (x < 8 ? 0 : 1)),
      2,
      1,
      1,
    );
    const across = [5, 6, 7, 8, 9, 10].map((x) => g.darkAt(x * 4 + 1, 10));
    [0, 0.2, 0.4, 0.6, 0.8, 1].forEach((v, i) => expect(across[i]).toBeCloseTo(v));
    g.reset();
    g.fade(
      goal(PLACE, (_, y) => (y < 4 ? 0 : 1)),
      1,
      1,
      1,
    );
    const down = [2, 3, 4, 5].map((y) => g.darkAt(20, y * 4 + 1));
    [0, 1 / 3, 2 / 3, 1].forEach((v, i) => expect(down[i]).toBeCloseTo(v));
  });

  it('stays put in the world when the camera moves, and new ground is right at once', () => {
    const g = new FogGrid();
    g.moveTo(PLACE);
    g.fade(
      goal(PLACE, (x) => (x === 6 ? 1 : 0)),
      0,
      1,
      1,
    );
    const next = { ...PLACE, cx: 4, cy: 1 };
    g.moveTo(next);
    g.fade(
      goal(next, () => 0.8),
      0,
      0,
      0,
    );
    expect(g.darkAt(6 * 4 + 1, 9)).toBe(1); // the same spot, not faded yet
    expect(g.darkAt(7 * 4 + 1, 9)).toBe(0);
    expect(g.darkAt(18 * 4 + 1, 9)).toBeCloseTo(0.8); // just came on screen
  });

  it('covers the window with a grid that keeps its size while zooming', () => {
    const sizes = new Set<string>();
    for (let z = 1; z < 2; z += 0.01) {
      const w = { x0: -33, y0: 517, x1: -33 + 1600 * z, y1: 517 + 900 * z };
      const g = new FogGrid();
      g.moveTo(placeGrid(w, 256));
      expect(g.covers(w)).toBe(true);
      sizes.add(`${g.place.cols}x${g.place.rows}`);
    }
    expect(sizes.size).toBe(1);
  });
});
