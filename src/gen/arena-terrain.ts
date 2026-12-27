/**
 * The dev arena's terrain layouts ([D142]): whole battlefields to test roles on (woods for
 * concealment, a town and a building interior for close quarters, trench lines, a field of
 * rubble), and minefields. Every layout is built on the left half and mirrored, so both sides get
 * the same ground; it never changes between fights (only the formations are jittered), and it
 * stays clear of the starting formations. Sizes are world units (1 m = 44). Pure.
 */
import { createRng, nextFloat, type RngState } from '../sim/core/rng';
import type { Vec2 } from '../sim/core/vec';
import { rectsOverlap } from '../sim/world/collision';
import type { ConcealmentArea, CoverDef, CoverMaterial, MineDef, Rect } from '../sim/world/map';

export type ArenaTerrain = 'open' | 'woods' | 'town' | 'indoors' | 'trenches' | 'rubble' | 'roads';
export const ARENA_TERRAINS: readonly ArenaTerrain[] = [
  'open',
  'woods',
  'rubble',
  'trenches',
  'town',
  'indoors',
  'roads',
];

/** World units per tile of an arena map: 1600 × 1000 is 40 × 25 tiles. */
export const ARENA_CELL = 40;

export interface TerrainPieces {
  walls: Rect[];
  cover: CoverDef[];
  concealment: ConcealmentArea[];
  roofs: Rect[];
  /** Painted ground (`ARENA_CELL` tiles); none: all the same. */
  ground?: string[];
}

/** Layout numbers (dev tool, all TUNE). */
const T = {
  wall: 12, // building wall thickness
  door: 64, // a doorway: a bit over two soldiers wide
  window: 54,
  building: { w: 180, h: 160, street: 80 },
  room: { w: 170, h: 200 },
  trench: { w: 40, len: 180, gap: 60 },
  woods: { step: 120, bush: 0.62, rock: 0.1 },
  rubble: { step: 115, fill: 0.75 },
  mines: { cols: 3, step: 140, jitter: 30 },
};

const SIZES: Readonly<Record<CoverMaterial | 'rock', { w: number; h: number }>> = {
  sandbags: { w: 90, h: 22 },
  crate: { w: 44, h: 44 },
  drum: { w: 30, h: 30 },
  picketFence: { w: 128, h: 13 },
  tree: { w: 40, h: 40 },
  furniture: { w: 80, h: 28 },
  fence: { w: 120, h: 10 },
  halfWall: { w: 120, h: 18 },
  window: { w: 60, h: 18 },
  bunkerWindow: { w: 60, h: 24 },
  rock: { w: 60, h: 60 },
};

/** Mirror of a rect across the arena's vertical centre line. */
function mirror(r: Rect, W: number): Rect {
  return { x: W - r.x - r.w, y: r.y, w: r.w, h: r.h };
}

function grow(r: Rect, m: number): Rect {
  return { x: r.x - m, y: r.y - m, w: r.w + 2 * m, h: r.h + 2 * m };
}

class Builder {
  readonly out: TerrainPieces = { walls: [], cover: [], concealment: [], roofs: [] };
  private n = 0;
  constructor(
    private readonly W: number,
    private readonly keepOut: readonly Rect[],
  ) {}

  /** Would this rect (with a margin) land on a starting formation? */
  blocked(r: Rect, margin = 30): boolean {
    const g = grow(r, margin);
    return this.keepOut.some((k) => rectsOverlap(g, k));
  }

  /** Adds a piece on the left half and its mirror on the right (once if it straddles the middle). */
  private both(r: Rect, add: (r: Rect) => void): void {
    add(r);
    const m = mirror(r, this.W);
    if (Math.abs(m.x - r.x) > 0.5) add(m);
  }

