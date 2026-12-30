/**
 * (PHASE13) Growing a board of blocks from both ends ([D101], [D102]).
 *
 * 1. The enemy HQ goes in the top row and the player's start in the bottom row (blocks marked
 *    with those roles; otherwise the likeliest stand-ins). Either may be a big block.
 * 2. (PHASE22, [D166]) Big blocks next, biggest first: each at a seeded spot where every edge it
 *    shares with what's placed matches, and every empty neighbour still has a 1 × 1 block that
 *    fits. A size keeps going until none of its blocks fits anywhere (or hits its max copies,
 *    [D167]). No cap on how much of the board they cover: that's the designer's call.
 * 3. Then the two sides take turns (the enemy `grow.enemyShare` of them): each fills one empty
 *    cell next to its own blocks (the one with the fewest blocks that could fit first), with a
 *    1 × 1 block, in one of its 8 orientations, whose edges match every placed neighbour tile for
 *    tile ([D101]) and that leaves every empty neighbour something that fits (look-ahead).
 *    Concrete spreads from the HQ, grass from the start; in the middle they need transition
 *    blocks to meet.
 * 4. A cell nothing fits clears the neighbours boxing it in and they grow again (a few tries
 *    per cell; a whole big block only when no small neighbour can go, [D170]). Only then is the
 *    block whose edge tiles agree best used, and logged.
 * 5. Fit is judged at the end, seam by seam (not inside a big block).
 *
 * Big blocks sit on the board as slot-sized slices (`big.ts`), so everything after growing
 * works one slot at a time.
 *
 * `connect` then cuts a path where the map has none: water becomes a bridge, rocks a pass,
 * walls a breach ([D102]). The search prefers open ground, so it only cuts where it must.
 *
 * Pure and deterministic: same blocks and seed → same board.
 */
import { BLOCK_CELLS, GROUND, isGroundKind, type GroundKind } from '../content/ground';
import { BLOCK_TUNING } from '../content/tuning';
import { nextFloat, type RngState } from '../sim/core/rng';
import { sliceBlock } from './big';
import { DEFAULT_MAX_COUNT, blockSlots, isRectItem, type BlockDef, type Side } from './block';
import { boardSteps, cutRamps, tooSteep, withHeights } from './heights';
import { EdgeMatcher, edgesMatch, OPPOSITE, SIDE_LIST, sidePassable, sideProfiles } from './edges';
import { ORIENTATIONS, orientBlock, type Orientation } from './transform';

/** A block placed on the board (for a big block: one of its slices). */
export interface GrownCell {
  block: BlockDef;
  o: Orientation;
  /** Turned and flipped, with any cuts painted in: what's actually played (one slot of it). */
  placed: BlockDef;
  edges: Record<Side, string>;
  fit: 'exact' | 'loose';
  side: 'enemy' | 'player';
  /**
   * (PHASE22) Part of a big block: `id` numbers the placement, (`r`, `c`) is its north-west
   * slot, `w` × `h` its size in slots and (`sr`, `sc`) this slice within it.
   */
  big?: { id: number; r: number; c: number; w: number; h: number; sr: number; sc: number };
}

interface Slice {
  placed: BlockDef;
  edges: Record<Side, string>;
}

interface Candidate {
  block: BlockDef;
  o: Orientation;
  /** Size in slots (1 × 1 for a classic block). */
  w: number;
  h: number;
  /** [slot row][slot col]. */
  slices: Slice[][];
  /** The north-west slice (the whole of a 1 × 1 block). */
  placed: BlockDef;
  edges: Record<Side, string>;
}

function candidates(block: BlockDef): Candidate[] {
  return ORIENTATIONS.map((o) => {
    const turned = orientBlock(block, o);
    const { w, h } = blockSlots(turned);
    const slices = sliceBlock(turned).map((row) =>
      row.map((placed) => ({ placed, edges: sideProfiles(placed) })),
    );
    return { block, o, w, h, slices, placed: slices[0]![0]!.placed, edges: slices[0]![0]!.edges };
  });
}

