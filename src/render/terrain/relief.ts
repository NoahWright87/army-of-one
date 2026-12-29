/**
 * ([Q94], prototype) Shading for painted heights: a see-through picture to lay over the ground, so
 * no kind of ground needs tiles of its own per height. Pure: pixels in, pixels out.
 */
import { RELIEF } from '../../content/relief';
import { paintedHeight, tileHeight, type HeightGrid } from '../../sim/world/height-map';

/** A bigger jump than this from one pixel to the next is a cliff, in steps. */
const CLIFF = 0.4;
/** Toward the light: up and to the left. */
const LIGHT = { x: -Math.SQRT1_2, y: -Math.SQRT1_2 };
const AROUND = Array.from({ length: 12 }, (_, i) => ({
  x: Math.cos((i * Math.PI) / 6),
  y: Math.sin((i * Math.PI) / 6),
}));

/** The highest tile within `reach` world units of a point's tile. */
function highestNear(grid: HeightGrid, reach: number): (x: number, y: number) => number {
  const { cellSize } = grid;
  const n = Math.ceil(reach / cellSize + 0.5);
  const known = new Map<number, number>();
  return (x, y) => {
    const c = Math.floor(x / cellSize);
    const r = Math.floor(y / cellSize);
    const key = r * 4096 + c;
    let top = known.get(key);
    if (top === undefined) {
      top = -Infinity;
      for (let j = r - n; j <= r + n; j++)
        for (let i = c - n; i <= c + n; i++) top = Math.max(top, tileHeight(grid, i, j));
      known.set(key, top);
    }
    return top;
  };
}

/** RGBA of the `w` × `h` pixels from world position (`x0`, `y0`); null when it's all level ground. */
export function reliefPixels(
  grid: HeightGrid,
  x0: number,
  y0: number,
  w: number,
  h: number,
): Uint8ClampedArray<ArrayBuffer> | null {
  const px = RELIEF.pixel;
  const highest = 5; // steps from the lowest height to the highest
  const near = highestNear(grid, RELIEF.shadowPerStep * highest);
  const pad = Math.ceil((RELIEF.shadowPerStep * highest) / px) + 1;
  const stride = w + 2 * pad;
  const field = new Float32Array(stride * (h + 2 * pad));
  let level = true;
  for (let j = 0, k = 0; j < h + 2 * pad; j++)
    for (let i = 0; i < stride; i++, k++) {
      const at = paintedHeight(grid, x0 + (i - pad + 0.5) * px, y0 + (j - pad + 0.5) * px);
      field[k] = at;
      if (at !== 0) level = false;
    }
  if (level) return null;
  const out = new Uint8ClampedArray(w * h * 4);
  const light = slopeLight(field, stride, grid.cellSize / px);
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const k = (j + pad) * stride + i + pad;
      const here = field[k]!;
      // Laid over each other: `c` is the colour so far, `a` its opacity.
      let [r, g, b, a] = [0, 0, 0, 0];
      const lay = (color: number, alpha: number) => {
        const t = Math.max(0, Math.min(1, alpha));
        const next = t + a * (1 - t);
        if (next <= 0) return;
        const mix = (over: number, under: number) => (over * t + under * a * (1 - t)) / next;
        r = mix((color >> 16) & 255, r);
        g = mix((color >> 8) & 255, g);
        b = mix(color & 255, b);
        a = next;
      };
      if (here > 0) lay(0xfff4d0, 1 - (1 - RELIEF.lightPerStep) ** here);
      else if (here < 0) lay(0x0a0c14, 1 - (1 - RELIEF.darkPerStep) ** -here);

      const lit = light[k]!;
      if (lit > 0) lay(0xfff0c0, Math.min(1.2, lit) * RELIEF.slopeLight);
      else if (lit < 0) lay(0x080a10, Math.min(1.2, -lit) * RELIEF.slopeDark);

      // How far a cliff over this pixel could be (none: only the slopes' light is left to do).
      const over = near(x0 + (i + 0.5) * px, y0 + (j + 0.5) * px) - here;
      const cliffs = over > CLIFF;
      const shadowReach = cliffs ? Math.ceil((RELIEF.shadowPerStep * over) / px) : 0;
      const reach = cliffs ? Math.ceil((RELIEF.facePerStep * over) / px) : 1;
      let shade = 0;
      for (let d = 1; d <= shadowReach; d++) {
        const up =
          field[k + Math.round(LIGHT.y * d) * stride + Math.round(LIGHT.x * d)]! -
          here -
          (d * px) / RELIEF.shadowPerStep;
        // Only what stands over it steeply casts one; slopes are shaded already.
        if (up > shade) shade = up;
      }
      if (shade > 0.03) lay(0x05060a, RELIEF.shadow * Math.min(1, shade * 5));

      let face = 0;
      let facing = 0;
      let rim = false;
      for (const dir of AROUND) {
        for (let d = 1; d <= reach; d++) {
          const n = field[k + Math.round(dir.y * d) * stride + Math.round(dir.x * d)]!;
          if (d <= 1 && here - n > CLIFF) rim = true;
          if (n - here <= CLIFF) continue;
          const close = 1 - (d * px) / (RELIEF.facePerStep * (n - here));
          if (close > face) {
            face = close;
            facing = -(dir.x * LIGHT.x + dir.y * LIGHT.y);
          }
          break;
        }
      }
      if (face > 0) {
        lay(RELIEF.rock, 0.95);
        lay(RELIEF.rockLit, Math.max(0, facing) * 0.8);
        lay(0x000000, (1 - face) * 0.35);
      }
      if (rim) lay(0xfff6da, RELIEF.rim);
      const o = (j * w + i) * 4;
      out[o] = r;
      out[o + 1] = g;
      out[o + 2] = b;
      out[o + 3] = a * 255;
    }
  return out;
}