  wall(r: Rect): void {
    this.both(r, (q) => this.out.walls.push(q));
  }
  cover(r: Rect, material: CoverMaterial): void {
    this.both(r, (q) =>
      this.out.cover.push({ id: `t-${material}-${this.n++}`, rect: q, material }),
    );
  }
  area(r: Rect, kind: ConcealmentArea['kind']): void {
    this.both(r, (q) => this.out.concealment.push({ id: `t-${kind}-${this.n++}`, kind, rect: q }));
  }
  roof(r: Rect): void {
    this.both(r, (q) => this.out.roofs.push(q));
  }

  /**
   * A wall from (x0, y0) to (x1, y1) (horizontal or vertical) with openings: each `[at, width,
   * fill]` is a gap centred `at` along it, left open (a door) or filled with a window.
   */
  wallLine(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    gaps: readonly { at: number; width: number; window?: boolean }[],
  ): void {
    const horizontal = y0 === y1;
    const len = horizontal ? x1 - x0 : y1 - y0;
    const sorted = [...gaps].sort((a, b) => a.at - b.at);
    let from = 0;
    const seg = (a: number, b: number, window: boolean) => {
      if (b - a < 1) return;
      const r: Rect = horizontal
        ? { x: x0 + a, y: y0 - T.wall / 2, w: b - a, h: T.wall }
        : { x: x0 - T.wall / 2, y: y0 + a, w: T.wall, h: b - a };
      if (window) this.cover(r, 'window');
      else this.wall(r);
    };
    for (const g of sorted) {
      const a = Math.max(from, g.at - g.width / 2);
      const b = Math.min(len, g.at + g.width / 2);
      seg(from, a, false);
      if (g.window) seg(a, b, true);
      from = b;
    }
    seg(from, len, false);
  }
}

/** Jittered points on a grid over the left half, inside a margin. */
function scatter(
  W: number,
  H: number,
  step: number,
  rng: RngState,
  fn: (cell: Rect, rng: RngState) => void,
): void {
  const half = W / 2;
  for (let y = 40; y + step <= H - 40 + 1; y += step) {
    for (let x = 40; x + step <= half - 20 + 1; x += step) fn({ x, y, w: step, h: step }, rng);
  }
}

/** A random rect of size (w, h) inside a cell (leaving a little room at its edges). */
function inCell(cell: Rect, w: number, h: number, rng: RngState): Rect {
  const pad = 12;
  const x = cell.x + pad + nextFloat(rng) * Math.max(0, cell.w - w - 2 * pad);
  const y = cell.y + pad + nextFloat(rng) * Math.max(0, cell.h - h - 2 * pad);
  return { x, y, w, h };
}

function woods(b: Builder, W: number, H: number): void {
  const rng = createRng(0x900d);
  scatter(W, H, T.woods.step, rng, (cell, r) => {
    const roll = nextFloat(r);
    if (roll < T.woods.bush) {
      const w = 60 + nextFloat(r) * 70;
      const h = 60 + nextFloat(r) * 70;
      const rect = inCell(cell, w, h, r);
      if (!b.blocked(rect, 10)) b.area(rect, 'bush');
    } else if (roll < T.woods.bush + T.woods.rock) {
      const s = 40 + nextFloat(r) * 30;
      const rect = inCell(cell, s, s, r);
      if (!b.blocked(rect)) b.wall(rect);
    }
  });
}

function rubble(b: Builder, W: number, H: number): void {
  const rng = createRng(0x2bb1e);
  const kinds = ['sandbags', 'crate', 'halfWall', 'rock', 'sandbags', 'bush'] as const;
  scatter(W, H, T.rubble.step, rng, (cell, r) => {
    if (nextFloat(r) > T.rubble.fill) return;
    const kind = kinds[Math.floor(nextFloat(r) * kinds.length)]!;
    if (kind === 'bush') {
      const rect = inCell(cell, 70, 70, r);
      if (!b.blocked(rect, 10)) b.area(rect, 'bush');
      return;
    }
    const s = SIZES[kind];
    const vertical = nextFloat(r) < 0.6; // mostly facing the other side
    const rect = inCell(cell, vertical ? s.h : s.w, vertical ? s.w : s.h, r);
    if (b.blocked(rect)) return;
    if (kind === 'rock') b.wall(rect);
    else b.cover(rect, kind);
  });
}

