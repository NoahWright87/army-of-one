/** ([D268]) Pure helpers for the briefing folder. */

/**
 * Where labels go down one edge of the map: each as near as it can be to what it points at,
 * `gap` apart, all inside `height`. Order in is order out.
 */
export function spreadLabels(wanted: readonly number[], gap: number, height: number): number[] {
  const order = wanted.map((_, i) => i).sort((a, b) => wanted[a]! - wanted[b]! || a - b);
  const y = [...wanted];
  let floor = gap / 2;
  for (const i of order) {
    y[i] = Math.max(y[i]!, floor);
    floor = y[i]! + gap;
  }
  let ceiling = height - gap / 2;
  for (const i of [...order].reverse()) {
    y[i] = Math.min(y[i]!, ceiling);
    ceiling = y[i]! - gap;
  }
  return y;
}

/** The largest size with this shape (width / height) that fits a box. */
export function fitShape(shape: number, w: number, h: number): { w: number; h: number } {
  return w / h > shape ? { w: h * shape, h } : { w, h: w / shape };
}

/** A swipe turns the page (-1 back, 1 on); a tap or a scroll doesn't. */
export function swipeTurn(dx: number, dy: number): -1 | 0 | 1 {
  if (Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy) * 1.5) return 0;
  return dx < 0 ? 1 : -1;
}
