import { describe, expect, it } from 'vitest';
import { CAMPAIGNS, SKIRMISHES } from '../../content/campaigns';
import { BLOCK_TUNING } from '../../content/tuning';
import { campaignBoard, countryTile, fitBox, groundAt, soloBoard } from './board';

describe('campaign board', () => {
  it('lays the missions side by side, all on screen', () => {
    for (const c of CAMPAIGNS) {
      const { patches, view } = campaignBoard(c);
      patches.forEach((a, i) => {
        expect(a.x >= view.x && a.y >= view.y).toBe(true);
        expect(a.x + a.w <= view.x + view.w && a.y + a.h <= view.y + view.h).toBe(true);
        for (const b of patches.slice(i + 1))
          expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y).toBe(
            true,
          );
      });
    }
  });

  it('carries roads, rivers and sea on across the edge of every mission', () => {
    const boards = [...CAMPAIGNS.map(campaignBoard), ...SKIRMISHES.map(soloBoard)];
    for (const board of boards)
      for (const p of board.patches)
        for (let y = Math.ceil(p.y); y < Math.floor(p.y + p.h); y++) {
          const at = (y + 0.5 - p.y) * BLOCK_TUNING.cellSize;
          expect(countryTile(board, Math.floor(p.x) - 1, y)).toBe(groundAt(p.map, 32, at));
        }
  });

  it('joins the strokes up with the missions they leave', () => {
    for (const c of CAMPAIGNS) {
      const board = campaignBoard(c);
      for (const s of c.strokes)
        for (const [x, y] of [s.path[0]!, s.path[s.path.length - 1]!])
          for (const p of board.patches) {
            if (y < p.y || y > p.y + p.h || (x !== p.x && x !== p.x + p.w)) continue;
            const inside = x === p.x ? 32 : p.map.width - 32;
            expect(groundAt(p.map, inside, (y - p.y) * BLOCK_TUNING.cellSize), `${x},${y}`).toBe(
              s.ground,
            );
          }
    }
  });

  it('fills a screen of any shape without losing part of the map', () => {
    const box = { x: 10, y: 20, w: 100, h: 50 };
    for (const aspect of [0.5, 2, 3]) {
      const f = fitBox(box, aspect);
      expect(f.w / f.h).toBeCloseTo(aspect);
      expect(f.x).toBeLessThanOrEqual(box.x);
      expect(f.y).toBeLessThanOrEqual(box.y);
      expect(f.x + f.w).toBeGreaterThanOrEqual(box.x + box.w);
      expect(f.y + f.h).toBeGreaterThanOrEqual(box.y + box.h);
    }
  });
});
