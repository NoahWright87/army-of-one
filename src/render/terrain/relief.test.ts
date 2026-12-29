import { describe, expect, it } from 'vitest';
import { RELIEF } from '../../content/relief';
import { heightLetter, paintedHeight, type HeightGrid } from '../../sim/world/height-map';
import { reliefPixels } from './relief';

const grid = (...rows: string[]): HeightGrid => ({ cellSize: 60, rows });

describe('painted heights ([Q94])', () => {
  it('go from -2 to +3 in half steps', () => {
    expect([-9, -2, -0.5, 0, 0.5, 3, 9].map(heightLetter).join('')).toBe('dda.166');
  });

  it('half a step is a smooth slope, more is a cliff', () => {
    const slope = grid('.1', '.1');
    expect(paintedHeight(slope, 60, 60)).toBeCloseTo(0.25);
    expect(paintedHeight(slope, 30, 60)).toBe(0);
    const cliff = grid('.2', '.2');
    expect(paintedHeight(cliff, 59, 60)).toBe(0);
    expect(paintedHeight(cliff, 61, 60)).toBe(1);
  });
});

describe('the shading of heights', () => {
  const alpha = (g: HeightGrid, x: number, y: number) => reliefPixels(g, x, y, 1, 1)?.[3] ?? 0;

  it('leaves level ground alone', () => {
    expect(reliefPixels(grid('...', '...'), 0, 0, 20, 20)).toBeNull();
  });

  it('is lighter on high ground and darker on low, even on the side of a hill in the shade', () => {
    const shade = (row: string, x: number, y = 90) => {
      const [r, g, b, a] = reliefPixels(grid(row, row, row), x, y, 1, 1)!;
      return (((r! + g! + b!) / 3 - 90) * a!) / 255; // over mid-tone ground
    };
    const flats = ['dddd', 'bbbb', '2222', '4444', '6666'].map((row) => shade(row, 120));
    expect([...flats].sort((p, q) => p - q)).toEqual(flats);
    expect(shade('3321..', 165)).toBeGreaterThan(0); // falling away from the light, about +0.75
  });

  it('draws the rock at the foot of a cliff, not on top', () => {
    const g = grid('22..', '22..', '22..');
    expect(alpha(g, 120 + RELIEF.pixel, 90)).toBeGreaterThan(230);
    expect(alpha(g, 60, 90)).toBeLessThan(120);
  });
});
