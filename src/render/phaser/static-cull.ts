/**
 * Skips drawing the parts of the map that are off screen. Phaser goes through everything on the
 * display list every frame wherever it is, and a neighborhood has thousands of ground strips,
 * walls and pieces of furniture ([D254]).
 *
 * It hides things with their camera filter, so `setVisible` stays free for the game to use.
 */
import type Phaser from 'phaser';

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** What it needs of a game object. */
export type Cullable = Pick<Phaser.GameObjects.GameObject, 'cameraFilter'>;

/** How far past the view things are kept, so the list is only gone through now and then. */
export const CULL_MARGIN = 320;

const NO_CAMERA = ~0;

export class StaticCull {
  private readonly items: { object: Cullable; box: Box }[] = [];
  private kept: Box | null = null;
  shown = 0;

  add(object: Cullable, box: Box): void {
    this.items.push({ object, box });
    this.kept = null;
  }

  remove(object: Cullable): void {
    const i = this.items.findIndex((item) => item.object === object);
    if (i >= 0) this.items.splice(i, 1);
  }

  get size(): number {
    return this.items.length;
  }

  /** Before each drawn frame, with what the camera shows. */
  update(view: Box): void {
    const k = this.kept;
    const w = view.x1 - view.x0;
    // Zoomed in a lot since: what was kept is far too much now.
    if (k && inside(view, k) && k.x1 - k.x0 < 2 * (w + 2 * CULL_MARGIN)) return;
    const keep = (this.kept = {
      x0: view.x0 - CULL_MARGIN,
      y0: view.y0 - CULL_MARGIN,
      x1: view.x1 + CULL_MARGIN,
      y1: view.y1 + CULL_MARGIN,
    });
    this.shown = 0;
    for (const { object, box } of this.items) {
      const on = overlaps(box, keep);
      object.cameraFilter = on ? 0 : NO_CAMERA;
      if (on) this.shown++;
    }
  }
}

const inside = (a: Box, b: Box): boolean =>
  a.x0 >= b.x0 && a.y0 >= b.y0 && a.x1 <= b.x1 && a.y1 <= b.y1;

export const overlaps = (a: Box, b: Box): boolean =>
  a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
