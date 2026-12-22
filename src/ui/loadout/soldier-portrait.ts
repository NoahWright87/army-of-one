import { soldierPalette } from '../../app/soldier-palette-storage';
import { type ImageKey } from '../../content/assets';
import {
  artForLoadout,
  LOADOUT_CANVAS,
  loadoutLayerKeys,
  paintMaskKey,
  primaryShadeForLayer,
  type PreviewPose,
} from '../../content/loadout-art';
import { kitId, type Loadout } from '../../content/loadouts';
import { optionalAssetUrl } from '../../render/assets/asset-urls';
import { pilotMiniature } from '../../render/pilot-miniatures';
import { drawSoldierLayers, paintColors } from '../../render/soldier-paint';

const portraits = new WeakMap<HTMLElement, symbol>();
const images = new Map<ImageKey, Promise<HTMLImageElement | undefined>>();
function loadImage(key: ImageKey): Promise<HTMLImageElement | undefined> {
  const cached = images.get(key);
  if (cached) return cached;
  const url = optionalAssetUrl(key);
  if (!url) return Promise.resolve(undefined);
  const pending = new Promise<HTMLImageElement | undefined>((resolve) => {
    const image = new Image();
    image.alt = '';
    image.onload = () => resolve(image);
    image.onerror = () => {
      images.delete(key);
      resolve(undefined);
    };
    image.src = url;
  });
  images.set(key, pending);
  return pending;
}

export async function renderPortrait(
  portrait: HTMLElement,
  loadout: Loadout,
  pose: PreviewPose,
): Promise<void> {
  const request = Symbol();
  portraits.set(portrait, request);
  const art = artForLoadout(loadout, pose);
  const layers = art && loadoutLayerKeys(art);
  if (layers) {
    const sources = await Promise.all(
      layers.map(async (key) => {
        const mask = paintMaskKey(key);
        const [source, weights] = await Promise.all([
          loadImage(key),
          mask ? loadImage(mask) : undefined,
        ]);
        return { source, mask: weights, primaryShade: primaryShadeForLayer(key) };
      }),
    );
    if (portraits.get(portrait) !== request) return;
    if (sources.every((layer) => layer.source)) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = LOADOUT_CANVAS;
      const context = canvas.getContext('2d');
      if (context) {
        drawSoldierLayers(
          context,
          0,
          0,
          sources.flatMap(({ source, mask, primaryShade }) =>
            source ? [{ source, mask, primaryShade }] : [],
          ),
          paintColors(soldierPalette(loadout.classId)),
        );
        portrait.replaceChildren(canvas);
        return;
      }
    }
  }
  const fallback = pilotMiniature(kitId(loadout));
  const image = fallback ? await loadImage(fallback) : undefined;
  if (portraits.get(portrait) === request)
    portrait.replaceChildren(...(image ? [image.cloneNode()] : []));
}
