/**
 * The ONLY place that knows where asset files live. Vite bundles runtime media under /assets
 * (eager `?url` imports), and we map manifest keys to the resulting URLs.
 */
import { ASSET_MANIFEST, type AssetKey } from '../../content/assets';
import soldierPack from '/assets/soldiers/pack.json?url';
import { resolveAssetUrls } from './resolve-asset-urls';

const files = import.meta.glob(
  ['/assets/**/*.{png,wav,ogg,mp3,webp}', '!/assets/**/_review/**', '!/assets/models/**'],
  {
    eager: true,
    query: '?url',
    import: 'default',
  },
) as Record<string, string>;

const resolved = resolveAssetUrls(ASSET_MANIFEST, files);
if (resolved.missing.length) {
  console.warn(`Assets missing from bundle: ${resolved.missing.join(', ')}`);
}

export function assetUrl(key: AssetKey): string {
  const u = resolved.urls.get(key);
  if (!u) throw new Error(`No URL for asset ${key}`);
  return u;
}

/** ([D268]) A briefing's picture (content/briefings.ts lists them, with their sources). */
export function briefingImageUrl(file: string): string {
  return files[`/assets/briefing/${file}`] ?? ''; // no picture must never stop a mission
}

/** The baked 3D soldiers (content/soldier-pack.ts): made by a tool, so not in the manifest. */
export const SOLDIER_PACK_URL: string = soldierPack;
export function soldierSheetUrl(id: string): string {
  const u = files[`/assets/soldiers/${id}.png`];
  if (!u) throw new Error(`No soldier sheet ${id}`);
  return u;
}
