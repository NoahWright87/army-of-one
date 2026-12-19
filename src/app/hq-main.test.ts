import { describe, expect, it } from 'vitest';
import { HQ_AREAS, HQ_BOARD } from '../content/hq-areas';
import { areaAt, areaMap, areaUrl, boardScale, flightTarget } from './hq-main';

describe('HQ overview', () => {
  it('areas sit on the board without overlapping', () => {
    for (const a of HQ_AREAS) {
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
      const centre = areaAt(a.rect.x + a.rect.w / 2, a.rect.y + a.rect.h / 2);
      expect(centre?.id).toBe(a.id);
    }
  });

  it("each map area's flight lands on its map's origin at the board scale", () => {
    const k = boardScale(800, 600);
    for (const a of HQ_AREAS) {
      const t = flightTarget(a, k);
      const at = a.rect;
      expect(t!.originX).toBeCloseTo(at.x * k);
      expect(t!.originY).toBeCloseTo(at.y * k);
      expect(t!.worldPerPx).toBeCloseTo(1 / k);
      // The camera aims inside the area.
      expect(t!.estimateX / k).toBeGreaterThanOrEqual(a.rect.x);
      expect(t!.estimateX / k).toBeLessThanOrEqual(a.rect.x + a.rect.w);
      expect(t!.estimateY / k).toBeGreaterThanOrEqual(a.rect.y);
      expect(t!.estimateY / k).toBeLessThanOrEqual(a.rect.y + a.rect.h);
    }
  });

  it("each area's map fills its slot exactly", () => {
    for (const a of HQ_AREAS) {
      const m = areaMap(a);
      expect([m.width, m.height], a.id).toEqual([a.rect.w, a.rect.h]);
    }
  });

  it('area links keep dev, drop the rest, and mark framed pages', () => {
    const range = HQ_AREAS.find((a) => a.id === 'lab')!;
    const u = new URL(areaUrl(range, 'http://x/p/?dev=1&mission=m#replay=z', true));
    expect(u.pathname).toBe('/p/');
    expect(u.searchParams.get('dev')).toBe('1');
    expect(u.searchParams.get('scene')).toBe('hub');
    expect(u.searchParams.get('area')).toBe('lab');
    expect(u.searchParams.get('from')).toBe('hq');
    expect(u.searchParams.has('mission')).toBe(false);
    expect(u.hash).toBe('');
  });
});
