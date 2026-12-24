/**
 * ([D254]) A grid over things that don't move (walls, cover), so a question about one place only
 * looks at what is near it: a broad sweep over a few squares, then the exact test on what's there.
 *
 * It only ever leaves out what the exact test would have turned down, and keeps the list's order,
 * so results are the same as asking every piece (`simPerf.rectGrid` off, for tests).
 */
import type { Vec2 } from '../core/vec';
import { simPerf } from '../perf';
import type { Rect } from './map';

const CELL = 128;
/** Room for rounding, so a piece just touching a ray or an edge is always looked at. */
const SLACK = 1;
/** Fewer than this: looking at them all is quicker. */
const FEW = 8;

export class RectGrid<T> {
  readonly count: number;
  private readonly cols: number = 1;
  private readonly rows: number = 1;
  private readonly x0: number = 0;
  private readonly y0: number = 0;
  /** Per square: indexes into `items`, ascending. */
  private readonly cells: number[][] = [];
  /** When each item was last picked, so one that spans squares is picked once. */
  private readonly picked: Uint32Array;
  private pick = 0;

  constructor(
    readonly items: readonly T[],
    private readonly rectOf: (item: T) => Rect,
  ) {
    this.count = items.length;
    this.picked = new Uint32Array(items.length);
    if (items.length <= FEW) return;
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const item of items) {
      const r = rectOf(item);
      x0 = Math.min(x0, r.x);
      y0 = Math.min(y0, r.y);
      x1 = Math.max(x1, r.x + r.w);
      y1 = Math.max(y1, r.y + r.h);
    }
    this.x0 = x0 - SLACK;
    this.y0 = y0 - SLACK;
    this.cols = Math.floor((x1 + SLACK - this.x0) / CELL) + 1;
    this.rows = Math.floor((y1 + SLACK - this.y0) / CELL) + 1;
    this.cells = Array.from({ length: this.cols * this.rows }, () => []);
    items.forEach((item, i) => {
      const r = rectOf(item);
      const c1 = this.col(r.x + r.w + SLACK);
      const r1 = this.row(r.y + r.h + SLACK);
      for (let row = this.row(r.y - SLACK); row <= r1; row++) {
        for (let col = this.col(r.x - SLACK); col <= c1; col++) {
          this.cells[row * this.cols + col]!.push(i);
        }
      }
    });
  }

  /** What may be within `radius` of `p`. */
  near(p: Vec2, radius: number): readonly T[] {
    return this.inBox(p.x - radius, p.y - radius, p.x + radius, p.y + radius);
  }

  /** What a ray from `o` along unit `d` may meet within `range`. */
  along(o: Vec2, d: Vec2, range: number): readonly T[] {
    if (this.all()) return this.items;
    const ex = o.x + d.x * range;
    const ey = o.y + d.y * range;
    const top = Math.min(o.y, ey);
    const bottom = Math.max(o.y, ey);
    const r0 = Math.max(0, this.row(top));
    const r1 = Math.min(this.rows - 1, this.row(bottom));
    this.begin();
    const found: number[] = [];
    for (let row = r0; row <= r1; row++) {
      // The part of the ray in this row of squares, and so the squares it goes through.
      let a = o.x;
      let b = ex;
      if (d.y !== 0) {
        const y = this.y0 + row * CELL;
        const t0 = clamp((y - SLACK - o.y) / d.y, 0, range);
        const t1 = clamp((y + CELL + SLACK - o.y) / d.y, 0, range);
        a = o.x + d.x * t0;
        b = o.x + d.x * t1;
      }
      const c0 = Math.max(0, this.col(Math.min(a, b) - SLACK));
      const c1 = Math.min(this.cols - 1, this.col(Math.max(a, b) + SLACK));
      for (let col = c0; col <= c1; col++) this.take(this.cells[row * this.cols + col]!, found);
    }
    return this.inOrder(found);
  }

  /** What may touch this box. */
  inBox(x0: number, y0: number, x1: number, y1: number): readonly T[] {
    if (this.all()) return this.items;
    const c0 = Math.max(0, this.col(x0));
    const c1 = Math.min(this.cols - 1, this.col(x1));
    const r1 = Math.min(this.rows - 1, this.row(y1));
    this.begin();
    const found: number[] = [];
    for (let row = Math.max(0, this.row(y0)); row <= r1; row++) {
      for (let col = c0; col <= c1; col++) {
        for (const i of this.cells[row * this.cols + col]!) {
          if (this.picked[i] === this.pick) continue;
          this.picked[i] = this.pick;
          const r = this.rectOf(this.items[i]!);
          if (r.x > x1 + SLACK || r.x + r.w < x0 - SLACK) continue;
          if (r.y > y1 + SLACK || r.y + r.h < y0 - SLACK) continue;
          found.push(i);
        }
      }
    }
    return this.inOrder(found);
  }

  private all(): boolean {
    return !simPerf.rectGrid || this.cells.length === 0;
  }

  private begin(): void {
    if (++this.pick < 0xffffffff) return;
    this.picked.fill(0);
    this.pick = 1;
  }

  private take(cell: readonly number[], found: number[]): void {
    for (const i of cell) {
      if (this.picked[i] === this.pick) continue;
      this.picked[i] = this.pick;
      found.push(i);
    }
  }

  private inOrder(found: number[]): readonly T[] {
    if (found.length > 1) found.sort(ascending);
    return found.map((i) => this.items[i]!);
  }

  private col(x: number): number {
    return Math.floor((x - this.x0) / CELL);
  }
  private row(y: number): number {
    return Math.floor((y - this.y0) / CELL);
  }
}

const ascending = (a: number, b: number): number => a - b;
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

const grids = new WeakMap<readonly unknown[], RectGrid<never>>();

/** The grid over a list, made once per list (again if it grew). */
export function gridOver<T extends object>(
  items: readonly T[],
  rectOf: (item: T) => Rect,
): RectGrid<T> {
  let grid = grids.get(items) as unknown as RectGrid<T> | undefined;
  if (!grid || grid.count !== items.length) {
    grid = new RectGrid(items, rectOf);
    grids.set(items, grid as unknown as RectGrid<never>);
  }
  return grid;
}

const itself = (r: Rect): Rect => r;

/** The map's walls near a place or along a ray. */
export function wallGrid<R extends Rect>(walls: readonly R[]): RectGrid<R> {
  return gridOver(walls, itself as (r: R) => Rect);
}
