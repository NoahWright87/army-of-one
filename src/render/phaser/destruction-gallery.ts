import { PROP_BREAKS, type BreakableProp } from '../../content/prop-destruction';
import { PROPS, propPixels } from '../../content/props';
import type { CoverDef, MapDef } from '../../sim/world/map';
import { terrainGalleryView } from './terrain-gallery';

const cover = (Object.keys(PROP_BREAKS) as BreakableProp[]).map((prop, i): CoverDef => {
  const { w, h } = propPixels(prop);
  const x = 155 + (i % 4) * 310;
  const y = 150 + Math.floor(i / 4) * 245;
  const size = Math.min(1, 152 / h);
  const material = PROPS[prop].plays;
  if (material === 'solid' || material === 'none' || material === 'hedge') {
    throw new Error(`Destruction gallery prop has no cover material: ${prop}`);
  }
  return {
    id: prop,
    prop,
    material,
    facing: 90,
    rect: { x: x - (w * size) / 2, y: y - (h * size) / 2, w: w * size, h: h * size },
  };
});

export const DESTRUCTION_GALLERY_MAP: MapDef = {
  id: 'destruction-gallery',
  nameKey: 'map.gallery.name',
  width: 1240,
  height: 760,
  walls: [],
  water: [],
  spawnPoints: [],
  cover,
};
export const DESTRUCTION_CAPTIONS = cover.map(({ id, rect }) => ({
  text: PROPS[id as BreakableProp].label,
  x: rect.x + rect.w / 2,
  y: rect.y + rect.h + 14,
}));

export function destructionGalleryView(tick: number) {
  const view = terrainGalleryView(tick);
  const phase = tick % 228;
  view.coverDestroyed = [];
  for (const [i, { id, rect, material }] of cover.entries()) {
    const breakAt = 36 + Math.floor(i / 4) * 36;
    if (phase >= breakAt) view.coverDestroyed.push(id);
    if (phase !== breakAt) continue;
    const x = rect.x + rect.w / 2;
    const y = rect.y + rect.h / 2;
    view.events.push({ kind: 'coverDestroyed', tick, id, x, y });
    if (material === 'drum') view.events.push({ kind: 'drumExploded', tick, id, x, y, radius: 60 });
  }
  return view;
}
