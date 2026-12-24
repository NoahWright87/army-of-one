import type { GearIcon } from '../content/gear-icons';
import { assetUrl } from '../render/assets/asset-urls';

/** A gear picture. `alt` stays empty where its name is written next to it. */
export function gearIcon(id: GearIcon, px: number, alt = ''): HTMLImageElement {
  const img = document.createElement('img');
  img.src = assetUrl(`ui_gear_${id}`);
  img.alt = alt;
  img.title = alt;
  img.width = img.height = px;
  img.draggable = false;
  img.style.pointerEvents = alt ? '' : 'none';
  return img;
}
