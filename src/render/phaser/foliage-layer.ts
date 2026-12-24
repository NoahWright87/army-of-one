/**
 * Bushes, rocks and trenches, as pictures: a patch of the map is painted once, when the camera
 * gets near it, then drawn like any other image. (As shapes, Phaser cut every leaf of every hedge
 * on the map into triangles again each frame: two thirds of the time in a neighborhood, [D254].)
 */
import type Phaser from 'phaser';
import type { MapDef } from '../../sim/world/map';
import { drawConcealment, drawPaintedFeatures } from '../terrain/concealment-art';
import { canvasConcealmentPainter } from '../terrain/concealment-canvas';
import { isPaintedSurfaceFeature } from '../terrain/transition-rules';
import { overlaps, type Box } from './static-cull';

/** World units along a patch's side. */
const PATCH = 512;
/** Art may reach this far out of its cell or area. */
const SPILL = 24;
/** Patches start being painted this far off screen, a few per frame; what shows is never late. */
const AHEAD = 200;
const AHEAD_PER_FRAME = 1;
/** Pixels kept for patches off screen: 8 million, 32 MB. */
const SPARE_PIXELS = 8 * 1024 * 1024;

interface Patch {
  key: string;
  box: Box;
  image: Phaser.GameObjects.Image | null;
  /** Texture pixels per world unit. */
  detail: number;
  usedAt: number;
}

export class FoliageLayer {
  private readonly patches: Patch[] = [];
  private frame = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly map: MapDef,
    private readonly depth: number,
  ) {
    for (let y = 0; y < map.height; y += PATCH) {
      for (let x = 0; x < map.width; x += PATCH) {
        const box = { x0: x, y0: y, x1: x + PATCH, y1: y + PATCH };
        if (!hasArt(map, box)) continue;
        const key = `aoo-foliage-${x}-${y}`;
        if (scene.textures.exists(key)) scene.textures.remove(key);
        this.patches.push({ key, box, image: null, detail: 0, usedAt: 0 });
      }
    }
  }

  /** Before each drawn frame, with what the camera shows. */
  update(view: Box, zoom: number): void {
    if (this.patches.length === 0) return;
    this.frame++;
    const detail = detailFor(zoom);
    const near = {
      x0: view.x0 - AHEAD,
      y0: view.y0 - AHEAD,
      x1: view.x1 + AHEAD,
      y1: view.y1 + AHEAD,
    };
    let ahead = AHEAD_PER_FRAME;
    let spare = 0;
    for (const p of this.patches) {
      const showing = overlaps(p.box, view);
      p.image?.setVisible(showing);
      if (showing || overlaps(p.box, near)) p.usedAt = this.frame;
      else {
        spare += (PATCH * p.detail) ** 2;
        continue;
      }
      if (p.detail >= detail || (!showing && ahead-- <= 0)) continue;
      this.paint(p, detail);
      p.image?.setVisible(showing);
    }
    if (spare > SPARE_PIXELS) this.dropOldest(spare);
  }

  private paint(p: Patch, detail: number): void {
    this.drop(p);
    const side = PATCH * detail;
    const texture = this.scene.textures.createCanvas(p.key, side, side);
    if (!texture) return;
    const { map } = this;
    const { x0, y0 } = p.box;
    const ctx = texture.context;
    ctx.setTransform(detail, 0, 0, detail, -x0 * detail, -y0 * detail);
    const painter = canvasConcealmentPainter(ctx);
    const { ground } = map;
    const painted = hasPainted(map);
    if (ground && painted) {
      const cs = ground.cellSize;
      drawPaintedFeatures(painter, ground.rows, cs, {
        left: Math.floor(x0 / cs),
        top: Math.floor(y0 / cs),
        right: Math.ceil((x0 + PATCH) / cs),
        bottom: Math.ceil((y0 + PATCH) / cs),
      });
    }
    for (const area of areasIn(map, p.box, painted)) drawConcealment(painter, area);
    texture.refresh();
    p.detail = detail;
    p.image = this.scene.add
      .image(x0, y0, p.key)
      .setOrigin(0)
      .setDisplaySize(PATCH, PATCH)
      .setDepth(this.depth);
  }

  private drop(p: Patch): void {
    if (!p.image) return;
    p.image.destroy();
    p.image = null;
    p.detail = 0;
    this.scene.textures.remove(p.key);
  }

  private dropOldest(spare: number): void {
    const old = this.patches.filter((p) => p.image && p.usedAt !== this.frame);
    old.sort((a, b) => a.usedAt - b.usedAt);
    for (const p of old) {
      if (spare <= SPARE_PIXELS / 2) return;
      spare -= (PATCH * p.detail) ** 2;
      this.drop(p);
    }
  }
}

/** Detail in steps, so zooming doesn't repaint all the time. */
export function detailFor(zoom: number): number {
  return Math.max(0.125, Math.min(2, 2 ** Math.ceil(Math.log2(zoom) - 0.2)));
}

function hasPainted(map: MapDef): boolean {
  return !!map.ground?.rows.some((row) => /[UO]/.test(row));
}

/** The hedges, bushes and trenches that show in `box` and aren't painted ground already. */
function areasIn(map: MapDef, box: Box, painted: boolean) {
  return (map.concealment ?? []).filter(({ id, kind, rect: r }) => {
    // The painted cells these rectangles stand for are drawn from the ground.
    if (painted && kind === 'bush' && id.startsWith('painted-bush-')) return false;
    if (kind === 'outcrop') return false;
    return overlaps(
      { x0: r.x - SPILL, y0: r.y - SPILL, x1: r.x + r.w + SPILL, y1: r.y + r.h + SPILL },
      box,
    );
  });
}

function hasArt(map: MapDef, box: Box): boolean {
  if (areasIn(map, box, hasPainted(map)).length > 0) return true;
  const { ground } = map;
  if (!ground) return false;
  const { rows, cellSize: cs } = ground;
  for (let y = Math.floor(box.y0 / cs) - 1; y * cs < box.y1 + cs; y++) {
    for (let x = Math.floor(box.x0 / cs) - 1; x * cs < box.x1 + cs; x++) {
      if (isPaintedSurfaceFeature(rows[y]?.[x])) return true;
    }
  }
  return false;
}
