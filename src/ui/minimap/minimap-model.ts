/**
 * (06-b) Pure minimap logic: its size for a map, world → minimap transform, and how each soldier
 * is drawn. No DOM (minimap.ts renders).
 */
import type { Vec2 } from '../../sim/core/vec';
import type { MapDef, Rect } from '../../sim/world/map';
import type { SoldierView } from '../../sim/view';
import type { MinimapSize } from './minimap-settings';

/** Longest side in CSS px per size preset. */
export const MINIMAP_PX: Record<MinimapSize, number> = { S: 140, M: 190, L: 250 };

export interface MinimapBox {
  /** CSS px. */
  w: number;
  h: number;
  /** CSS px per world unit. */
  scale: number;
}

/**
 * Fits the whole map into the preset size. Tall maps (06-a's vertical strip) may be up to 1.5×
 * taller than the preset so they don't become a sliver; never more than `maxW` × `maxH` px.
 */
export function minimapBox(
  map: Pick<MapDef, 'width' | 'height'>,
  size: MinimapSize,
  maxW: number,
  maxH: number,
): MinimapBox {
  const px = MINIMAP_PX[size];
  const tall = map.height > map.width * 1.2;
  const maxSide = tall ? px * 1.5 : px;
  let scale = maxSide / Math.max(map.width, map.height);
  scale = Math.min(scale, maxW / map.width, maxH / map.height);
  scale = Math.max(scale, 1e-4);
  return { w: Math.round(map.width * scale), h: Math.round(map.height * scale), scale };
}

export type DotKind = 'live' | 'ally' | 'enemy';

/** How a soldier shows on the minimap (null = not drawn: dead, or not yet on the field). */
export function dotKind(s: SoldierView, liveId: string | null): DotKind | null {
  if (!s.alive) return null;
  if (s.id === liveId || s.role === 'live') return 'live';
  if (s.role === 'enemy') return 'enemy';
  return 'ally';
}

/** Dot radius (CSS px) and colour per kind: you white, allies blue, enemies red. */
export const DOT_STYLE: Record<DotKind, { r: number; fill: string }> = {
  live: { r: 3.5, fill: '#ffffff' },
  ally: { r: 2, fill: '#4f9dff' },
  enemy: { r: 2.2, fill: '#ff3b3b' },
};

/** True if the segment a→b crosses none of `walls` (slab test per rect). */
export function clearSight(a: Vec2, b: Vec2, walls: readonly Rect[]): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  for (const r of walls) {
    let t0 = 0;
    let t1 = 1;
    const clip = (p: number, q: number): boolean => {
      if (p === 0) return q >= 0;
      const t = q / p;
      if (p < 0) {
        if (t > t1) return false;
        if (t > t0) t0 = t;
      } else {
        if (t < t0) return false;
        if (t < t1) t1 = t;
      }
      return true;
    };
    if (
      clip(-dx, a.x - r.x) &&
      clip(dx, r.x + r.w - a.x) &&
      clip(-dy, a.y - r.y) &&
      clip(dy, r.y + r.h - a.y) &&
      t0 <= t1
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Fading memory of spotted enemies: `see(id, tick)` while in sight, `alpha(id, tick)` is 1 then
 * fades to 0 over `fadeTicks`. Battle ticks, so pausing freezes the fade; a jump back resets.
 */
export class EnemySightings {
  private last = new Map<string, number>();
  private tick = -1;
  constructor(private readonly fadeTicks: number) {}
  advance(tick: number): void {
    if (tick < this.tick) this.last.clear();
    this.tick = tick;
  }
  see(id: string, tick: number): void {
    this.last.set(id, tick);
  }
  alpha(id: string, tick: number): number {
    const seen = this.last.get(id);
    if (seen === undefined) return 0;
    if (this.fadeTicks <= 0) return seen === tick ? 1 : 0;
    return Math.max(0, 1 - (tick - seen) / this.fadeTicks);
  }
}
