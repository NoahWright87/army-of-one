/**
 * (PHASE26, [D219]–[D223]) Fire as the renderer and the sight rules see it: the burning cells, the
 * burnt-out bush, and the light it all gives. Plain data and lookups shared by the sim, the
 * renderer, auto-aim and the minimap, so they agree on what the fire lights up.
 */
import type { Vec2 } from '../core/vec';
import type { Rect } from './map';

/** The fire at one tick. */
export interface FireView {
  /** Cell size and columns: cell `i` is at (i % cols, ⌊i / cols⌋). */
  cell: number;
  cols: number;
  max: number;
  /** Burning cells, ascending: [cell, heat, cell, heat, …]. */
  heat: readonly number[];
  /** Cells whose bush has burnt away, ascending. */
  burnt: readonly number[];
  light: { radius: number; clears: number; patch: number; fullCells: number };
}

interface Light extends Vec2 {
  /** 0..1. */
  strength: number;
  radius: number;
}

/** Lookups over a `FireView`, worked out once. */
export interface FireScape {
  readonly view: FireView;
  readonly burnt: ReadonlySet<number>;
  readonly lights: readonly Light[];
}

const scapes = new WeakMap<FireView, FireScape>();

export function fireScape(view: FireView | undefined): FireScape | undefined {
  if (!view) return undefined;
  let s = scapes.get(view);
  if (!s) {
    s = { view, burnt: new Set(view.burnt), lights: lightsOf(view) };
    scapes.set(view, s);
  }
  return s;
}

/** Neighbouring cells count as one light, so a big blaze is a handful of lamps, not hundreds. */
function lightsOf(v: FireView): Light[] {
  const { patch, radius, fullCells } = v.light;
  const cols = Math.ceil(v.cols / patch);
  const patches = new Map<number, { x: number; y: number; heat: number }>();
  for (let k = 0; k < v.heat.length; k += 2) {
    const i = v.heat[k]!;
    const h = v.heat[k + 1]!;
    const col = i % v.cols;
    const row = Math.floor(i / v.cols);
    const key = Math.floor(row / patch) * cols + Math.floor(col / patch);
    let p = patches.get(key);
    if (!p) patches.set(key, (p = { x: 0, y: 0, heat: 0 }));
    p.x += (col + 0.5) * v.cell * h;
    p.y += (row + 0.5) * v.cell * h;
    p.heat += h;
  }
  // Insertion order follows the ascending cells, so it is the same every time.
  return [...patches.values()].map((p) => {
    const strength = Math.min(1, p.heat / (v.max * fullCells));
    return {
      x: p.x / p.heat,
      y: p.y / p.heat,
      strength,
      radius: radius * (0.4 + 0.6 * strength),
    };
  });
}

/** How well fire lights `p`, 0..1. */
export function litAt(fire: FireScape | undefined, p: Vec2): number {
  let best = 0;
  for (const l of fire?.lights ?? []) {
    const d = Math.hypot(p.x - l.x, p.y - l.y) / l.radius;
    if (d < 1) best = Math.max(best, l.strength * Math.min(1, 2 * (1 - d)));
  }
  return best;
}

export function isBurnt(fire: FireScape | undefined, p: Vec2): boolean {
  if (!fire || fire.burnt.size === 0) return false;
  const { cell, cols } = fire.view;
  return fire.burnt.has(Math.floor(p.y / cell) * cols + Math.floor(p.x / cell));
}

/** Is there still bush in `rect` along the line from `a` to `b`? */
export function bushLeftBetween(
  fire: FireScape | undefined,
  rect: Rect,
  a: Vec2,
  b: Vec2,
): boolean {
  if (!fire || fire.burnt.size === 0) return true;
  const d = Math.hypot(b.x - a.x, b.y - a.y);
  const steps = Math.max(1, Math.ceil(d / (fire.view.cell / 2)));
  for (let i = 0; i <= steps; i++) {
    const p = { x: a.x + ((b.x - a.x) * i) / steps, y: a.y + ((b.y - a.y) * i) / steps };
    const inside =
      p.x >= rect.x && p.x <= rect.x + rect.w && p.y >= rect.y && p.y <= rect.y + rect.h;
    if (inside && !isBurnt(fire, p)) return true;
  }
  return false;
}
