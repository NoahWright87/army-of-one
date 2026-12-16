import { describe, expect, it } from 'vitest';
import { INFANTRY_ROLES } from '../content/miniatures';
import { ASSET_MANIFEST, fitPx } from '../content/assets';
import { pilotMiniature, corpsePose } from './pilot-miniatures';

describe('infantry miniature layers', () => {
  it('uses the allied figure for the live soldier and echoes and a separate enemy figure', () => {
    for (const role of INFANTRY_ROLES) {
      expect(pilotMiniature(role)).toBe(`mini_figure_${role}_ally`);
      expect(pilotMiniature(role, 'echo')).toBe(`mini_figure_${role}_ally`);
      expect(pilotMiniature(role, 'enemy')).toBe(`mini_figure_${role}_enemy`);
    }
  });

  it('selects an unarmed fallen figure on death', () => {
    expect(pilotMiniature('shield', 'live', false)).toBe('mini_figure_fallen_ally');
    expect(pilotMiniature('shield', 'echo', false)).toBe('mini_figure_fallen_ally');
    expect(pilotMiniature('shield', 'enemy', false)).toBe('mini_figure_fallen_enemy');
  });

  it('uses the separate vehicle renderer for living and wrecked vehicles', () => {
    for (const role of ['truck', 'tank', 'sidecar'] as const) {
      expect(pilotMiniature(role)).toBeNull();
      expect(pilotMiniature(role, 'enemy', false)).toBeNull();
    }
  });

  it('places a corpse away from the standing position along the lethal hit direction', () => {
    const south = corpsePose(100, 200, Math.PI / 2, 16);
    expect(south.x).toBeCloseTo(100);
    expect(south.y).toBeGreaterThan(216);
    expect(south.facing).toBe(Math.PI / 2);
    const west = corpsePose(100, 200, Math.PI, 16);
    expect(west.x).toBeLessThan(84);
    expect(west.y).toBeCloseTo(200);
  });

  it('loads every chosen layer through the manifest at a shared scale', () => {
    expect(ASSET_MANIFEST.some((a) => a.key === 'mini_shadow_infantry')).toBe(true);
    for (const role of INFANTRY_ROLES) {
      for (const state of ['live', 'echo', 'enemy', 'static', 'interrupted'] as const) {
        for (const alive of [true, false]) {
          const figure = pilotMiniature(role, state, alive)!;
          expect(ASSET_MANIFEST.some((a) => a.key === figure)).toBe(true);
          expect(fitPx(figure)).toBe(100);
        }
      }
    }
  });
});
