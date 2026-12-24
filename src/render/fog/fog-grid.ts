/**
 * How dark each spot on screen is, and how that changes over time ([D242]): light comes on
 * quickly and fades out slowly. A small grid pinned to the world (it moves in whole cells), so
 * panning the camera never smears it. No drawing, no Phaser.
 */
export interface GridPlace {
  /** World units per cell. */
  cell: number;
  /** The first cell, in cells from the world's corner. */
  cx: number;
  cy: number;
  cols: number;
  rows: number;
}

/** Cell sizes come in steps, so a small zoom keeps the grid as it is. */
const STEP = 1.12;

/** The grid that covers a window, with about `texels` cells along its longer side. */
export function placeGrid(
  w: { x0: number; y0: number; x1: number; y1: number },
  texels: number,
): GridPlace {
  const width = w.x1 - w.x0;
  const height = w.y1 - w.y0;
  const need = Math.max(width, height) / texels;
  const cell = Math.pow(STEP, Math.ceil(Math.log(need) / Math.log(STEP) - 1e-6));
  return {
    cell,
    cx: Math.floor(w.x0 / cell),
    cy: Math.floor(w.y0 / cell),
    // Whatever the zoom, the same number of cells: the picture isn't resized while it changes.
    cols: cellsFor(width / need),
    rows: cellsFor(height / need),
  };
}

/** One to spare for lining up with the world, in round numbers so it rarely changes. */
function cellsFor(n: number): number {
  return 8 * Math.ceil((n + 1.001) / 8);
}

export class FogGrid {
  place: GridPlace = { cell: 1, cx: 0, cy: 0, cols: 0, rows: 0 };
  /** 0 clear … 1 black, row by row. */
  dark = new Float32Array(0);
  private spare = new Float32Array(0);
  private soft = new Float32Array(0);
  private fresh = true;

  /** Forget what was on screen: the next `fade` is instant. */
  reset(): void {
    this.fresh = true;
  }

  /** Is this window (all of it) on the grid? */
  covers(w: { x0: number; y0: number; x1: number; y1: number }): boolean {
    const { cell, cx, cy, cols, rows } = this.place;
    return (
      w.x0 >= cx * cell &&
      w.y0 >= cy * cell &&
      w.x1 <= (cx + cols) * cell &&
      w.y1 <= (cy + rows) * cell
    );
  }

  /** Moves the grid, keeping the darkness of the spots still on it. NaN: not known yet. */
  moveTo(p: GridPlace): void {
    const o = this.place;
    if (
      o.cell === p.cell &&
      o.cx === p.cx &&
      o.cy === p.cy &&
      o.cols === p.cols &&
      o.rows === p.rows
    )
      return;
    const n = p.cols * p.rows;
    const old = this.dark;
    const to = this.spare.length === n ? this.spare : new Float32Array(n);
    to.fill(NaN);
    const k = p.cell / o.cell;
    for (let y = 0; y < p.rows; y++) {
      const oy = Math.floor((p.cy + y + 0.5) * k) - o.cy;
      if (oy < 0 || oy >= o.rows) continue;
      for (let x = 0; x < p.cols; x++) {
        const ox = Math.floor((p.cx + x + 0.5) * k) - o.cx;
        if (ox >= 0 && ox < o.cols) to[y * p.cols + x] = old[oy * o.cols + ox]!;
      }
    }
    this.spare = old;
    this.dark = to;
    this.place = p;
  }

  /**
   * Moves every cell toward how dark it should be now: the alpha of `rgba` (this grid's size),
   * its edges softened over `blur` cells each way. `up` / `down`: the most it may darken / lighten.
   */
  fade(rgba: Uint8ClampedArray, blur: number, up: number, down: number): void {
    const { cols, rows } = this.place;
    const { dark } = this;
    const n = dark.length;
    if (this.soft.length !== n) this.soft = new Float32Array(n);
    const soft = this.soft;
    const r = Math.max(0, Math.floor(blur));
    // Two running averages: along the rows, then down the columns.
    const k = 1 / (255 * (2 * r + 1));
    for (let y = 0; y < rows; y++) {
      const row = y * cols;
      let sum = 0;
      for (let i = -r; i <= r; i++) sum += rgba[4 * (row + clamp(i, cols)) + 3]!;
      for (let x = 0; x < cols; x++) {
        soft[row + x] = sum * k;
        sum +=
          rgba[4 * (row + Math.min(cols - 1, x + r + 1)) + 3]! -
          rgba[4 * (row + Math.max(0, x - r)) + 3]!;
      }
    }
    const share = 1 / (2 * r + 1);
    const fresh = this.fresh;
    this.fresh = false;
    for (let x = 0; x < cols; x++) {
      let sum = 0;
      for (let i = -r; i <= r; i++) sum += soft[clamp(i, rows) * cols + x]!;
      for (let y = 0; y < rows; y++) {
        const i = y * cols + x;
        const want = sum * share;
        const was = dark[i]!;
        if (fresh || was !== was) dark[i] = want;
        else dark[i] = want > was ? Math.min(want, was + up) : Math.max(want, was - down);
        sum +=
          soft[Math.min(rows - 1, y + r + 1) * cols + x]! - soft[Math.max(0, y - r) * cols + x]!;
      }
    }
  }

  /** How dark a spot is, or 0 off the grid. */
  darkAt(x: number, y: number): number {
    const { cell, cx, cy, cols, rows } = this.place;
    const gx = Math.floor(x / cell) - cx;
    const gy = Math.floor(y / cell) - cy;
    if (gx < 0 || gy < 0 || gx >= cols || gy >= rows) return 0;
    return this.dark[gy * cols + gx] || 0;
  }
}

function clamp(i: number, n: number): number {
  return i < 0 ? 0 : i >= n ? n - 1 : i;
}