/** Every block in every orientation, with its edges read once. */
export class Palette {
  readonly all: Candidate[];
  readonly starts: Candidate[];
  readonly hqs: Candidate[];
  /** 1 × 1 blocks with no role: what fills the board. */
  readonly fill: Candidate[];
  /** (PHASE22) Blocks bigger than one slot, biggest first. */
  readonly big: Candidate[];
  readonly matcher = new EdgeMatcher();

  constructor(pool: readonly BlockDef[]) {
    this.all = pool.flatMap(candidates);
    const small = this.all.filter((c) => c.w === 1 && c.h === 1);
    const hasObjective = (b: BlockDef) => b.items.some((i) => i.kind === 'objective');
    const marked = (role: 'start' | 'hq') => this.all.filter((c) => c.block.role === role);
    this.hqs = marked('hq').length ? marked('hq') : small.filter((c) => hasObjective(c.block));
    // A start must open to the south (where the player comes in).
    const starts = marked('start').length ? marked('start') : small;
    this.starts = starts.filter((c) => c.slices[c.h - 1]!.some((s) => sidePassable(s.edges.s)));
    this.big = this.all
      .filter((c) => !c.block.role && c.w * c.h > 1)
      .sort((a, b) => b.w * b.h - a.w * a.h);
    let fill = small.filter((c) => !c.block.role);
    if (fill.length === 0) fill = small;
    // Only big blocks in the pool: their slices stand in as 1 × 1 blocks.
    if (fill.length === 0) {
      fill = this.all.flatMap((c) =>
        c.slices.flat().map((s) => ({ ...c, w: 1, h: 1, slices: [[s]], ...s })),
      );
    }
    this.fill = fill;
  }
}

export interface GrowOptions {
  rows: number;
  cols: number;
  /** The enemy side's share of the turns (default `BLOCK_TUNING.grow.enemyShare`). */
  enemyShare?: number;
}

