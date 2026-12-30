/** Pure layout for painted cover; never changes the authored collision rectangle. */
import { isBreakableProp, PROP_BREAKS, wreckImage } from '../content/prop-destruction';
import { COVER_ART } from '../content/battlefield-art';
import type { ImageKey } from '../content/assets';
import { BLOCK_TUNING } from '../content/tuning';
import { defaultFacing, propImage, propPixels, PROPS } from '../content/props';
import type { CoverDef, PropPicture } from '../sim/world/map';

export interface ArtLayout {
  key: ImageKey;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  /** Texture scale along the piece, and across it if that differs. */
  tileScale: number;
  tileScaleY?: number;
}

function visualProp(def: CoverDef) {
  return def.prop ?? (def.material === 'drum' ? 'oil_drum' : undefined);
}

export function coverBreakStyle(def: CoverDef) {
  const prop = visualProp(def);
  return prop && isBreakableProp(prop) ? PROP_BREAKS[prop] : undefined;
}

export function coverArtLayout(def: CoverDef, destroyed: boolean): ArtLayout {
  const { x, y, w, h } = def.rect;
  const prop = visualProp(def);
  if (prop && (def.prop || destroyed) && (!destroyed || isBreakableProp(prop))) {
    const facing = def.facing ?? defaultFacing(prop, w, h);
    const layout = propArtLayout({ prop, rect: def.rect, facing });
    if (destroyed && isBreakableProp(prop)) layout.key = wreckImage(prop);
    return layout;
  }
  const spec = COVER_ART[def.material];
  const vertical = h > w;
  const thickness = Math.min(w, h);
  const textureHeight = destroyed && spec.rubble !== 'rubble_wood' ? 64 : spec.height;
  return {
    key: destroyed ? spec.rubble : spec.key,
    x: x + w / 2,
    y: y + h / 2,
    width: Math.max(w, h),
    height: thickness,
    rotation: vertical ? Math.PI / 2 : 0,
    tileScale: thickness / (destroyed && spec.rubble === 'rubble_wood' ? 128 : textureHeight),
  };
}

/**
 * ([D251]) A prop's picture fitted to its rectangle, front toward `facing`. Things that repeat
 * (counters, racks) show as many whole copies as come closest to their real length.
 */
export function propArtLayout(p: PropPicture): ArtLayout {
  const { x, y, w, h } = p.rect;
  const sideways = Math.round(p.facing / 90) % 2 === 0;
  const width = sideways ? h : w;
  const height = sideways ? w : h;
  const art = propPixels(p.prop);
  const def = PROPS[p.prop];
  const native = def.size[0] * BLOCK_TUNING.floorPlan.unitsPerFoot;
  // The editor lays pieces out in tiles, the game in world units: only the shape matters there.
  const long = width > 32 ? width : width * BLOCK_TUNING.cellSize;
  const copies = def.repeats ? Math.max(1, Math.round(long / native)) : 1;
  return {
    key: propImage(p.prop),
    x: x + w / 2,
    y: y + h / 2,
    width,
    height,
    rotation: ((p.facing - 90) * Math.PI) / 180,
    tileScale: width / copies / art.w,
    tileScaleY: height / art.h,
  };
}