function trenches(b: Builder, W: number, H: number): void {
  const { w, len, gap } = T.trench;
  // Two lines per side: one just ahead of the start, one further forward.
  for (const fx of [0.3, 0.41]) {
    const x = W * fx - w / 2;
    for (let y = 70; y + len <= H - 70; y += len + gap) {
      const rect = { x, y, w, h: len };
      if (!b.blocked(rect, 10)) b.area(rect, 'trench');
    }
  }
  // A little cover out in no man's land.
  const rng = createRng(0x7e4c);
  for (let y = 120; y < H - 120; y += 220) {
    const rect = { x: W * 0.46 - 11 + (nextFloat(rng) - 0.5) * 40, y, w: 22, h: 90 };
    if (!b.blocked(rect)) b.cover(rect, 'sandbags');
  }
}

/** One building: walls, doors east and west, windows north and south, a roof. */
function building(b: Builder, r: Rect): void {
  const { door, window } = T;
  const { x, y, w, h } = r;
  b.wallLine(x, y, x + w, y, [{ at: w / 2, width: window, window: true }]);
  b.wallLine(x, y + h, x + w, y + h, [{ at: w / 2, width: window, window: true }]);
  b.wallLine(x, y, x, y + h, [{ at: h / 2, width: door }]);
  b.wallLine(x + w, y, x + w, y + h, [{ at: h / 2, width: door }]);
  b.roof(r);
}

function town(b: Builder, W: number, H: number): void {
  const { w: bw, h: bh, street } = T.building;
  const rows: number[] = [];
  // Rows centred on the middle: a street along the centre line, buildings above and below.
  for (let k = 0; ; k++) {
    const c = H / 2 + (bh / 2 + street / 2) + k * (bh + street);
    if (c + bh / 2 > H - 40) break;
    rows.push(c, H - c);
  }
  for (let right = W / 2 - street / 2; right - bw >= 40; right -= bw + street) {
    for (const cy of rows) {
      const r = { x: right - bw, y: cy - bh / 2, w: bw, h: bh };
      if (!b.blocked(r, 20)) building(b, r);
    }
  }
}

