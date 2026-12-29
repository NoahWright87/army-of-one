import { loadImage } from './load-image';
import type Phaser from 'phaser';
import type { ImageKey } from '../../content/assets';
import type { MapDef } from '../../sim/world/map';
import { watchForStall } from '../../app/runtime-errors';
import { assetUrl } from './asset-urls';
import { mapPropKeys } from './startup-assets';

const requests = new WeakMap<Phaser.Textures.TextureManager, Map<ImageKey, Promise<void>>>();

/** A shared replay can open a map other than the one used at startup. */
export async function loadMapArt(
  textures: Phaser.Textures.TextureManager,
  map: MapDef,
): Promise<void> {
  let pending = requests.get(textures);
  if (!pending) requests.set(textures, (pending = new Map()));
  const queue = pending;
  await Promise.all(
    [...mapPropKeys(map)].map((key) => {
      if (textures.exists(key)) return;
      let request = queue.get(key);
      if (!request) {
        request = loadProp(textures, key).finally(() => queue.delete(key));
        queue.set(key, request);
      }
      return request;
    }),
  );
}

async function loadProp(textures: Phaser.Textures.TextureManager, key: ImageKey): Promise<void> {
  let image: HTMLImageElement;
  let deadline: ReturnType<typeof watchForStall> | undefined;
  try {
    image = await Promise.race([
      loadImage(assetUrl(key)),
      new Promise<never>((_, reject) => {
        deadline = watchForStall(`map texture ${key}`, 60_000, reject);
      }),
    ]);
  } finally {
    deadline?.stop();
  }
  if (!textures.exists(key) && !textures.addImage(key, image)) {
    throw new Error(`Cannot create map texture ${key}`);
  }
}
