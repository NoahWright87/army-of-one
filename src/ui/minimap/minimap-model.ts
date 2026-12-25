/**
 * (06-b) Pure minimap logic: its size for a map, world → minimap transform, and how each soldier
 * is drawn. No DOM (minimap.ts renders).
 */
import { MINIMAP_SPAN } from '../../content/forecast';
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

/** The whole map, as big as fits (the pause card's). */
export function fitBox(
  map: Pick<MapDef, 'width' | 'height'>,
  maxW: number,
  maxH: number,
): MinimapBox {
  const scale = Math.max(1e-4, Math.min(maxW / map.width, maxH / map.height));
  return { w: Math.round(map.width * scale), h: Math.round(map.height * scale), scale };
}

/** ([D267]) Zoomed in on the ground round you. A map that is no bigger than that shows whole. */
export function followBox(
  map: Pick<MapDef, 'width' | 'height'>,
  size: MinimapSize,
  maxW: number,
  maxH: number,
): MinimapBox {
  const whole = minimapBox(map, size, maxW, maxH);
  const px = MINIMAP_PX[size];
  const scale = px / MINIMAP_SPAN;
  if (whole.scale >= scale) return whole;
  return {
    w: Math.round(Math.min(px, maxW, map.width * scale)),
    h: Math.round(Math.min(px, maxH, map.height * scale)),
    scale,
  };
}

/** The part of the map a box shows, centred on `at` but never past the map's edge. */
export function boxWindow(
  map: Pick<MapDef, 'width' | 'height'>,
  box: MinimapBox,
  at: Vec2 | null,
): { x: number; y: number; w: number; h: number } {
  const w = Math.min(map.width, box.w / box.scale);
  const h = Math.min(map.height, box.h / box.scale);
  const place = (c: number, size: number, max: number) =>
    Math.max(0, Math.min(max - size, c - size / 2));
  return {
    x: place(at?.x ?? map.width / 2, w, map.width),
    y: place(at?.y ?? map.height / 2, h, map.height),
    w,
    h,
  };
}

/** Where to put the arrow to something outside the window (null: it's inside). */
export function edgeArrow(
  win: { x: number; y: number; w: number; h: number },
  to: Vec2,
  inset: number,
): { x: number; y: number; angle: number } | null {
  if (to.x >= win.x && to.x <= win.x + win.w && to.y >= win.y && to.y <= win.y + win.h) return null;
  const cx = win.x + win.w / 2;
  const cy = win.y + win.h / 2;
  const dx = to.x - cx;
  const dy = to.y - cy;
  const k = Math.min(
    dx ? (win.w / 2 - inset) / Math.abs(dx) : Infinity,
    dy ? (win.h / 2 - inset) / Math.abs(dy) : Infinity,
  );
  return { x: cx + dx * k, y: cy + dy * k, angle: Math.atan2(dy, dx) };
}

/**
 * ([D267]) 'open': stopped where their recording ends, resumable (an outline). 'dead': an X, also
 * for one stuck off their route, who can't be resumed either.
 */
export type DotKind = 'live' | 'ally' | 'open' | 'dead' | 'enemy';

/** How a soldier shows on the minimap (null = not drawn: a dead enemy). */
export function dotKind(s: SoldierView, liveId: string | null): DotKind | null {
  if (s.role === 'enemy') return s.alive ? 'enemy' : null;
  if (!s.alive || s.role === 'interrupted') return 'dead';
  if (s.id === liveId) return 'live';
  return s.role === 'static' ? 'open' : 'ally';
}

/** Dot radius (CSS px) and colour per kind: you white, allies blue, enemies red. */
export const DOT_STYLE: Record<DotKind, { r: number; fill: string }> = {
  live: { r: 3.5, fill: '#ffffff' },
  ally: { r: 2, fill: '#4f9dff' },
  open: { r: 2.4, fill: '#8fc1ff' },
  dead: { r: 2.2, fill: '#8fc1ff' },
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