/** One big building across the middle, a grid of rooms with doorways, and a roof over it. */
function indoors(b: Builder, W: number, H: number): void {
  const x0 = Math.round(W * 0.3);
  const x1 = W - x0;
  const y0 = Math.round(H * 0.1);
  const y1 = H - y0;
  const cols = Math.max(2, 2 * Math.round((x1 - x0) / (2 * T.room.w)));
  const rows = Math.max(2, Math.round((y1 - y0) / T.room.h));
  const cw = (x1 - x0) / cols;
  const rh = (y1 - y0) / rows;
  const half = cols / 2;
  // Outer walls: doors on the sides facing each start (the middle rows), windows elsewhere.
  const sideGaps = Array.from({ length: rows }, (_, i) => ({
    at: (i + 0.5) * rh,
    width: i === 0 || i === rows - 1 ? T.window : T.door,
    window: i === 0 || i === rows - 1,
  }));
  b.wallLine(x0, y0, x0, y1, sideGaps);
  // North and south walls (left half; each mirrors to the right), windows in every room.
  const topGaps = Array.from({ length: half }, (_, i) => ({
    at: (i + 0.5) * cw,
    width: T.window,
    window: true,
  }));
  b.wallLine(x0, y0, W / 2, y0, topGaps);
  b.wallLine(x0, y1, W / 2, y1, topGaps);
  // Inner walls: vertical lines between columns (the centre line once), horizontal between rows,
  // each with a doorway per room.
  for (let c = 1; c <= half; c++) {
    const x = x0 + c * cw;
    b.wallLine(
      x,
      y0,
      x,
      y1,
      Array.from({ length: rows }, (_, i) => ({ at: (i + 0.5) * rh, width: T.door })),
    );
  }
  for (let r = 1; r < rows; r++) {
    const y = y0 + r * rh;
    b.wallLine(
      x0,
      y,
      W / 2,
      y,
      Array.from({ length: half }, (_, i) => ({ at: (i + 0.5) * cw, width: T.door })),
    );
  }
  // A desk (half wall) in some rooms.
  const rng = createRng(0x1d00);
  for (let c = 0; c < half; c++) {
    for (let r = 0; r < rows; r++) {
      if (nextFloat(rng) < 0.45) continue;
      const cx = x0 + (c + 0.5) * cw;
      const cy = y0 + (r + 0.5) * rh;
      const vertical = nextFloat(rng) < 0.5;
      const len = 70;
      const off = (nextFloat(rng) < 0.5 ? -1 : 1) * 40;
      const rect = vertical
        ? { x: cx + off - 9, y: cy - len / 2, w: 18, h: len }
        : { x: cx - len / 2, y: cy + off - 9, w: len, h: 18 };
      b.cover(rect, 'halfWall');
    }
  }
  b.out.roofs.push({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
}

/**
 * (Issue #67) Ground to drive on: a ring road past both starts, and the short way across through
 * mud, with broken rock in the very middle. Nothing solid: only the ground differs.
 */
function roadsGround(W: number, H: number): string[] {
  const cols = Math.ceil(W / ARENA_CELL);
  const rows = Math.ceil(H / ARENA_CELL);
  const side = Math.round(cols * 0.16); // the road runs through the start's own column
  const top = Math.round(rows * 0.14);
  return Array.from({ length: rows }, (_, row) =>
    Array.from({ length: cols }, (_, col) => {
      const x = Math.min(col, cols - 1 - col);
      const y = Math.min(row, rows - 1 - row);
      const near = (a: number, b: number) => Math.abs(a - b) <= 1; // three tiles wide
      if ((near(y, top) && x >= side - 1) || (near(x, side) && y >= top - 1)) return 'R';
      if (x < cols * 0.27 || y < rows * 0.28) return 'G';
      return x >= cols * 0.42 && y >= rows * 0.4 ? 'O' : 'M';
    }).join(''),
  );
}

/** The pieces of a terrain layout for a W×H arena, clear of `keepOut` (the starting formations). */
export function arenaTerrain(
  kind: ArenaTerrain,
  W: number,
  H: number,
  keepOut: readonly Rect[],
): TerrainPieces {
  const b = new Builder(W, keepOut);
  switch (kind) {
    case 'woods':
      woods(b, W, H);
      break;
    case 'rubble':
      rubble(b, W, H);
      break;
    case 'trenches':
      trenches(b, W, H);
      break;
    case 'town':
      town(b, W, H);
      break;
    case 'indoors':
      indoors(b, W, H);
      break;
    case 'roads':
      b.out.ground = roadsGround(W, H);
      break;
    case 'open':
      break;
  }
  return b.out;
}

/**
 * A minefield on one half (mirrored for the other): a few jittered columns just past the middle,
 * top to bottom, skipping anything solid. Mines only go off under the left (blue) side ([D183]:
 * the map's mines are the enemy's).
 */
export function arenaMines(
  half: 'left' | 'right',
  W: number,
  H: number,
  solids: readonly Rect[],
): MineDef[] {
  const { cols, step, jitter } = T.mines;
  const rng = createRng(0x313e);
  const out: MineDef[] = [];
  for (let c = 0; c < cols; c++) {
    const x = W / 2 + 90 + c * step;
    for (let y = 70 + (c % 2) * (step / 2); y <= H - 70; y += step) {
      const p: Vec2 = {
        x: x + (nextFloat(rng) - 0.5) * jitter,
        y: y + (nextFloat(rng) - 0.5) * jitter,
      };
      const at = half === 'right' ? p : { x: W - p.x, y: p.y };
      const probe = { x: at.x - 24, y: at.y - 24, w: 48, h: 48 };
      if (solids.some((s) => rectsOverlap(probe, s))) continue;
      out.push({ id: `mine-${half}-${out.length}`, position: at });
    }
  }
  return out;
}
