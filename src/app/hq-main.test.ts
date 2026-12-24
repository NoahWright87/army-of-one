import { describe, expect, it } from 'vitest';
import { HQ_DOCS, type HqDocId } from '../content/hq';
import { HQ_AREAS, HQ_BOARD, hqArrival, hqWalkTarget } from '../content/hq-areas';
import { spawnBlocked } from '../gen/block';
import { areaAt, areaMap, boardScale, flightTarget } from './hq-main';
import { areaUrl, hqAreaUrl } from './hq-url';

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

  it('the base fills its board: no gaps between the maps', () => {
    const covered = HQ_AREAS.reduce((n, a) => n + a.rect.w * a.rect.h, 0);
    // Basic training is a few units shorter than the column beside it.
    expect(covered / (HQ_BOARD.w * HQ_BOARD.h)).toBeGreaterThan(0.995);
  });

  it('every road entrance leads to a neighbour, and you arrive on open ground', () => {
    const crossings: string[] = [];
    for (const from of HQ_AREAS) {
      if (!(from.id in HQ_DOCS)) continue;
      const doc = HQ_DOCS[from.id as HqDocId];
      for (const it of doc.items) {
        if (it.kind !== 'entrance') continue;
        const over = hqWalkTarget(from, it.at);
        expect(over, `${from.id} ${it.id}`).not.toBeNull();
        crossings.push(`${from.id}->${over!.area.id}`);
        // The ranges are missions: you arrive at their spawn screen, not on foot.
        if ('mission' in over!.area.query) continue;
        const at = hqArrival(over!.area, over!.board)!;
        const to = HQ_DOCS[over!.area.id as HqDocId];
        const cs = to.cellSize ?? 64;
        expect(spawnBlocked(to, [at.x / cs, at.y / cs]), `${from.id} -> ${over!.area.id}`).toBe(
          false,
        );
      }
    }
    // The middle column joins up, and its roads lead out to both ranges and basic training.
    for (const pair of [
      'command->records',
      'records->command',
      'records->lab',
      'lab->records',
      'lab->vehicles',
      'command->training',
      'records->range',
    ]) {
      expect(crossings).toContain(pair);
    }
  });

  it('walking in says where you arrive', () => {
    const records = HQ_AREAS.find((a) => a.id === 'records')!;
    const u = new URL(
      hqAreaUrl(records, { x: records.rect.x + 96, y: records.rect.y }, 'http://x/'),
    );
    expect(u.searchParams.get('area')).toBe('records');
    const [x, y] = u.searchParams.get('at')!.split(',').map(Number);
    expect(x).toBeLessThan(200);
    expect(y).toBeGreaterThan(50);
  });
});