/**
 * How each pixel's slope faces the light: 1 is a plain slope (half a step a tile) right at it, -1
 * one away from it. Cliffs don't count, and it's blurred twice.
 */
function slopeLight(field: Float32Array, stride: number, perCell: number): Float32Array {
  const rows = field.length / stride;
  let light = new Float32Array(field.length);
  const smooth = (d: number) => (Math.abs(d) > CLIFF ? 0 : d);
  for (let j = 1; j < rows - 1; j++)
    for (let i = 1, k = j * stride + 1; i < stride - 1; i++, k++) {
      const here = field[k]!;
      const gx = smooth(field[k + 1]! - here) + smooth(here - field[k - 1]!);
      const gy = smooth(field[k + stride]! - here) + smooth(here - field[k - stride]!);
      light[k] = -(gx * LIGHT.x + gy * LIGHT.y) * perCell;
    }
  const r = Math.round(RELIEF.slopeBlur / RELIEF.pixel / 2);
  for (let pass = 0; pass < 2; pass++) {
    light = blurRows(light, stride, rows, 1, stride, r);
    light = blurRows(light, rows, stride, stride, 1, r);
  }
  return light;
}

/** A running average over 2r + 1 pixels along lines of `length`, `step` apart. */
function blurRows(
  from: Float32Array,
  length: number,
  lines: number,
  step: number,
  lineStep: number,
  r: number,
): Float32Array<ArrayBuffer> {
  const to = new Float32Array(from.length);
  for (let line = 0; line < lines; line++) {
    const at = (i: number) => from[line * lineStep + Math.max(0, Math.min(length - 1, i)) * step]!;
    let sum = 0;
    for (let i = -r; i <= r; i++) sum += at(i);
    for (let i = 0; i < length; i++) {
      to[line * lineStep + i * step] = sum / (2 * r + 1);
      sum += at(i + r + 1) - at(i - r);
    }
  }
  return to;
}
