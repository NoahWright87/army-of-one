import type Phaser from 'phaser';
import {
  LOADOUT_CANVAS,
  loadoutAccessoryKey,
  loadoutLayerKeys,
  type SoldierLoadoutArt,
} from '../../content/loadout-art';

const ATLAS_COLUMNS = 8;
const ATLAS_SLOTS = ATLAS_COLUMNS ** 2;
const ATLAS_SIZE = ATLAS_COLUMNS * LOADOUT_CANVAS;

interface LoadoutAtlas {
  frames: Map<string, Phaser.Textures.Frame>;
  pages: Phaser.Textures.CanvasTexture[];
}

const atlases = new WeakMap<Phaser.Textures.TextureManager, LoadoutAtlas>();

/** Assemble each appearance once. Shared texture pages keep rotating figures in the same batch. */
export function loadoutFrame(
  textures: Phaser.Textures.TextureManager,
  art: SoldierLoadoutArt,
  faction: 'ally' | 'enemy',
): Phaser.Textures.Frame | undefined {
  const accessory = art.accessory && loadoutAccessoryKey(art.accessory);
  const optionalLayer = accessory && textures.exists(accessory) ? accessory : undefined;
  const key = `${faction}:${art.armor}:${art.weapon}:${optionalLayer ?? ''}`;
  let atlas = atlases.get(textures);
  const cached = atlas?.frames.get(key);
  if (cached) return cached;

  const layers = loadoutLayerKeys(art, faction);
  if (!layers || layers.some((layer) => !textures.exists(layer))) return undefined;
  const sources: (HTMLImageElement | HTMLCanvasElement)[] = [];
  for (const layer of optionalLayer ? [optionalLayer, ...layers] : layers) {
    const source = textures.get(layer).getSourceImage();
    if (
      !(source instanceof HTMLImageElement || source instanceof HTMLCanvasElement) ||
      source.width !== LOADOUT_CANVAS ||
      source.height !== LOADOUT_CANVAS
    ) {
      return undefined;
    }
    sources.push(source);
  }

  if (!atlas) {
    atlas = { frames: new Map(), pages: [] };
    atlases.set(textures, atlas);
  }
  const page = Math.floor(atlas.frames.size / ATLAS_SLOTS);
  let texture = atlas.pages[page] ?? null;
  if (!texture) {
    texture = textures.createCanvas(`loadout_atlas_${page}`, ATLAS_SIZE, ATLAS_SIZE);
    if (!texture) return undefined;
    atlas.pages.push(texture);
  }

  const slot = atlas.frames.size % ATLAS_SLOTS;
  const x = (slot % ATLAS_COLUMNS) * LOADOUT_CANVAS;
  const y = Math.floor(slot / ATLAS_COLUMNS) * LOADOUT_CANVAS;
  const frame = texture.add(key, 0, x, y, LOADOUT_CANVAS, LOADOUT_CANVAS);
  if (!frame) return undefined;
  for (const source of sources) texture.context.drawImage(source, x, y);
  texture.refresh();
  atlas.frames.set(key, frame);
  return frame;
}
