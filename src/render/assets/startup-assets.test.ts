import { describe, expect, it } from 'vitest';
import { MISSION_03 } from '../../content/maps/mission-03';
import { missingStartupImages, RUBBLE_IMAGES, startupImages, retryUrl } from './startup-assets';

describe('visual startup requirements', () => {
  it('loads shadows and defers optional art', () => {
    const keys = startupImages();
    expect(keys).toContain('mini_shadow_infantry');
    expect(keys).not.toContain('mini_atlas');
    expect(keys.some((key) => key.startsWith('ui_'))).toBe(false);
    expect(RUBBLE_IMAGES).toContain('rubble_metal');
    expect(keys).not.toContain('rubble_metal');
  });

  it('includes map props from scenery, cover, objectives, and prop pictures', () => {
    const rect = { x: 0, y: 0, w: 10, h: 10 };
    const keys = startupImages({
      ...MISSION_03,
      scenery: [{ image: 'prop_armchair', rect }],
      cover: [{ id: 'cover', material: 'furniture', prop: 'bed', rect }],
      objectives: [{ id: 'target', position: { x: 0, y: 0 }, prop: 'desk' }],
      props: [{ prop: 'sofa', rect, facing: 0 }],
    });
    expect(keys).toEqual(
      expect.arrayContaining([
        'prop_armchair',
        'prop_bed',
        'prop_desk',
        'prop_sofa',
        'prop_tree_canopy',
      ]),
    );
    expect(keys).not.toContain('prop_fridge');
    expect(startupImages()).toContain('prop_fridge');
  });

  it('reports requested textures missing from the cache', () => {
    expect(missingStartupImages(['terrain_grass'], () => false)).toEqual(['terrain_grass']);
    expect(missingStartupImages(['terrain_grass'], () => true)).toEqual([]);
  });
});

describe('retrying a failed image', () => {
  it('asks a new address each time, and leaves inlined images alone', () => {
    expect(retryUrl('/a/wall.png', 1)).toBe('/a/wall.png?retry=1');
    expect(retryUrl('/a/wall.png?v=2', 3)).toBe('/a/wall.png?v=2&retry=3');
    expect(retryUrl('data:image/png;base64,AA', 1)).toBe('data:image/png;base64,AA');
  });
});