export function growBoard(
  palette: Palette,
  opts: GrowOptions,
  rng: RngState,
): { grid: GrownCell[][]; warnings: string[] } {
  const { rows, cols } = opts;
  const grid: (GrownCell | null)[][] = Array.from({ length: rows }, () =>
    new Array<GrownCell | null>(cols).fill(null),
  );
  const m = palette.matcher;
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(nextFloat(rng) * xs.length)]!;
  const middle = (n: number) =>
    Math.floor(n / 2) + (n > 2 ? Math.floor(nextFloat(rng) * 3) - 1 : 0);
  const share = opts.enemyShare ?? BLOCK_TUNING.grow.enemyShare;

  // (PHASE22) Copies placed so far, per block ([D167]).
  const copies = new Map<BlockDef, number>();
  const canUse = (b: BlockDef) => (copies.get(b) ?? 0) < (b.maxCount ?? DEFAULT_MAX_COUNT);

  // Candidate sets as bitsets over the fill palette, so look-ahead is cheap.
  const fill = palette.fill;
  const words = (fill.length + 31) >>> 5;
  const wantCache = new Map<string, Uint32Array>();
  /** Fill candidates whose `side` edge matches `edge` (a neighbour's edge on that side). */
  const want = (side: Side, edge: string): Uint32Array => {
    const key = `${side}|${edge}`;
    let set = wantCache.get(key);
    if (!set) {
      set = new Uint32Array(words);
      for (let i = 0; i < fill.length; i++) {
        if (m.match(fill[i]!.edges[side], edge)) set[i >>> 5]! |= 1 << (i & 31);
      }
      wantCache.set(key, set);
    }
    return set;
  };
  const all = new Uint32Array(words);
  for (let i = 0; i < fill.length; i++) all[i >>> 5]! |= 1 << (i & 31);

  const inBoard = (r: number, c: number) => r >= 0 && c >= 0 && r < rows && c < cols;
  const neighbours = (r: number, c: number) =>
    SIDE_LIST.flatMap((side) => {
      const [nr, nc] = step(r, c, side);
      const cell = grid[nr]?.[nc];
      return cell ? [{ side, cell, r: nr, c: nc }] : [];
    });
  const emptyNeighbours = (r: number, c: number) =>
    SIDE_LIST.flatMap((side) => {
      const [nr, nc] = step(r, c, side);
      return inBoard(nr, nc) && !grid[nr]![nc] ? [{ side, r: nr, c: nc }] : [];
    });
  /** Fill candidates that match every placed neighbour of (r, c). */
  const domain = (r: number, c: number): Uint32Array => {
    const d = all.slice();
    for (const { side, cell } of neighbours(r, c)) {
      const w = want(side, cell.edges[OPPOSITE[side]]);
      for (let k = 0; k < words; k++) d[k]! &= w[k]!;
    }
    return d;
  };
  const members = (d: Uint32Array) => {
    const out: number[] = [];
    for (let i = 0; i < fill.length; i++) if (d[i >>> 5]! & (1 << (i & 31))) out.push(i);
    return out;
  };
  const size = (d: Uint32Array) => {
    let n = 0;
    for (let k = 0; k < words; k++) {
      let x = d[k]!;
      while (x) {
        x &= x - 1;
        n++;
      }
    }
    return n;
  };
  const overlaps = (a: Uint32Array, b: Uint32Array) => {
    for (let k = 0; k < words; k++) if (a[k]! & b[k]!) return true;
    return false;
  };

  let placements = 0;
  /** Puts a candidate (any size) with its north-west slot at (r, c). */
  const set = (r: number, c: number, cand: Candidate, side: GrownCell['side']) => {
    copies.set(cand.block, (copies.get(cand.block) ?? 0) + 1);
    const id = ++placements;
    cand.slices.forEach((row, sr) =>
      row.forEach((slice, sc) => {
        grid[r + sr]![c + sc] = {
          block: cand.block,
          o: cand.o,
          placed: slice.placed,
          edges: slice.edges,
          fit: 'exact',
          side,
          ...(cand.w * cand.h > 1 ? { big: { id, r, c, w: cand.w, h: cand.h, sr, sc } } : {}),
        };
      }),
    );
  };
  /** Takes the block at (r, c) off the board (all of a big block). */
  const clear = (r: number, c: number) => {
    const cell = grid[r]?.[c];
    if (!cell) return;
    copies.set(cell.block, Math.max(0, (copies.get(cell.block) ?? 0) - 1));
    if (!cell.big) {
      grid[r]![c] = null;
      return;
    }
    const b = cell.big;
    for (let y = b.r; y < b.r + b.h; y++) for (let x = b.c; x < b.c + b.w; x++) grid[y]![x] = null;
  };
  /** Each fitting block equally likely, then one of its fitting orientations. */
  const choose = (cands: readonly Candidate[]): Candidate | null => {
    const blocks = [...new Set(cands.map((x) => x.block))].filter(canUse);
    if (blocks.length === 0) return null;
    const block = pick(blocks);
    return pick(cands.filter((x) => x.block === block));
  };

  /**
   * Can `cand` go with its north-west slot at (r, c)? Its slots must be empty, every edge it
   * shares with a placed block must match, and every empty neighbour must keep a 1 × 1 option.
   */
  const fits = (r: number, c: number, cand: Candidate): boolean => {
    if (!inBoard(r, c) || !inBoard(r + cand.h - 1, c + cand.w - 1)) return false;
    for (let sr = 0; sr < cand.h; sr++)
      for (let sc = 0; sc < cand.w; sc++) if (grid[r + sr]![c + sc]) return false;
    for (let sr = 0; sr < cand.h; sr++) {
      for (let sc = 0; sc < cand.w; sc++) {
        const slice = cand.slices[sr]![sc]!;
        for (const side of SIDE_LIST) {
          const [nr, nc] = step(r + sr, c + sc, side);
          const inside = nr >= r && nr < r + cand.h && nc >= c && nc < c + cand.w;
          if (inside || !inBoard(nr, nc)) continue;
          const other = grid[nr]![nc];
          if (other) {
            if (!m.match(slice.edges[side], other.edges[OPPOSITE[side]])) return false;
          } else if (!overlaps(domain(nr, nc), want(OPPOSITE[side], slice.edges[side]))) {
            return false;
          }
        }
      }
    }
    return true;
  };

  // 1. The two ends (never cleared by repairs).
  const anchors = new Set<string>();
  const anchor = (row: 'top' | 'bottom', from: readonly Candidate[], side: GrownCell['side']) => {
    // The column is drawn before the block (keeps boards of 1 × 1 blocks as they were).
    const mid = middle(cols);
    const usable = from.filter((x) => x.h <= rows && x.w <= cols);
    const cand = choose(usable.length ? usable : palette.fill);
    if (!cand) return;
    const r = row === 'top' ? 0 : rows - cand.h;
    const c = Math.max(0, Math.min(cols - cand.w, mid - Math.floor((cand.w - 1) / 2)));
    for (let sr = 0; sr < cand.h; sr++)
      for (let sc = 0; sc < cand.w; sc++) if (grid[r + sr]![c + sc]) return; // no room left
    set(r, c, cand, side);
    for (let sr = 0; sr < cand.h; sr++)
      for (let sc = 0; sc < cand.w; sc++) anchors.add(`${r + sr},${c + sc}`);
  };
  anchor('top', palette.hqs.length ? palette.hqs : palette.all, 'enemy');
  anchor('bottom', palette.starts.length ? palette.starts : palette.all, 'player');

  // 2. Big blocks, biggest first ([D166]).
  const sideAt = (r: number, h: number): GrownCell['side'] =>
    (r + h / 2) / rows < share ? 'enemy' : 'player';
  const areas = [...new Set(palette.big.map((x) => x.w * x.h))];
  for (const area of areas) {
    let blocks = [...new Set(palette.big.filter((x) => x.w * x.h === area).map((x) => x.block))];
    while (blocks.length) {
      blocks = blocks.filter(canUse);
      if (!blocks.length) break;
      const block = pick(blocks);
      const options: { r: number; c: number; cand: Candidate }[] = [];
      for (const cand of palette.big) {
        if (cand.block !== block) continue;
        for (let r = 0; r + cand.h <= rows; r++)
          for (let c = 0; c + cand.w <= cols; c++)
            if (fits(r, c, cand)) options.push({ r, c, cand });
      }
      if (!options.length) {
        blocks = blocks.filter((b) => b !== block);
        continue;
      }
      const at = pick(options);
      set(at.r, at.c, at.cand, sideAt(at.r, at.cand.h));
    }
  }

  /**
   * Fills (r, c): a 1 × 1 block matching every placed neighbour and leaving every empty
   * neighbour something that fits ([D101]). False at a dead end (nothing matches the
   * neighbours, or everything that does has used up its copies).
   */
  const fillCell = (r: number, c: number, side: GrownCell['side']): boolean => {
    const ids = members(domain(r, c)).filter((i) => canUse(fill[i]!.block));
    if (ids.length === 0) return false;
    const around = emptyNeighbours(r, c).map((e) => ({ ...e, d: domain(e.r, e.c) }));
    const safe = ids.filter((i) =>
      around.every((e) => overlaps(e.d, want(OPPOSITE[e.side], fill[i]!.edges[e.side]))),
    );
    const cand = choose((safe.length ? safe : ids).map((i) => fill[i]!));
    if (!cand) return false;
    set(r, c, cand, side);
    return true;
  };

  /** Last resort: the block whose edge tiles agree best with the neighbours, tile for tile. */
  const fallback = (r: number, c: number, side: GrownCell['side']) => {
    const near = neighbours(r, c);
    let best: Candidate[] = [];
    let bestScore = -1;
    // Blocks with copies left first; if every one is used up, any block will do.
    const usable = fill.filter((x) => canUse(x.block));
    for (const cand of usable.length ? usable : fill) {
      let sc = 0;
      for (const { side: sd, cell } of near) {
        sc += tileAgreement(cand.edges[sd], cell.edges[OPPOSITE[sd]]);
      }
      if (sc > bestScore) {
        bestScore = sc;
        best = [cand];
      } else if (sc === bestScore) best.push(cand);
    }
    const block = pick([...new Set(best.map((x) => x.block))]);
    set(r, c, pick(best.filter((x) => x.block === block)), side);
  };

  // 3. Take turns growing from each end: the most constrained open cell first.
  const frontier = (side: GrownCell['side']) => {
    const out: { r: number; c: number; placed: number; options: number }[] = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (grid[r]![c]) continue;
        const near = neighbours(r, c);
        if (near.some((n) => n.cell.side === side)) {
          out.push({ r, c, placed: near.length, options: size(domain(r, c)) });
        }
      }
    }
    return out;
  };
  const repairs = new Map<string, number>();
  const maxRepairs = BLOCK_TUNING.grow.repairsPerCell;
  let budget = BLOCK_TUNING.grow.repairBudget * rows * cols;
  let owed = 0;
  let turn: GrownCell['side'] = 'enemy';
  for (let guard = rows * cols * 50; guard > 0; guard--) {
    let cells = frontier(turn);
    if (cells.length === 0) {
      turn = turn === 'enemy' ? 'player' : 'enemy';
      cells = frontier(turn);
      if (cells.length === 0) break;
    }
    const fewest = Math.min(...cells.map((x) => x.options));
    const tight = cells.filter((x) => x.options === fewest);
    const most = Math.max(...tight.map((x) => x.placed));
    const next = pick(tight.filter((x) => x.placed === most));
    if (!fillCell(next.r, next.c, turn)) {
      // Dead end: clear the neighbours that box it in and grow them again (a few times).
      // Small blocks go first; a whole big block only when nothing else can ([D170]).
      const key = `${next.r},${next.c}`;
      const tries = repairs.get(key) ?? 0;
      const boxing = neighbours(next.r, next.c).filter((x) => !anchors.has(`${x.r},${x.c}`));
      const small = boxing.filter((x) => !x.cell.big);
      const clearable = small.length ? small : boxing.slice(0, 1);
      if (tries < maxRepairs && budget > 0 && clearable.length) {
        repairs.set(key, tries + 1);
        budget--;
        for (const x of clearable) clear(x.r, x.c);
        continue;
      }
      fallback(next.r, next.c, turn);
    }
    owed += share;
    if (owed >= 1) {
      owed -= 1;
      turn = 'enemy';
    } else turn = 'player';
  }
  // Anything left (a board with no blocks to grow from): the best match anywhere.
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) if (!grid[r]![c]) fallback(r, c, sideAt(r, 1));

  // 4. Fit is judged at the end, seam by seam, against the final neighbours.
  const warnings: string[] = [];
  const out = grid as GrownCell[][];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cell = out[r]![c]!;
      const bad = neighbours(r, c).filter(
        ({ side, cell: o }) =>
          !(cell.big && o.big?.id === cell.big.id) &&
          !m.match(cell.edges[side], o.edges[OPPOSITE[side]]),
      );
      cell.fit = bad.length ? 'loose' : 'exact';
      if (bad.length) {
        warnings.push(
          `row ${r} col ${c}: doesn't match its ${bad.map((b) => SIDE_NAME[b.side]).join(', ')} neighbour`,
        );
      }
    }
  }
  return { grid: out, warnings };
}

