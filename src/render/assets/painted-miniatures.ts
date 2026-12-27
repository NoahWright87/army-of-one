import type Phaser from 'phaser';
import { MINIATURE_ATLAS } from '../../content/miniature-atlas';
import { assetUrl } from './asset-urls';

const requested = new WeakSet<Phaser.Textures.TextureManager>();

/** The optional Painted setting shares one atlas across all scenes. */
export function paintedMiniaturesReady(textures: Phaser.Textures.TextureManager): boolean {
  if (textures.exists(MINIATURE_ATLAS.key)) return true;
  if (!requested.has(textures)) {
    requested.add(textures);
    void loadPaintedMiniatures(textures).catch((error: unknown) =>
      console.warn('Could not load painted miniatures.', error),
    );
  }
  return false;
}

async function loadPaintedMiniatures(textures: Phaser.Textures.TextureManager): Promise<void> {
  const image = new Image();
  image.src = assetUrl(MINIATURE_ATLAS.key);
  await image.decode();
  const atlas = textures.addImage(MINIATURE_ATLAS.key, image);
  if (!atlas) throw new Error('Cannot create painted miniature atlas');
  for (const [key, box] of Object.entries(MINIATURE_ATLAS.frames)) {
    if (textures.exists(key)) continue;
    const texture = textures.create(key, []);
    if (!texture) throw new Error(`Cannot create miniature texture ${key}`);
    texture.source = atlas.source;
    texture.add('__BASE', 0, box.x, box.y, box.w, box.h);
    // The atlas owns the source. Aliases release their frames without double-destroying it.
    const destroy = texture.destroy.bind(texture);
    texture.destroy = () => {
      texture.source = [];
      destroy();
    };
  }
}
