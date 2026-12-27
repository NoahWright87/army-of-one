/** ([D267]) Faint dotted lines on the ground ahead of the echoes near you, over the fog. */
import type Phaser from 'phaser';
import { FORECAST_LOOK as L } from '../../content/forecast';
import type { Tick } from '../../sim/core/time';
import type { Vec2 } from '../../sim/core/vec';
import type { WorldView } from '../../sim/view';
import { dashes, nearest, type Forecast } from '../../timeline/forecast';
import { DEPTH } from '../depth';

export class ForecastLayer {
  private readonly gfx: Phaser.GameObjects.Graphics;
  private drawn = false;

  constructor(private readonly scene: Phaser.Scene) {
    this.gfx = scene.add.graphics().setDepth(DEPTH.forecast);
  }

  clear(): void {
    if (this.drawn) this.gfx.clear();
    this.drawn = false;
  }

  /** `at`: where a soldier is drawn this frame. */
  draw(
    forecast: Forecast,
    view: WorldView,
    liveId: string,
    ticks: Tick,
    at: (id: string) => Vec2 | null,
  ): void {
    this.clear();
    const g = this.gfx;
    const seen = this.scene.cameras.main.worldView;
    const echoes = view.soldiers.filter(
      (s) => s.alive && s.role === 'echo' && !s.teammate && s.id !== liveId,
    );
    const live = view.soldiers.find((s) => s.id === liveId);
    for (const s of nearest(echoes, live ?? null, L.maxLines)) {
      const path = forecast.path(s.id, view.tick, at(s.id) ?? s, ticks);
      if (!path) continue;
      this.drawn = true;
      g.lineStyle(L.width, L.color, L.alpha);
      const lines = dashes(path, L.dash, L.gap);
      for (let i = 0; i < lines.length; i += 4) {
        const [x0, y0, x1, y1] = [lines[i]!, lines[i + 1]!, lines[i + 2]!, lines[i + 3]!];
        if (seen.contains(x0, y0) || seen.contains(x1, y1)) g.lineBetween(x0, y0, x1, y1);
      }
      const end = path.points[path.points.length - 1]!;
      const r = L.endRadius;
      if (path.end === 'open') {
        for (let a = 0; a < 6; a++) {
          const from = (a * Math.PI) / 3;
          g.beginPath();
          g.arc(end.x, end.y, r, from, from + Math.PI / 5);
          g.strokePath();
        }
      } else if (path.end === 'dead') {
        // Dotted arms: it hasn't happened yet.
        for (const [dx, dy] of [
          [1, 1],
          [1, -1],
          [-1, 1],
          [-1, -1],
        ] as const) {
          g.lineBetween(
            end.x + dx * r * 0.15,
            end.y + dy * r * 0.15,
            end.x + dx * r * 0.45,
            end.y + dy * r * 0.45,
          );
          g.lineBetween(end.x + dx * r * 0.7, end.y + dy * r * 0.7, end.x + dx * r, end.y + dy * r);
        }
      }
    }
  }
}
