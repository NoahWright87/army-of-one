import { isBreakableProp, wreckImage } from '../../content/prop-destruction';
import { COVER_ART } from '../../content/battlefield-art';
import { ASSET_MANIFEST, isImageKey, type ImageKey } from '../../content/assets';
import { propImage } from '../../content/props';
import type { MapDef } from '../../sim/world/map';

export const RUBBLE_IMAGES = [...new Set(Object.values(COVER_ART).map((cover) => cover.rubble))];
const rubble = new Set<string>(RUBBLE_IMAGES);
const sharedProps = new Set<string>([
  propImage('tree_canopy'),
  ...Object.values(COVER_ART).map((cover) => cover.key),
]);

export function mapPropKeys(map: MapDef): Set<ImageKey> {
  const keys = new Set<ImageKey>();
  for (const item of [...(map.props ?? []), ...(map.cover ?? []), ...(map.objectives ?? [])]) {
    if (item.prop) keys.add(propImage(item.prop));
  }
  for (const cover of map.cover ?? []) {
    const prop = cover.prop ?? (cover.material === 'drum' ? 'oil_drum' : undefined);
    if (prop && isBreakableProp(prop)) keys.add(wreckImage(prop));
  }
  for (const item of map.scenery ?? []) {
    if (item.image.startsWith('prop_') || rubble.has(item.image)) keys.add(item.image);
  }
  return keys;
}

/** Omit unused map props when the opening route has a known map. */
export function startupImages(map?: MapDef): ImageKey[] {
  const props = map && mapPropKeys(map);
  return ASSET_MANIFEST.flatMap((asset) => {
    const { key } = asset;
    if (!isImageKey(key) || key.startsWith('ui_')) return [];
    if (rubble.has(key) && !props?.has(key)) return [];
    if (key.startsWith('mini_') && !key.startsWith('mini_shadow_')) return [];
    if (props && (key.startsWith('prop_') || key.startsWith('wreck_')) && !sharedProps.has(key) && !props.has(key)) {
      return [];
    }
    return [key];
  });
}

/** Check the texture cache, since decode failures use a different Phaser path than load errors. */
export function missingStartupImages(
  keys: readonly ImageKey[],
  exists: (key: string) => boolean,
): ImageKey[] {
  return keys.filter((key) => !exists(key));
}

/** Images that failed are asked for again after each of these waits; then it's an error. */
export const IMAGE_RETRY_WAITS_MS: readonly number[] = [500, 1500, 4000, 8000];

/** A new address each time, so that a bad answer kept in a cache isn't served again. */
export function retryUrl(url: string, attempt: number): string {
  if (url.startsWith('data:')) return url;
  return `${url}${url.includes('?') ? '&' : '?'}retry=${attempt}`;
}
