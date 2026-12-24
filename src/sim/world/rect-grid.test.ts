import { describe, expect, it } from 'vitest';
import { createRng, nextFloat } from '../core/rng';
import { rayRectSpan } from './collision';
import { RectGrid } from './rect-grid';
import type { Rect } from './map';

describe('RectGrid ([D254])', () => {
  const rng = createRng(5);
  const rand = (lo: number, hi: number) => lo + nextFloat(rng) * (hi - lo);
  const rects: Rect[] = Array.from({ length: 300 }, (_, i) =>
    i % 3
      ? { x: rand(0, 6000), y: rand(0, 6000), w: rand(4, 40), h: rand(4, 40) }
      : { x: rand(0, 5000), y: rand(0, 5000), w: rand(4, 1000), h: 12 },
  );
  const grid = new RectGrid(rects, (r) => r);

  it('never leaves out a rect a ray meets, and leaves out most others', () => {
    let looked = 0;
    for (let k = 0; k < 2000; k++) {
      const o = { x: rand(-300, 6300), y: rand(-300, 6300) };
      const a = k % 8 === 0 ? (Math.PI / 2) * (k % 4) : rand(0, 7);
      const d = k % 16 === 0 ? { x: 1, y: 0 } : { x: Math.cos(a), y: Math.sin(a) };
      const range = rand(1, 1500);
      const got = grid.along(o, d, range);
      looked += got.length;
      const meets = (r: Rect) => {
        const span = rayRectSpan(o, d, r);
        return !!span && span[0] <= range;
      };
      expect(got.filter(meets)).toEqual(rects.filter(meets));
    }
    expect(looked / 2000).toBeLessThan(40);
  });

  it('finds everything near a place, in order', () => {
    for (let k = 0; k < 2000; k++) {
      const p = { x: rand(-300, 6300), y: rand(-300, 6300) };
      const R = rand(0, 300);
      const touches = (r: Rect) =>
        Math.hypot(
          Math.max(r.x - p.x, 0, p.x - r.x - r.w),
          Math.max(r.y - p.y, 0, p.y - r.y - r.h),
        ) <= R;
      expect(grid.near(p, R).filter(touches)).toEqual(rects.filter(touches));
    }
  });
});
