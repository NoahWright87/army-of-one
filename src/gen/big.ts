/**
 * (PHASE22) Big blocks: blocks of more than one level slot ([D164]–[D169]).
 *
 * A board grows with big blocks placed whole, then each is cut into slot-sized slices
 * (`BLOCK_CELLS` × `BLOCK_CELLS` tiles) so everything after growing (carving levels, cutting
 * paths, budgets, building maps) keeps working one slot at a time.
 *
 * Slices never cut a thing in half: each item goes to one slice and keeps its full size, even
 * where it hangs over the next slice (code that reads items per slot uses board coordinates).
 * - Rects and points go to the slice holding their middle.
 * - A squad and all its rally points go to the slice of its first rally point (its units are
 *   bought once).
 * - A lever goes with the gate it opens; a wall or cover that's fired over from raised ground
 *   goes with that raised ground.
 * All slices of a big block share one id prefix when a map is built (`GrownCell.big`), so ids
 * never clash and links between slices hold.
 *
 * Pure and deterministic.
 */
import { BLOCK_CELLS } from '../content/ground';
import { blockSlots, isRectItem, type BlockDef, type BlockItem, type CellPoint } from './block';

export { blockSlots };

/** A block's slices: [slot row][slot col], each `BLOCK_CELLS` square, items in slice cells. */
export function sliceBlock(block: BlockDef): BlockDef[][] {
  const n = BLOCK_CELLS;
  const { w, h } = blockSlots(block);
  if (w === 1 && h === 1) return [[block]];
  const clampSlot = (v: number, max: number) => Math.max(0, Math.min(max - 1, Math.floor(v / n)));
  const slotOfPoint = (x: number, y: number): [number, number] => [
    clampSlot(y, h),
    clampSlot(x, w),
  ];
  const middle = (it: BlockItem): [number, number] => {
    if (isRectItem(it)) {
      const [x, y, rw, rh] = it.rect;
      return slotOfPoint(x + rw / 2, y + rh / 2);
    }
    return slotOfPoint(it.at[0], it.at[1]);
  };
  const byId = new Map(block.items.map((it) => [it.id, it]));
  // A squad's home: the slice of its first rally point.
  const home = new Map<string, [number, number]>();
  for (const it of block.items) {
    if (it.kind === 'rally' && !home.has(it.group)) home.set(it.group, middle(it));
  }
  const slotOf = (it: BlockItem): [number, number] => {
    if (it.kind === 'rally') return home.get(it.group) ?? middle(it);
    if (it.kind === 'lever') {
      const gate = byId.get(it.target);
      if (gate) return middle(gate);
    }
    if ((it.kind === 'wall' || it.kind === 'cover') && it.firingSurface) {
      const surface = byId.get(it.firingSurface);
      if (surface) return middle(surface);
    }
    return middle(it);
  };

  const slices: BlockDef[][] = Array.from({ length: h }, (_, sr) =>
    Array.from({ length: w }, (_, sc) => ({
      ...block,
      ground: block.ground.slice(sr * n, sr * n + n).map((r) => r.slice(sc * n, sc * n + n)),
      ...(block.mist
        ? { mist: block.mist.slice(sr * n, sr * n + n).map((r) => r.slice(sc * n, sc * n + n)) }
        : {}),
      ...(block.heights
        ? {
            heights: block.heights
              .slice(sr * n, sr * n + n)
              .map((r) => r.slice(sc * n, sc * n + n)),
          }
        : {}),
      items: [],
      groups: [],
    })),
  );
  for (const it of block.items) {
    const [sr, sc] = slotOf(it);
    const dx = sc * n;
    const dy = sr * n;
    const moved: BlockItem = isRectItem(it)
      ? { ...it, rect: [it.rect[0] - dx, it.rect[1] - dy, it.rect[2], it.rect[3]] }
      : it.kind === 'entrance' && it.arrival?.line
        ? {
            ...it,
            at: [it.at[0] - dx, it.at[1] - dy],
            arrival: {
              ...it.arrival,
              line: it.arrival.line.map(([x, y]): CellPoint => [x - dx, y - dy]),
            },
          }
        : { ...it, at: [it.at[0] - dx, it.at[1] - dy] };
    slices[sr]![sc]!.items.push(moved);
  }
  for (const g of block.groups) {
    const [sr, sc] = home.get(g.id) ?? [0, 0];
    slices[sr]![sc]!.groups.push(g);
  }
  return slices;
}
