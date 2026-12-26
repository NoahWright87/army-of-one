import { COVER_ART } from '../../content/battlefield-art';
import { ASSET_MANIFEST } from '../../content/assets';

/** DOM art and the optional painted figures use their own loading paths. */
export const STARTUP_IMAGES = ASSET_MANIFEST.filter(
  (asset) =>
    asset.kind === 'image' &&
    !asset.key.startsWith('ui_') &&
    (!asset.key.startsWith('mini_') || asset.key.startsWith('mini_shadow_')),
);

// Destroyed cover can omit its debris if the image never reaches the texture cache.
const OPTIONAL_IMAGES = new Set<string>(Object.values(COVER_ART).map((cover) => cover.rubble));

/** Check the texture cache, not just loaderror: decode failures use a different Phaser path. */
export function missingStartupImages(exists: (key: string) => boolean): string[] {
  return STARTUP_IMAGES.filter((asset) => !OPTIONAL_IMAGES.has(asset.key) && !exists(asset.key)).map(
    (asset) => asset.key,
  );
}
