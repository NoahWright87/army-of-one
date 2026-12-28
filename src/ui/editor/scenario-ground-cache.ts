import { type GroundKind } from '../../content/ground';
import {
  edgeFrame,
  type TerrainAtlas,
  type TerrainImages,
} from '../../render/terrain/transition-atlas';
import { drawPaintedFeatures } from '../../render/terrain/concealment-art';
import { canvasConcealmentPainter } from '../../render/terrain/concealment-canvas';
import { terrainEdges, terrainSurfaceRows } from '../../render/terrain/transition-rules';

const CHUNK = 16;
const CACHE_BYTES = 64 * 1024 * 1024;

interface GroundChunk {
  canvas: HTMLCanvasElement;
  rows: readonly string[];
}

/** Tiles: `right` and `bottom` are one past the last. */
export interface CellBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Edges blend with the next tile, and leaves and stones there reach one tile further. */
const REACH = 2;

/** The tiles that look different once `a` has become `b` (same size), or null: none. */
function changedCells(
  a: readonly string[],
  b: readonly string[],
  within: CellBounds,
): CellBounds | null {
  let out: CellBounds | null = null;
  for (let y = Math.max(0, within.top); y < Math.min(b.length, within.bottom); y++) {
    const from = a[y];
    const to = b[y]!;
    if (from === to) continue;
    for (let x = Math.max(0, within.left); x < Math.min(to.length, within.right); x++) {
      if (from?.[x] === to[x]) continue;
      out = union(out, { left: x, top: y, right: x + 1, bottom: y + 1 });
    }
  }
  return out;
}

export function union(a: CellBounds | null, b: CellBounds | null): CellBounds | null {
  if (!a || !b) return a ?? b;
  return {
    left: Math.min(a.left, b.left),
    top: Math.min(a.top, b.top),
    right: Math.max(a.right, b.right),
    bottom: Math.max(a.bottom, b.bottom),
  };
}

export const grown = (r: CellBounds, by: number): CellBounds => ({
  left: r.left - by,
  top: r.top - by,
  right: r.right + by,
  bottom: r.bottom + by,
});

function overlap(a: CellBounds, b: CellBounds): CellBounds | null {
  const out = {
    left: Math.max(a.left, b.left),
    top: Math.max(a.top, b.top),
    right: Math.min(a.right, b.right),
    bottom: Math.min(a.bottom, b.bottom),
  };
  return out.left < out.right && out.top < out.bottom ? out : null;
}

/** Rasterize small, reusable parts of the map at the detail the viewport can display. */
export class ScenarioGroundCache {
  private textures: { images: TerrainImages; atlas: TerrainAtlas } | null = null;
  /** The soil under bushes and rocks, for each version of the ground still in use. */
  private readonly surfaces = new WeakMap<readonly string[], readonly string[]>();
  private readonly chunks = new Map<string, GroundChunk>();

  constructor(private readonly fallback: ReadonlyMap<GroundKind, HTMLCanvasElement>) {}

  setTextures(images: TerrainImages, atlas: TerrainAtlas): void {
    this.textures = { images, atlas };
    this.chunks.clear();
  }

  private surface(rows: readonly string[]): readonly string[] {
    let resolved = this.surfaces.get(rows);
    if (!resolved) this.surfaces.set(rows, (resolved = terrainSurfaceRows(rows)));
    return resolved;
  }

  /** Which tiles to draw again when the ground goes from `a` to `b`. Null: none. */
  changed(
    a: readonly string[],
    b: readonly string[],
    within: CellBounds = { left: 0, top: 0, right: b[0]!.length, bottom: b.length },
  ): CellBounds | null {
    if (a === b) return null;
    const cells = union(
      changedCells(a, b, within),
      // Taking away a bush's last grass can change the soil under the whole thicket.
      changedCells(this.surface(a), this.surface(b), within),
    );
    return cells && grown(cells, REACH);
  }

