/**
 * (PHASE13-b) Rotating and flipping blocks ([D82]): 8 orientations. Orientation `o` is
 * `rot + 4 * flip`: first mirror left↔right if `flip`, then turn `rot` quarter turns clockwise.
 * Edges are just the turned tiles ([D101]), so nothing else needs turning. (PHASE22) Blocks may
 * be any width × height: an odd number of quarter turns swaps them ([D165]).
 */
import { BLOCK_CELLS } from '../content/ground';
import { isRectItem, type BlockDef, type BlockItem, type CellPoint, type CellRect } from './block';

export type Orientation = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
export const ORIENTATIONS: readonly Orientation[] = [0, 1, 2, 3, 4, 5, 6, 7];

const N = BLOCK_CELLS;

/** A block point (cells, continuous) under orientation `o`, in a `w` × `h` block. */
export function orientPoint([x, y]: CellPoint, o: Orientation, w = N, h = w): CellPoint {
  let px = o >= 4 ? w - x : x;
  let py = y;
  let height = h;
  for (let i = 0; i < o % 4; i++) {
    [px, py] = [height - py, px];
    // The block is now on its side: its height is the old width.
    height = height === h ? w : h;
  }
  return [px, py];
}

/** Facing in degrees (clockwise from east) under orientation `o`. */
export function orientFacing(deg: number, o: Orientation): number {
  let d = o >= 4 ? 180 - deg : deg;
  d += 90 * (o % 4);
  return ((d % 360) + 360) % 360;
}

export function orientRect([x, y, w, h]: CellRect, o: Orientation, bw = N, bh = bw): CellRect {
  const [ax, ay] = orientPoint([x, y], o, bw, bh);
  const [bx, by] = orientPoint([x + w, y + h], o, bw, bh);
  return [Math.min(ax, bx), Math.min(ay, by), Math.abs(bx - ax), Math.abs(by - ay)];
}

export function orientBlock(block: BlockDef, o: Orientation): BlockDef {
  if (o === 0) return block;
  const W = block.ground[0]?.length ?? N;
  const H = block.ground.length;
  const side = o % 2 === 1;
  const turnRows = (rows: readonly string[]) => {
    const turned = Array.from({ length: side ? W : H }, () => new Array<string>(side ? H : W));
    for (let r = 0; r < H; r++) {
      for (let c = 0; c < W; c++) {
        const [x, y] = orientPoint([c + 0.5, r + 0.5], o, W, H);
        turned[Math.floor(y)]![Math.floor(x)] = rows[r]![c]!;
      }
    }
    return turned.map((r) => r.join(''));
  };
  const orientPoint_ = (p: CellPoint) => orientPoint(p, o, W, H);
  const orientRect_ = (r: CellRect) => orientRect(r, o, W, H);
  const items = block.items.map((it): BlockItem => {
    if (it.kind === 'ladder') {
      // Its ends are fractions of its rect: turn them with it.
      const rect = orientRect_(it.rect);
      const [x, y, w, h] = it.rect;
      const end = ([fx, fy]: CellPoint): CellPoint => {
        const [px, py] = orientPoint_([x + fx * w, y + fy * h]);
        return [(px - rect[0]) / rect[2], (py - rect[1]) / rect[3]];
      };
      return { ...it, rect, bottom: end(it.bottom), top: end(it.top) };
    }
    if (it.kind === 'cue') {
      return {
        ...it,
        rect: orientRect_(it.rect),
        ...(it.stand ? { stand: orientPoint_(it.stand) } : {}),
      };
    }
    if (isRectItem(it)) {
      const turned = { ...it, rect: orientRect_(it.rect) };
      return 'facing' in turned && turned.facing !== undefined
        ? { ...turned, facing: orientFacing(turned.facing, o) }
        : turned;
    }
    const at = orientPoint_(it.at);
    if ((it.kind === 'entrance' || it.kind === 'spawn') && it.arrival?.line) {
      // (PHASE25) The entry line turns with the block.
      return { ...it, at, arrival: { ...it.arrival, line: it.arrival.line.map(orientPoint_) } };
    }
    return 'facing' in it && it.facing !== undefined
      ? { ...it, at, facing: orientFacing(it.facing, o) }
      : { ...it, at };
  });
  return {
    ...block,
    ground: turnRows(block.ground),
    ...(block.mist ? { mist: turnRows(block.mist) } : {}),
    ...(block.heights ? { heights: turnRows(block.heights) } : {}),
    items,
  };
}
