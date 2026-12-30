import { describe, expect, it } from 'vitest';
import { keepOnScreen } from './keep-on-screen';

const box = { minX: -100, maxX: 100, minY: -50 };
const gap = 18;
const wide = { width: 1100, height: 700 };
const map = { width: 204, bottom: 260 };
const place = (x: number, y: number, screen = wide, corner: typeof map | null = map) =>
  keepOnScreen({ x, y }, box, gap, screen, corner);

describe('words that never leave the screen', () => {
  it('leaves a line alone that is already readable', () => {
    expect(place(500, 400)).toEqual({ x: 500, y: 400 });
    expect(place(960, 400)).toEqual({ x: 960, y: 400 }); // under the minimap
  });

  it('slides in from every edge', () => {
    expect(place(-900, 400).x + box.minX).toBeGreaterThan(0);
    expect(place(9000, 400).x + box.maxX).toBeLessThan(wide.width);
    expect(place(500, 9000).y).toBeLessThan(wide.height);
    expect(place(500, -900).y - gap + box.minY).toBeGreaterThan(60);
  });

  it('keeps left of the minimap', () => {
    const p = place(960, 220);
    expect(p.x + box.maxX).toBeLessThan(wide.width - map.width);
    expect(p.y).toBe(220);
  });

  it('goes below it on a screen too narrow for both', () => {
    const p = place(300, 100, { width: 375, height: 667 });
    expect(p.x + box.maxX).toBeLessThan(375);
    expect(p.y - gap + box.minY).toBeGreaterThan(map.bottom);
  });

  it('stays under a clock on the HUD', () => {
    const box = { minX: -50, maxX: 50, minY: -20 };
    const screen = { width: 390, height: 660 };
    const top = (hud: number) =>
      keepOnScreen({ x: 200, y: -500 }, box, 10, screen, null, hud).y - 30;
    expect(top(120)).toBeGreaterThan(120);
    expect(top(0)).toBe(top(50));
  });
});
