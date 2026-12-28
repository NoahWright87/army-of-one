import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BRIEFINGS } from '../../content/briefings';
import { CREDITS } from '../../content/credits';
import { MISSIONS } from '../../content/maps';
import { str } from '../../content/strings';
import { BLOCK_TUNING } from '../../content/tuning';
import { fitShape, spreadLabels, swipeTurn } from './briefing-model';

describe('briefing layout', () => {
  it('labels keep apart, stay near their spot and inside the map', () => {
    expect(spreadLabels([50, 200], 20, 300)).toEqual([50, 200]);
    const y = spreadLabels([295, 100, 105, 299], 20, 300);
    const sorted = [...y].sort((a, b) => a - b);
    sorted.forEach((v, i) => i && expect(v - sorted[i - 1]!).toBeGreaterThanOrEqual(20));
    expect(Math.max(...y)).toBeLessThanOrEqual(290);
    expect(y[1]).toBeLessThan(y[2]!);
  });

  it('fits a shape into a box', () => {
    expect(fitShape(0.5, 400, 300)).toEqual({ w: 150, h: 300 });
    expect(fitShape(2, 400, 300)).toEqual({ w: 400, h: 200 });
  });

  it('only a sideways swipe turns the page', () => {
    expect([swipeTurn(-80, 10), swipeTurn(80, 10), swipeTurn(5, 2), swipeTurn(-60, 90)]).toEqual([
      1, -1, 0, 0,
    ]);
  });
});

describe('briefings', () => {
  for (const [id, b] of Object.entries(BRIEFINGS)) {
    it(`${id}: a real mission, short lines, every page has a picture that exists`, () => {
      const map = MISSIONS.find((m) => m.id === id)!;
      expect(map).toBeDefined();
      const cs = BLOCK_TUNING.cellSize;
      for (const page of b.pages) {
        expect(page.lines.length).toBeLessThanOrEqual(3);
        for (const l of page.lines) expect(str(l).split(' ').length).toBeLessThanOrEqual(12);
        expect(page.pictures.length).toBeGreaterThan(0);
        for (const p of page.pictures) {
          if (p.kind !== 'map') {
            expect(existsSync(`assets/briefing/${p.file}`), p.file).toBe(true);
            // Every photo is credited on the picture and in the credits.
            if (p.kind === 'photo') {
              expect(p.credit, p.file).toBeTruthy();
              expect(
                CREDITS.some((c) => c.use.includes(p.file)),
                p.file,
              ).toBe(true);
            }
            continue;
          }
          for (const n of p.notes) {
            expect(n.at[0] * cs).toBeLessThan(map.width);
            expect(n.at[1]).toBeGreaterThan(p.rows[0]);
            expect(n.at[1]).toBeLessThan(p.rows[1]);
          }
        }
      }
    });
  }
});
