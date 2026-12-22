import type Phaser from 'phaser';
import { soldierPalette } from '../../app/soldier-palette-storage';
import { drawSoldierLayers, paintColors } from '../soldier-paint';
import {
  LOADOUT_CANVAS,
  loadoutLayerKeys,
  paintMaskKey,
  primaryShadeForLayer,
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
  const palette = soldierPalette(art.classId);
  const paint = faction === 'enemy' ? faction : palette.join(':');
  const key = `${paint}:${art.armor}:${art.weapon}:${art.prone ? 'prone' : 'standing'}`;
  const atlas = atlases.get(textures);
  const cached = atlas?.frames.get(key);
  if (cached) return cached;

  const layers = loadoutLayerKeys(art);
  if (!layers || layers.some((layer) => !textures.exists(layer))) return undefined;
  const sources: Parameters<typeof drawSoldierLayers>[3][number][] = [];
  for (const layer of layers) {
    const source = textures.get(layer).getSourceImage();
    if (
      !(source instanceof HTMLImageElement || source instanceof HTMLCanvasElement) ||
      source.width !== LOADOUT_CANVAS ||
      source.height !== LOADOUT_CANVAS
    ) {
      return undefined;
    }
    const maskKey = paintMaskKey(layer);
    const mask =
      maskKey && textures.exists(maskKey) ? textures.get(maskKey).getSourceImage() : null;
    sources.push({
      source,
      primaryShade: primaryShadeForLayer(layer),
      mask:
        mask instanceof HTMLImageElement || mask instanceof HTMLCanvasElement ? mask : undefined,
    });
  }

  return storeFrame(textures, atlas, key, sources, paintColors(palette, faction === 'enemy'));
}

function storeFrame(
  textures: Phaser.Textures.TextureManager,
  atlas: LoadoutAtlas | undefined,
  key: string,
  sources: Parameters<typeof drawSoldierLayers>[3],
  colors: ReturnType<typeof paintColors>,
): Phaser.Textures.Frame | undefined {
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
  drawSoldierLayers(texture.context, x, y, sources, colors);
  texture.refresh();
  atlas.frames.set(key, frame);
  return frame;
}
