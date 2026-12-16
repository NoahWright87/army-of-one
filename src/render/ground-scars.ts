import { GROUND, isGroundKind } from '../content/ground';
import { hash01 } from '../sim/core/hash';
import type { BlastEvent } from '../sim/events';
import { rectContains, type MapDef } from '../sim/world/map';

const CELL_SIZE = 64;
const MAX_SIZE = 112;
export const MAX_VISIBLE_SCARS = 32;
const EMPTY: readonly GroundScar[] = [];

export interface GroundScar {
  tick: number;
  x: number;
  y: number;
  size: number;
  rotation: number;
  crater: boolean;
}

interface ScarCell {
  col: number;
  row: number;
  scorch?: GroundScar;
  crater?: GroundScar;
}

/** One mark per cell. Keep both dates so a later crater can replace a scorch reversibly. */
export class GroundScarIndex {
  private readonly cells = new Map<number, ScarCell>();
  private readonly cols: number;
  private readonly rows: number;
  private left = -1;
  private right = -1;
  private top = -1;
  private bottom = -1;
  private from = Infinity;
  private until = -Infinity;
  private visible: readonly GroundScar[] = [];

  constructor(
    private readonly map: Pick<MapDef, 'width' | 'height' | 'ground' | 'water' | 'bounds'>,
  ) {
    this.cols = Math.ceil(map.width / CELL_SIZE);
    this.rows = Math.ceil(map.height / CELL_SIZE);
  }

  add(event: BlastEvent): void {
    const { x, y, radius, tick } = event;
    const { width, height, ground, water, bounds } = this.map;
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const tile = ground?.rows[Math.floor(y / ground.cellSize)]?.[Math.floor(x / ground.cellSize)];
    if (tile && isGroundKind(tile) && !GROUND[tile].passable) return;
    if (water.some((rect) => rectContains(rect, event))) return;
    if (bounds?.some((rect) => rectContains(rect, event))) return;
    const heavy =
      event.kind !== 'grenadeExploded' || event.mortar === true || event.crater === true;
    const crater = event.crater === true || (heavy && (!tile || 'GDMSHNUOT'.includes(tile)));
    const col = Math.floor(x / CELL_SIZE);
    const row = Math.floor(y / CELL_SIZE);
    const key = row * this.cols + col;
    const cell = this.cells.get(key) ?? { col, row };
    const slot = crater ? 'crater' : 'scorch';
    if (cell[slot] && cell[slot].tick <= tick) return;
    if (!crater && cell.crater && cell.crater.tick <= tick) return;
    cell[slot] = {
      x,
      y,
      tick,
      crater,
      size: Math.max(28, Math.min(MAX_SIZE, radius * (heavy ? 1.2 : 0.85))),
      rotation: hash01(event.id) * Math.PI * 2,
    };
    this.cells.set(key, cell);
    this.until = -Infinity;
  }

  /** Stable selection while the viewport and the visible history remain in the same interval. */
  query(
    tick: number,
    view: { x: number; y: number; width: number; height: number },
  ): readonly GroundScar[] {
    if (!this.cells.size) return EMPTY;
    // A mark can reach into the viewport from a neighboring cell. Pad by its rotated radius.
    const pad = MAX_SIZE / Math.SQRT2;
    const left = Math.max(0, Math.floor((view.x - pad) / CELL_SIZE));
    const right = Math.min(this.cols - 1, Math.floor((view.x + view.width + pad) / CELL_SIZE));
    const top = Math.max(0, Math.floor((view.y - pad) / CELL_SIZE));
    const bottom = Math.min(this.rows - 1, Math.floor((view.y + view.height + pad) / CELL_SIZE));
    if (
      left === this.left &&
      right === this.right &&
      top === this.top &&
      bottom === this.bottom &&
      tick >= this.from &&
      tick < this.until
    )
      return this.visible;

    this.left = left;
    this.right = right;
    this.top = top;
    this.bottom = bottom;
    this.from = -Infinity;
    this.until = Infinity;
    const width = right - left + 1;
    const height = bottom - top + 1;
    if (width <= 0 || height <= 0) return (this.visible = EMPTY);

    // At wide zoom, share the draw budget across the viewport so the scars stay distributed.
    const spread = width * height > MAX_VISIBLE_SCARS && this.cells.size > MAX_VISIBLE_SCARS;
    const bandsX = Math.min(
      width,
      MAX_VISIBLE_SCARS,
      Math.max(1, Math.round(Math.sqrt((MAX_VISIBLE_SCARS * width) / height))),
    );
    const bandsY = Math.min(height, Math.floor(MAX_VISIBLE_SCARS / bandsX));
    const selected: GroundScar[] = [];
    const check = (scar: GroundScar | undefined) => {
      if (!scar) return;
      if (scar.tick <= tick) this.from = Math.max(this.from, scar.tick);
      else this.until = Math.min(this.until, scar.tick);
    };
    const visit = (cell: ScarCell) => {
      check(cell.crater);
      check(cell.scorch);
      const mark = cell.crater && cell.crater.tick <= tick ? cell.crater : cell.scorch;
      if (!mark || mark.tick > tick) return;
      if (!spread) {
        selected.push(mark);
        return;
      }
      const col = Math.floor(((cell.col - left) * bandsX) / width);
      const row = Math.floor(((cell.row - top) * bandsY) / height);
      const i = row * bandsX + col;
      const current = selected[i];
      if (!current || (mark.crater && !current.crater)) {
        selected[i] = mark;
      } else if (mark.crater === current.crater) {
        const x = (left + ((col + 0.5) * width) / bandsX) * CELL_SIZE;
        const y = (top + ((row + 0.5) * height) / bandsY) * CELL_SIZE;
        if ((mark.x - x) ** 2 + (mark.y - y) ** 2 < (current.x - x) ** 2 + (current.y - y) ** 2) {
          selected[i] = mark;
        }
      }
    };
    if (width * height <= this.cells.size) {
      for (let row = top; row <= bottom; row++) {
        for (let col = left; col <= right; col++) {
          const cell = this.cells.get(row * this.cols + col);
          if (cell) visit(cell);
        }
      }
    } else {
      for (const cell of this.cells.values()) {
        if (cell.col >= left && cell.col <= right && cell.row >= top && cell.row <= bottom) {
          visit(cell);
        }
      }
    }
    return (this.visible = spread ? selected.filter(Boolean) : selected);
  }
}
