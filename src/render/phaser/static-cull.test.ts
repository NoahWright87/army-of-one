import { describe, expect, it } from 'vitest';
import { CULL_MARGIN, StaticCull } from './static-cull';

const box = (x: number, y: number, w = 100, h = 100) => ({ x0: x, y0: y, x1: x + w, y1: y + h });

describe('StaticCull ([D254])', () => {
  it('draws what the camera is near and nothing else, as it moves', () => {
    const cull = new StaticCull();
    const things = Array.from({ length: 50 }, (_, i) => ({ cameraFilter: 0, at: i * 200 }));
    for (const t of things) cull.add(t, box(t.at, 0));
    for (const x of [0, 100, 900, 4000, 9000, 50]) {
      const view = box(x, 0, 800, 400);
      cull.update(view);
      for (const t of things) {
        const inView = t.at < view.x1 && t.at + 100 > view.x0;
        if (inView) expect(t.cameraFilter).toBe(0);
        if (t.at > view.x1 + 2 * CULL_MARGIN) expect(t.cameraFilter).not.toBe(0);
      }
      expect(cull.shown).toBeLessThan(15);
    }
  });

  it('keeps less again after zooming back in', () => {
    const cull = new StaticCull();
    for (let i = 0; i < 50; i++) cull.add({ cameraFilter: 0 }, box(i * 200, 0));
    cull.update(box(0, 0, 10000, 400));
    expect(cull.shown).toBe(50);
    cull.update(box(0, 0, 800, 400));
    expect(cull.shown).toBeLessThan(15);
  });
});