const SIDE_NAME: Record<Side, string> = { n: 'north', e: 'east', s: 'south', w: 'west' };

/** How many tiles of `mine` find their type within one place on `theirs` (lined up). */
function tileAgreement(mine: string, theirs: string): number {
  const t = [...theirs].reverse();
  let n = 0;
  for (let i = 0; i < mine.length; i++) {
    if (t[i] === mine[i] || t[i - 1] === mine[i] || t[i + 1] === mine[i]) n++;
  }
  return n;
}

/** Whether a placed cell's side matches the cell next to it (as the board stands). */
export function seamMatches(grid: GrownCell[][], r: number, c: number, side: Side): boolean {
  const [nr, nc] = step(r, c, side);
  const o = grid[nr]?.[nc];
  const cell = grid[r]![c]!;
  if (!o || (cell.big && o.big?.id === cell.big.id)) return true;
  return edgesMatch(cell.edges[side], o.edges[OPPOSITE[side]]);
}

function step(r: number, c: number, side: Side): [number, number] {
  return side === 'n'
    ? [r - 1, c]
    : side === 's'
      ? [r + 1, c]
      : side === 'e'
        ? [r, c + 1]
        : [r, c - 1];
}

// ---------------------------------------------------------------------------------------------
// Cutting a path ([D102])

