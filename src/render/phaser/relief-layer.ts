import type Phaser from 'phaser';
import { RELIEF } from '../../content/relief';
import type { MapDef } from '../../sim/world/map';
import { DEPTH } from '../depth';
import { reliefPixels } from '../terrain/relief';

/** Pixels a side: small enough that `StaticCull` can skip the far ones. */
const PIECE = 256;
const INNER = 'inner';

/** ([Q94], prototype) Lays the shading of a map's painted heights over its ground. */
export function drawRelief(scene: Phaser.Scene, map: MapDef): void {
  const grid = map.heights;
  if (!grid) return;
  const size = PIECE * RELIEF.pixel;
  for (let y = 0; y < map.height; y += size)
    for (let x = 0; x < map.width; x += size) {
      const w = Math.min(PIECE, Math.ceil((map.width - x) / RELIEF.pixel));
      const h = Math.min(PIECE, Math.ceil((map.height - y) / RELIEF.pixel));
      const key = `relief:${map.id}:${map.rev ?? 0}:${x}:${y}`;
      if (!scene.textures.exists(key)) {
        const pixels = reliefPixels(grid, x - RELIEF.pixel, y - RELIEF.pixel, w + 2, h + 2);
        if (!pixels) continue;
        const canvas = document.createElement('canvas');
        canvas.width = w + 2;
        canvas.height = h + 2;
        canvas.getContext('2d')!.putImageData(new ImageData(pixels, w + 2, h + 2), 0, 0);
        // A pixel more all round than is shown, or a seam shows between pieces.
        scene.textures.addCanvas(key, canvas)!.add(INNER, 0, 1, 1, w, h);
      }
      scene.add
        .image(x, y, key, INNER)
        .setOrigin(0)
        .setDisplaySize(w * RELIEF.pixel, h * RELIEF.pixel)
        .setDepth(DEPTH.ground + 0.5);
    }
}
