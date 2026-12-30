/**
 * (PHASE13) Edge matching by tiles ([D101]): no tags. A block's side is its outer row of tiles,
 * read clockwise. Two touching sides match when every tile on each has a tile of the same type
 * on the other within one place (straight across or diagonal). Exact types: grass only meets
 * grass, so every change of ground needs a transition block, which is what keeps zones apart.
 *
 * ([D315]) A tile's height counts as part of its type: hills only run on where the neighbour is as
 * high at the same place.
 *
 * Cheap: a check is ~90 comparisons. `EdgeMatcher` caches results per pair of edge strings, so
 * filling a world costs a few hundred thousand cache lookups.
 */
import { BLOCK_CELLS, GROUND, isGroundKind } from '../content/ground';
import { HEIGHT_LETTERS } from '../sim/world/height-map';
import type { BlockDef, Side } from './block';

export const SIDE_LIST: readonly Side[] = ['n', 'e', 's', 'w'];

/** Added to a tile's letter for each height that isn't level. */
const HEIGHT_CODE = 0x100;

/** A tile as sides have it, one character: its ground letter, or one of its own for each height. */
function edgeTile(ground: string, height = '.'): string {
  if (height === '.') return ground;
  return String.fromCharCode(
    ground.charCodeAt(0) + HEIGHT_CODE * (HEIGHT_LETTERS.indexOf(height) + 1),
  );
}

/** A side's ground letters, and its heights' (null: all level). */
export function readProfile(profile: string): { ground: string; heights: string | null } {
  let ground = '';
  let heights = '';
  for (const ch of profile) {
    const code = ch.charCodeAt(0);
    ground += String.fromCharCode(code % HEIGHT_CODE);
    heights += code < HEIGHT_CODE ? '.' : HEIGHT_LETTERS[Math.floor(code / HEIGHT_CODE) - 1]!;
  }
  return { ground, heights: ground === profile ? null : heights };
}

/** A side's tiles, read clockwise around the block (corners included). Any size. */
export function sideProfile(block: BlockDef, side: Side): string {
  const g = block.ground;
  const w = g[0]?.length ?? 0;
  const h = g.length;
  let out = '';
  const tile = (row: number, col: number) => edgeTile(g[row]![col]!, block.heights?.[row]?.[col]);
  const len = side === 'n' || side === 's' ? w : h;
  for (let i = 0; i < len; i++) {
    if (side === 'n') out += tile(0, i);
    else if (side === 'e') out += tile(i, w - 1);
    else if (side === 's') out += tile(h - 1, w - 1 - i);
    else out += tile(h - 1 - i, 0);
  }
  return out;
}

/**
 * (PHASE22) A side in level-slot pieces of `BLOCK_CELLS` tiles, each read clockwise: what a
 * 1 × 1 neighbour sees. A 1 × 1 block's side is one piece.
 */
export function sidePieces(block: BlockDef, side: Side): string[] {
  const p = sideProfile(block, side);
  const out: string[] = [];
  for (let i = 0; i < p.length; i += BLOCK_CELLS) out.push(p.slice(i, i + BLOCK_CELLS));
  return out;
}

export function sidePieceSets(block: BlockDef): Record<Side, string[]> {
  return {
    n: sidePieces(block, 'n'),
    e: sidePieces(block, 'e'),
    s: sidePieces(block, 's'),
    w: sidePieces(block, 'w'),
  };
}

export function sideProfiles(block: BlockDef): Record<Side, string> {
  return {
    n: sideProfile(block, 'n'),
    e: sideProfile(block, 'e'),
    s: sideProfile(block, 's'),
    w: sideProfile(block, 'w'),
  };
}

export const OPPOSITE: Readonly<Record<Side, Side>> = { n: 's', e: 'w', s: 'n', w: 'e' };

const reverse = (s: string) => [...s].reverse().join('');

/**
 * Do two touching sides match? `mine` and `theirs` are both read clockwise around their own
 * blocks, so they run in opposite directions along the seam: `theirs` is reversed to line up.
 */
export function edgesMatch(mine: string, theirs: string): boolean {
  return fuzzyEqual(mine, reverse(theirs));
}

/** Same direction: every tile on each side has its type within one place on the other. */
export function fuzzyEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i]!;
    if (b[i] !== x && b[i - 1] !== x && b[i + 1] !== x) return false;
    const y = b[i]!;
    if (a[i] !== y && a[i - 1] !== y && a[i + 1] !== y) return false;
  }
  return true;
}

/** Can you walk across this side? A run of at least two passable tiles. */
export function sidePassable(profile: string): boolean {
  let run = 0;
  for (const ch of readProfile(profile).ground) {
    run = isGroundKind(ch) && GROUND[ch].passable ? run + 1 : 0;
    if (run >= 2) return true;
  }
  return false;
}

/**
 * (PHASE13) How many blocks (any orientation) could sit against each side of `block` ([D101]):
 * the editor's "N blocks fit". `others` is every other block's sides in every orientation.
 */
export function countFits(
  block: BlockDef,
  others: readonly (Record<Side, string> | Record<Side, string[]>)[],
  matcher: EdgeMatcher,
): Record<Side, number> {
  // (PHASE22) Long sides count per 15-tile piece; a side shows its tightest piece. Another
  // block fits a piece if any piece of its touching side does.
  const mine = sidePieceSets(block);
  const out = { n: 0, e: 0, s: 0, w: 0 };
  for (const side of SIDE_LIST) {
    const theirSide = OPPOSITE[side];
    out[side] = Math.min(
      ...mine[side].map((piece) => {
        let n = 0;
        for (const o of others) {
          const theirs = o[theirSide];
          const list = typeof theirs === 'string' ? [theirs] : theirs;
          if (list.some((t) => matcher.match(piece, t))) n++;
        }
        return n;
      }),
    );
  }
  return out;
}

/** `edgesMatch`, cached by edge strings (a block library has a few hundred distinct edges). */
export class EdgeMatcher {
  private cache = new Map<string, boolean>();

  match(mine: string, theirs: string): boolean {
    const key = `${mine}|${theirs}`;
    let v = this.cache.get(key);
    if (v === undefined) {
      v = edgesMatch(mine, theirs);
      this.cache.set(key, v);
    }
    return v;
  }
}
