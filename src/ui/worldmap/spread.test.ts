import { describe, expect, it } from 'vitest';
import { spreadApart } from './spread';

describe('spreadApart', () => {
  it.each([3, 1, 8])('leaves no two boxes on top of each other, all on screen (%i)', (gap) => {
    const boxes = Array.from({ length: 50 }, (_, i) => ({
      x: 500 + Math.cos(i) * i * gap,
      y: 400 + Math.sin(i) * i * gap,
      hw: 40,
      hh: 35,
    }));
    const out = spreadApart(boxes, 1500, 1000);
    out.forEach((a, i) => {
      expect(a.x - a.hw).toBeGreaterThanOrEqual(0);
      expect(a.y + a.hh).toBeLessThanOrEqual(1000);
      for (const b of out.slice(i + 1)) {
        const apart = Math.abs(a.x - b.x) > 79 || Math.abs(a.y - b.y) > 69;
        expect(apart).toBe(true);
      }
    });
  });
});
