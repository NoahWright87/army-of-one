/** A box on screen: its middle and half its size. */
export interface SpreadBox {
  x: number;
  y: number;
  hw: number;
  hh: number;
}

/** Nudges boxes apart until none overlap (as far as they fit in `w` × `h`), moving each little. */
export function spreadApart(boxes: readonly SpreadBox[], w: number, h: number): SpreadBox[] {
  const out = boxes.map((b) => ({ ...b }));
  for (let round = 0; round < 1000; round++) {
    let moved = false;
    for (let i = 0; i < out.length; i++) {
      for (let j = i + 1; j < out.length; j++) {
        const a = out[i]!;
        const b = out[j]!;
        const ox = a.hw + b.hw - Math.abs(b.x - a.x);
        const oy = a.hh + b.hh - Math.abs(b.y - a.y);
        if (ox <= 0.01 || oy <= 0.01) continue;
        moved = true;
        // Straight away from each other, just far enough. (Only sideways or only up, a crowd
        // jams against the edge of the screen.)
        const dx = b.x - a.x || 0.01 * (i - j);
        const dy = b.y - a.y || 0.01;
        const far = Math.min(ox / Math.abs(dx), oy / Math.abs(dy), 1) / 2;
        a.x -= dx * far;
        a.y -= dy * far;
        b.x += dx * far;
        b.y += dy * far;
      }
    }
    for (const b of out) {
      b.x = Math.max(b.hw, Math.min(w - b.hw, b.x));
      b.y = Math.max(b.hh, Math.min(h - b.hh, b.y));
    }
    if (!moved) break;
  }
  return out;
}
