/** Pixel work that turns a big 3D render into a small inked sprite. Plain arrays, no DOM. */
export interface Pixels {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

const INK_PIXEL = [20, 17, 14, 255] as const; // #14110E, the style bible's outline

/** Offsets of a ring as x, y, x, y…, for growing a silhouette evenly in every direction. */
function ring(radius: number): Int32Array {
  const steps = Math.max(8, Math.ceil(radius * 5));
  const out: number[] = [];
  for (let r = radius; r > 0; r -= 2)
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      out.push(Math.round(Math.cos(a) * r), Math.round(Math.sin(a) * r));
    }
  return Int32Array.from(out);
}

/** Which pixels are covered, and the box they fill (`x1`, `y1` exclusive; empty if nothing is). */
function silhouette({ width: w, height: h, data }: Pixels) {
  const solid = new Uint8Array(w * h);
  const box = { x0: w, y0: h, x1: 0, y1: 0 };
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3]! < 128) continue;
      solid[y * w + x] = 1;
      box.x0 = Math.min(box.x0, x);
      box.y0 = Math.min(box.y0, y);
      box.x1 = Math.max(box.x1, x + 1);
      box.y1 = Math.max(box.y1, y + 1);
    }
  return { solid, box };
}

// The two inking loops below run millions of times per layer, so they stay inside the
// silhouette's box and avoid allocating.

/**
 * Darken lines where one part of a layer passes in front of another. `depth` is a render of the
 * same view in greys (brighter is nearer); `step` is the jump, in grey levels, that earns a line.
 */
export function inkCreases(color: Pixels, depth: Pixels, radius: number, step: number): void {
  const { width: w, height: h } = color;
  const { solid, box } = silhouette(color);
  const around = ring(radius);
  for (let y = box.y0; y < box.y1; y++)
    for (let x = box.x0; x < box.x1; x++) {
      const p = y * w + x;
      if (!solid[p]) continue;
      const enough = depth.data[p * 4]! + step;
      for (let o = 0; o < around.length; o += 2) {
        const nx = x + around[o]!;
        const ny = y + around[o + 1]!;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const n = ny * w + nx;
        if (!solid[n] || depth.data[n * 4]! <= enough) continue;
        for (let c = p * 4; c < p * 4 + 3; c++) color.data[c] = color.data[c]! * 0.45;
        break;
      }
    }
}

/** Draw a dark outline just outside the silhouette. */
export function inkOutline(color: Pixels, radius: number): void {
  const { width: w, height: h } = color;
  const { solid, box } = silhouette(color);
  const around = ring(radius);
  const reach = Math.ceil(radius);
  for (let y = Math.max(0, box.y0 - reach); y < Math.min(h, box.y1 + reach); y++)
    for (let x = Math.max(0, box.x0 - reach); x < Math.min(w, box.x1 + reach); x++) {
      const p = y * w + x;
      if (solid[p]) continue;
      for (let o = 0; o < around.length; o += 2) {
        const nx = x + around[o]!;
        const ny = y + around[o + 1]!;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h || !solid[ny * w + nx]) continue;
        color.data.set(INK_PIXEL, p * 4);
        break;
      }
    }
}

/** Average `factor`×`factor` blocks, weighting color by alpha so edges don't go dark. */
export function shrink(from: Pixels, factor: number): Pixels {
  const width = from.width / factor;
  const height = from.height / factor;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < factor; sy++)
        for (let sx = 0; sx < factor; sx++) {
          const i = ((y * factor + sy) * from.width + x * factor + sx) * 4;
          const alpha = from.data[i + 3]!;
          r += from.data[i]! * alpha;
          g += from.data[i + 1]! * alpha;
          b += from.data[i + 2]! * alpha;
          a += alpha;
        }
      if (a > 0) data.set([r / a, g / a, b / a, a / (factor * factor)], (y * width + x) * 4);
    }
  return { width, height, data };
}

/** Snap a shrunken mask to the pure red / green / black the game's paint code expects. */
export function snapMask(mask: Pixels): void {
  for (let i = 0; i < mask.data.length; i += 4) {
    const covered = mask.data[i + 3]! >= 128;
    const red = covered && mask.data[i]! >= 128;
    const green = covered && !red && mask.data[i + 1]! >= 128;
    mask.data.set([red ? 255 : 0, green ? 255 : 0, 0, 255], i);
  }
}
