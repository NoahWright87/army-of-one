import { describe, expect, it } from 'vitest';
import { HQ_AREAS, HQ_BOARD } from '../content/hq-areas';
import { areaUrl, zoomOnto } from './hq-main';

describe('HQ overview', () => {
  it('areas sit on the board without overlapping', () => {
    for (const a of HQ_AREAS) {
      expect(a.rect.x).toBeGreaterThanOrEqual(0);
      expect(a.rect.y).toBeGreaterThanOrEqual(0);
      expect(a.rect.x + a.rect.w).toBeLessThanOrEqual(HQ_BOARD.w);
      expect(a.rect.y + a.rect.h).toBeLessThanOrEqual(HQ_BOARD.h);
      for (const b of HQ_AREAS) {
        if (a === b) continue;
        const apart =
          a.rect.x + a.rect.w <= b.rect.x ||
          b.rect.x + b.rect.w <= a.rect.x ||
          a.rect.y + a.rect.h <= b.rect.y ||
          b.rect.y + b.rect.h <= a.rect.y;
        expect(apart, `${a.id} / ${b.id}`).toBe(true);
      }
    }
  });

  it('zooming onto an area centres it and fills the screen', () => {
    const fit = { left: 50, top: 100, scale: 0.8 };
    const screen = { w: 1000, h: 700 };
    for (const a of HQ_AREAS) {
      const z = zoomOnto(a.rect, fit, screen);
      const cx = (fit.left + (a.rect.x + a.rect.w / 2) * fit.scale) * z.s + z.x;
      const cy = (fit.top + (a.rect.y + a.rect.h / 2) * fit.scale) * z.s + z.y;
      expect(cx).toBeCloseTo(500);
      expect(cy).toBeCloseTo(350);
      expect(z.s).toBeGreaterThan(1);
    }
  });

  it('area links keep dev and drop everything else', () => {
    const range = HQ_AREAS.find((a) => a.id === 'range')!;
    const u = new URL(areaUrl(range, 'http://x/?dev=1&mission=m#replay=z'));
    expect(u.searchParams.get('dev')).toBe('1');
    expect(u.searchParams.get('scene')).toBe('hub');
    expect(u.searchParams.get('area')).toBe('range');
    expect(u.searchParams.has('mission')).toBe(false);
    expect(u.hash).toBe('');
  });
});