/** What a cut turns an obstacle tile into. */
const CUT_TO: Partial<Record<GroundKind, GroundKind>> = { W: 'B', K: 'D', X: 'C' };
/** How much more crossing an obstacle costs than walking a tile (so cuts are a last resort). */
const CUT_COST = 40;

/**
 * Makes sure you can walk from the `from` tiles to one of the `to` tiles across this grid of
 * blocks, cutting a path 3 tiles wide through water, rocks or walls, and a ramp through cliffs too
 * high to climb ([D315]), where there's no way round.
 * Mutates the cells' `placed` blocks (and drops placed walls or cover on cut tiles). Returns the
 * tiles cut, as [row, col] of the whole grid's tiles.
 */
export function connect(
  grid: GrownCell[][],
  from: readonly [number, number][],
  to: readonly [number, number][],
): [number, number][] {
  const n = BLOCK_CELLS;
  const rows = grid.length;
  const cols = grid[0]?.length ?? 0;
  const H = rows * n;
  const W = cols * n;
  const tile = (y: number, x: number) => grid[Math.floor(y / n)]![Math.floor(x / n)]!;
  const blockedByItem = new Uint8Array(W * H);
  for (let br = 0; br < rows; br++) {
    for (let bc = 0; bc < cols; bc++) {
      for (const it of grid[br]![bc]!.placed.items) {
        if (!isRectItem(it) || (it.kind !== 'wall' && it.kind !== 'cover')) continue;
        const [x, y, w, h] = it.rect;
        for (let yy = Math.floor(y); yy < Math.ceil(y + h); yy++) {
          for (let xx = Math.floor(x); xx < Math.ceil(x + w); xx++) {
            // (PHASE22) Board coords: a big block's slice may hang over the next slot.
            const gx = bc * n + xx;
            const gy = br * n + yy;
            if (gx >= 0 && gy >= 0 && gx < W && gy < H) blockedByItem[gy * W + gx] = 1;
          }
        }
      }
    }
  }
  const ground = (y: number, x: number) => tile(y, x).placed.ground[y % n]![x % n]!;
  const open = (y: number, x: number) => {
    const g = ground(y, x);
    return isGroundKind(g) && GROUND[g].passable && !blockedByItem[y * W + x];
  };
  const cost = (y: number, x: number) => (open(y, x) ? 1 : CUT_COST);
  const steps = boardSteps(grid);

  // Dijkstra over tiles (a small board: ~16k tiles), with a simple binary heap.
  const dist = new Float64Array(W * H).fill(Infinity);
  const prev = new Int32Array(W * H).fill(-1);
  const heap: [number, number][] = [];
  const push = (d: number, i: number) => {
    heap.push([d, i]);
    let k = heap.length - 1;
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (heap[p]![0] <= heap[k]![0]) break;
      [heap[p], heap[k]] = [heap[k]!, heap[p]!];
      k = p;
    }
  };
  const pop = (): [number, number] => {
    const top = heap[0]!;
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let k = 0;
      for (;;) {
        const a = 2 * k + 1;
        const b = a + 1;
        let s = k;
        if (a < heap.length && heap[a]![0] < heap[s]![0]) s = a;
        if (b < heap.length && heap[b]![0] < heap[s]![0]) s = b;
        if (s === k) break;
        [heap[s], heap[k]] = [heap[k]!, heap[s]!];
        k = s;
      }
    }
    return top;
  };
  for (const [y, x] of from) {
    const i = y * W + x;
    const d = cost(y, x);
    if (d < dist[i]!) {
      dist[i] = d;
      push(d, i);
    }
  }
  const goal = new Set(to.map(([y, x]) => y * W + x));
  let end = -1;
  while (heap.length) {
    const [d, i] = pop();
    if (d > dist[i]!) continue;
    if (goal.has(i)) {
      end = i;
      break;
    }
    const y = Math.floor(i / W);
    const x = i % W;
    for (const [dy, dx] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const ny = y + dy;
      const nx = x + dx;
      if (ny < 0 || nx < 0 || ny >= H || nx >= W) continue;
      const j = ny * W + nx;
      const nd = d + cost(ny, nx) + (tooSteep(steps, i, j) ? CUT_COST : 0);
      if (nd < dist[j]!) {
        dist[j] = nd;
        prev[j] = i;
        push(nd, j);
      }
    }
  }
  if (end < 0) return [];

  // Walk back, cutting every obstacle tile on the way (and its neighbours, for a 3-wide cut).
  const cut = new Set<number>();
  const path: number[] = [];
  for (let i = end; i >= 0; i = prev[i]!) {
    path.push(i);
    const y = Math.floor(i / W);
    const x = i % W;
    if (open(y, x)) continue;
    for (const [dy, dx] of [
      [0, 0],
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const ny = y + dy;
      const nx = x + dx;
      if (ny >= 0 && nx >= 0 && ny < H && nx < W && !open(ny, nx)) cut.add(ny * W + nx);
    }
  }
  const touched = new Map<GrownCell, { rows: string[][]; tiles: [number, number][] }>();
  for (const i of [...cut].sort((a, b) => a - b)) {
    const y = Math.floor(i / W);
    const x = i % W;
    const cell = tile(y, x);
    let t = touched.get(cell);
    if (!t) {
      t = { rows: cell.placed.ground.map((r) => [...r]), tiles: [] };
      touched.set(cell, t);
    }
    const g = t.rows[y % n]![x % n]! as GroundKind;
    t.rows[y % n]![x % n] = CUT_TO[g] ?? g;
    t.tiles.push([y % n, x % n]);
  }
  for (const [cell, t] of touched) {
    cell.placed = { ...cell.placed, ground: t.rows.map((r) => r.join('')) };
  }
  if (steps) {
    const beside = (i: number) =>
      [i % W ? i - 1 : -1, i % W < W - 1 ? i + 1 : -1, i - W, i + W].filter(
        (j) => j >= 0 && j < W * H,
      );
    const dug = new Map<GrownCell, [number, number, number][]>();
    for (const [i, height] of cutRamps(steps, path, beside)) {
      const [y, x] = [Math.floor(i / W), i % W];
      const list = dug.get(tile(y, x)) ?? [];
      list.push([y % n, x % n, height]);
      dug.set(tile(y, x), list);
      cut.add(i);
    }
    for (const [cell, tiles] of dug) cell.placed = withHeights(cell.placed, tiles);
  }
  // Walls and cover on cut tiles go, wherever their slice is (board coords).
  const cutTiles = [...cut].map((i) => [Math.floor(i / W), i % W] as const);
  for (let br = 0; br < rows; br++) {
    for (let bc = 0; bc < cols; bc++) {
      const cell = grid[br]![bc]!;
      const hit = (it: BlockDef['items'][number]) => {
        if (!isRectItem(it) || (it.kind !== 'wall' && it.kind !== 'cover')) return false;
        const [x, y, w, h] = it.rect;
        const gx = bc * n + x;
        const gy = br * n + y;
        return cutTiles.some(
          ([ty, tx]) => tx + 1 > gx && tx < gx + w && ty + 1 > gy && ty < gy + h,
        );
      };
      if (cell.placed.items.some(hit))
        cell.placed = { ...cell.placed, items: cell.placed.items.filter((it) => !hit(it)) };
    }
  }
  return [...cut].sort((a, b) => a - b).map((i) => [Math.floor(i / W), i % W] as [number, number]);
}

/** Tiles of a grid's bottom row of tiles (where a level's attackers come in). */
export function bottomTiles(grid: GrownCell[][]): [number, number][] {
  const n = BLOCK_CELLS;
  const y = grid.length * n - 1;
  return Array.from({ length: (grid[0]?.length ?? 0) * n }, (_, x) => [y, x] as [number, number]);
}

/** Tiles of one block (row br, col bc) of a grid. */
export function blockTiles(br: number, bc: number): [number, number][] {
  const n = BLOCK_CELLS;
  const out: [number, number][] = [];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) out.push([br * n + y, bc * n + x]);
  return out;
}

/**
 * The block as placed at a cell, turned, before any cuts: for a big block, its slice for this
 * slot (PHASE22). What board views draw.
 */
export function orientedSlot(g: GrownCell): BlockDef {
  const turned = orientBlock(g.block, g.o);
  return g.big ? sliceBlock(turned)[g.big.sr]![g.big.sc]! : turned;
}
