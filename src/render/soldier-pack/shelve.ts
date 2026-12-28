/** Tallest first, in rows, with a clear pixel between neighbours. */
export function shelve(
  boxes: readonly { w: number; h: number }[],
  width: number,
): { spots: [number, number][]; height: number } {
  const spots: [number, number][] = [];
  let [x, y, row] = [0, 0, 0];
  for (const n of boxes.map((_, i) => i).sort((a, b) => boxes[b]!.h - boxes[a]!.h || a - b)) {
    const { w, h } = boxes[n]!;
    if (x + w > width) [x, y, row] = [0, y + row + 1, 0];
    spots[n] = [x, y];
    x += w + 1;
    row = Math.max(row, h);
  }
  return { spots, height: y + row };
}