  draw(
    ctx: CanvasRenderingContext2D,
    rows: readonly string[],
    screenScale: number,
    bounds: CellBounds,
  ): void {
    const pixels = Math.max(4, Math.min(64, 2 ** Math.ceil(Math.log2(screenScale))));
    const cols = rows[0]!.length;
    for (let y = Math.floor(bounds.top / CHUNK) * CHUNK; y < bounds.bottom; y += CHUNK) {
      for (let x = Math.floor(bounds.left / CHUNK) * CHUNK; x < bounds.right; x += CHUNK) {
        const w = Math.min(CHUNK, cols - x);
        const h = Math.min(CHUNK, rows.length - y);
        const key = `${pixels}:${x}:${y}`; // zooming back finds the old ones
        let chunk = this.chunks.get(key);
        const all = { left: x, top: y, right: x + w, bottom: y + h };
        if (chunk && (chunk.canvas.width !== w * pixels || chunk.canvas.height !== h * pixels))
          chunk = undefined;
        if (!chunk) {
          chunk = { canvas: document.createElement('canvas'), rows };
          chunk.canvas.width = w * pixels;
          chunk.canvas.height = h * pixels;
          this.paintCells(chunk.canvas, rows, x, y, pixels, all);
        } else if (chunk.rows !== rows) {
          // Only the tiles near what was painted.
          const cells = this.changed(chunk.rows, rows, grown(all, REACH));
          const mine = cells && overlap(cells, all);
          if (mine) this.paintCells(chunk.canvas, rows, x, y, pixels, mine);
          chunk.rows = rows;
        }
        this.chunks.delete(key);
        this.chunks.set(key, chunk);
        ctx.drawImage(chunk.canvas, x, y, w, h);
      }
    }
    // Keep the current viewport cached even when a very large map is fully zoomed out.
    const visibleChunks =
      (Math.ceil(bounds.right / CHUNK) - Math.floor(bounds.left / CHUNK)) *
      (Math.ceil(bounds.bottom / CHUNK) - Math.floor(bounds.top / CHUNK));
    let bytes = 0;
    for (const c of this.chunks.values()) bytes += c.canvas.width * c.canvas.height * 4;
    for (const [key, c] of this.chunks) {
      if (bytes <= CACHE_BYTES || this.chunks.size <= visibleChunks) break;
      bytes -= c.canvas.width * c.canvas.height * 4;
      this.chunks.delete(key);
    }
  }

  /** Draws `cells` of the chunk whose corner is at (x, y). */
  private paintCells(
    canvas: HTMLCanvasElement,
    rows: readonly string[],
    x: number,
    y: number,
    pixels: number,
    cells: CellBounds,
  ): void {
    const resolved = this.surface(rows);
    const ctx = canvas.getContext('2d')!;
    ctx.save();
    ctx.beginPath();
    ctx.rect(
      (cells.left - x) * pixels,
      (cells.top - y) * pixels,
      (cells.right - cells.left) * pixels,
      (cells.bottom - cells.top) * pixels,
    );
    ctx.clip();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (let row = cells.top; row < cells.bottom; row++) {
      for (let col = cells.left; col < cells.right; col++) {
        const kind = resolved[row]![col] as GroundKind;
        const dx = (col - x) * pixels;
        const dy = (row - y) * pixels;
        const texture = this.textures?.images[kind];
        if (texture)
          ctx.drawImage(texture, (col & 1) * 64, (row & 1) * 64, 64, 64, dx, dy, pixels, pixels);
        else ctx.drawImage(this.fallback.get(kind)!, dx, dy, pixels, pixels);

        const atlas = this.textures?.atlas;
        if (!atlas) continue;
        for (const edge of terrainEdges(resolved, col, row)) {
          const frame = atlas.frames.get(edgeFrame(edge.kind, edge.style, edge.mask, col, row));
          if (frame)
            ctx.drawImage(atlas.canvas, frame.x, frame.y, frame.w, frame.h, dx, dy, pixels, pixels);
        }
      }
    }
    ctx.translate(-x * pixels, -y * pixels);
    drawPaintedFeatures(canvasConcealmentPainter(ctx), rows, pixels, cells);
    ctx.restore();
  }
}
