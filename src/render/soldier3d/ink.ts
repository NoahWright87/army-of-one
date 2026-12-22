/** Pixel work that turns a big 3D render into a small inked sprite. Plain arrays, no DOM. */
export interface Pixels {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

const INK = [20, 17, 14] as const; // #14110E, the style bible's outline

/** Offsets of a ring, for growing a silhouette evenly in every direction. */
function ring(radius: number): [number, number][] {
  const steps = Math.max(8, Math.ceil(radius * 5));
  const out: [number, number][] = [];
  for (let r = radius; r > 0; r -= 2)
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      out.push([Math.round(Math.cos(a) * r), Math.round(Math.sin(a) * r)]);
    }
  return out;
}

/**
 * Darken lines where one part of a layer passes in front of another. `depth` is a render of the
 * same view in greys (brighter is nearer); `step` is the jump, in grey levels, that earns a line.
 */
export function inkCreases(color: Pixels, depth: Pixels, radius: number, step: number): void {
  const { width: w, height: h } = color;
  const around = ring(radius);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (color.data[i + 3]! < 128) continue;
      const here = depth.data[i]!;
      const nearer = around.some(([dx, dy]) => {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) return false;
        const j = (ny * w + nx) * 4;
        return color.data[j + 3]! >= 128 && depth.data[j]! - here > step;
      });
      if (nearer) for (let c = 0; c < 3; c++) color.data[i + c] = color.data[i + c]! * 0.45;
    }
}

/** Draw a dark outline just outside the silhouette. */
export function inkOutline(color: Pixels, radius: number): void {
  const { width: w, height: h } = color;
  const solid = new Uint8Array(w * h);
  for (let i = 0; i < solid.length; i++) solid[i] = color.data[i * 4 + 3]! >= 128 ? 1 : 0;
  const around = ring(radius);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      if (solid[p]) continue;
      const near = around.some(([dx, dy]) => {
        const nx = x + dx;
        const ny = y + dy;
        return nx >= 0 && ny >= 0 && nx < w && ny < h && solid[ny * w + nx] === 1;
      });
      if (near) color.data.set([...INK, 255], p * 4);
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
