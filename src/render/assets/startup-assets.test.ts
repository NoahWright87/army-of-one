import { describe, expect, it } from 'vitest';
import { ASSET_MANIFEST } from '../../content/assets';
import { MINIATURE_ATLAS } from '../../content/miniature-atlas';
import { missingStartupImages, STARTUP_IMAGES } from './startup-assets';

describe('visual startup requirements', () => {
  it('loads contact shadows while deferring painted figures and excluding DOM art/audio', () => {
    const keys = new Set(STARTUP_IMAGES.map((a) => a.key));
    expect(keys.has(MINIATURE_ATLAS.key)).toBe(false);
    for (const asset of ASSET_MANIFEST) {
      if (asset.key.startsWith('mini_')) {
        expect(keys.has(asset.key)).toBe(asset.key.startsWith('mini_shadow_'));
      } else {
        expect(keys.has(asset.key)).toBe(asset.kind === 'image' && !asset.key.startsWith('ui_'));
      }
    }
  });

  it('still requests rubble art and starts when that art fails to load', () => {
    expect(STARTUP_IMAGES.some((asset) => asset.key === 'rubble_metal')).toBe(true);
    expect(missingStartupImages((key) => !key.startsWith('rubble_'))).toEqual([]);
  });

  it('reports missing decoded textures even if there was no network error', () => {
    expect(
      missingStartupImages((key) => key !== 'mini_shadow_infantry' && key !== 'terrain_grass'),
    ).toEqual(expect.arrayContaining(['mini_shadow_infantry', 'terrain_grass']));
    expect(missingStartupImages(() => true)).toEqual([]);
  });
});
