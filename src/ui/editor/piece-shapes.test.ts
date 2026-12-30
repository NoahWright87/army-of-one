import { describe, expect, it } from 'vitest';
import { BLOCK_TUNING } from '../../content/tuning';
import {
  lineRect,
  lineThickness,
  pieceShape,
  rethickened,
  scaledStamp,
  stampRect,
  stampScale,
  stampSize,
  withLength,
} from './piece-shapes';

const world = { x: 15, y: 15 };

describe('editor piece shapes', () => {
  it('walls and cover are lines: the drag sets the length, never the thickness', () => {
    const t = lineThickness('cover', 'sandbags');
    // A diagonal-ish drag goes along the axis it moved furthest: 6 tiles across.
    expect(lineRect({ x: 2.3, y: 4.4 }, { x: 7.8, y: 6 }, t, world)).toEqual([2, 4.25, 6, t]);
    // Down a column.
    expect(lineRect({ x: 3.1, y: 1.2 }, { x: 3.4, y: 5.5 }, t, world)).toEqual([2.75, 1, t, 5]);
    // A tap: one tile.
    expect(lineRect({ x: 5.5, y: 5.5 }, { x: 5.5, y: 5.5 }, t, world)).toEqual([5, 5.25, 1, t]);
    // Kept inside the map.
    expect(lineRect({ x: 12, y: 14.9 }, { x: 20, y: 14.9 }, t, world)).toEqual([12, 14.5, 3, t]);
  });

  it('crates are thicker; changing material keeps the centre line and length', () => {
    expect(lineThickness('cover', 'crate')).toBeGreaterThan(lineThickness('cover', 'sandbags'));
    const item = {
      id: 'c',
      priority: 0 as const,
      kind: 'cover' as const,
      material: 'sandbags' as const,
      rect: [2, 4.75, 6, 0.5] as [number, number, number, number],
    };
    expect(rethickened(item, 0.75)).toEqual([2, 4.625, 6, 0.75]);
    expect(withLength(item.rect, 3)).toEqual([2, 4.75, 3, 0.5]);
  });

  it('props and practice targets are stamps at their game size', () => {
    const cs = BLOCK_TUNING.cellSize;
    const flag = stampSize('capture_base', cs);
    expect(flag.w * cs).toBe(110);
    const a = stampRect('capture_base', { x: 7.2, y: 7.4 }, cs, world);
    const b = stampRect('capture_base', { x: 3, y: 9 }, cs, world);
    expect([a[2], a[3]]).toEqual([b[2], b[3]]);
    expect(a[0] + a[2] / 2).toBe(7);
    expect(pieceShape('prop')).toBe('stamp');
    expect(pieceShape('wall')).toBe('line');
    expect(pieceShape('raised')).toBe('area');
  });

  it('stamps scale around their centre, keep their proportions and stay on the map', () => {
    const world = { x: 20, y: 20 };
    const rect = stampRect('target_dummy', { x: 10, y: 10 }, 64, world);
    expect(stampScale('target_dummy', rect, 64)).toBeCloseTo(1);
    const big = scaledStamp('target_dummy', rect, 4, 64, world);
    expect(stampScale('target_dummy', big, 64)).toBeCloseTo(4, 2);
    expect(big[2] / big[3]).toBeCloseTo(rect[2] / rect[3], 2);
    expect(big[0] + big[2] / 2).toBeCloseTo(rect[0] + rect[2] / 2, 2);
    const corner = scaledStamp('target_dummy', [0, 0, rect[2], rect[3]], 3, 64, world);
    expect(corner.slice(0, 2)).toEqual([0, 0]);
  });
});
