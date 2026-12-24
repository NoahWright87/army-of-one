/** Draws the sound ripples ([D243]) over the fog, and only where it's dark. */
import type Phaser from 'phaser';
import { FOG_LOOK, SOUND_RIPPLES as R } from '../../content/fog';
import { DEPTH } from '../depth';
import type { FogGrid } from './fog-grid';
import { arcInWindow, type Ripple } from './sound-ripples';

export class RippleLayer {
  private readonly gfx: Phaser.GameObjects.Graphics;

  constructor(scene: Phaser.Scene) {
    this.gfx = scene.add.graphics().setDepth(DEPTH.ripples);
  }

  draw(
    rings: readonly Ripple[],
    grid: FogGrid,
    window: { x0: number; y0: number; x1: number; y1: number },
    strength: number,
  ): void {
    const g = this.gfx;
    g.clear();
    for (const r of rings) {
      const t = r.age / r.life;
      // A wave keeps its speed; a small ring shoots out and slows down.
      const radius = r.reach * (r.wave ? t : 1 - (1 - t) * (1 - t));
      const arc = arcInWindow(r, radius, window);
      if (!arc) continue;
      const alpha = r.strength * strength * (r.wave ? 1 - t * t * t : 1 - t);
      const n = Math.max(
        14,
        Math.min(R.segments, Math.ceil((radius * arc.sweep) / R.segmentUnits)),
      );
      const color = r.wave ? R.waveColor : R.color;
      const width = r.wave ? R.waveWidth : R.width;
      let x = r.x + Math.cos(arc.from) * radius;
      let y = r.y + Math.sin(arc.from) * radius;
      for (let i = 1; i <= n; i++) {
        const a = arc.from + (arc.sweep * i) / n;
        const nx = r.x + Math.cos(a) * radius;
        const ny = r.y + Math.sin(a) * radius;
        const shown = alpha * hiddenShare(grid.darkAt((x + nx) / 2, (y + ny) / 2));
        if (shown > 0.01) g.lineStyle(width, color, shown).lineBetween(x, y, nx, ny);
        x = nx;
        y = ny;
      }
    }
  }
}

/** 0 where anyone of ours sees (even dimly) … 1 in the dark. */
function hiddenShare(dark: number): number {
  const s = (dark - FOG_LOOK.dim) / (FOG_LOOK.remembered - FOG_LOOK.dim);
  return s <= 0 ? 0 : s >= 1 ? 1 : s;
}
