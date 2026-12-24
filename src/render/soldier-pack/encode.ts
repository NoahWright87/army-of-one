/** Turns rendered frames into one small indexed image. Pure; runs in the bake tool. */
import { INDEX_STEP, type PackSheet } from '../../content/soldier-pack';

export interface RawFrame {
  set: string;
  /** Top left corner, px from the soldier. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** RGBA. */
  bare: Uint8Array;
  mask: Uint8Array;
  /** See `PackSheet`. */
  muzzle?: [number, number];
  joints?: Record<string, [number, number]>;
}

/** The places on the pictures that the model knows and the pixels don't. */
export function points(
  raw: readonly Pick<RawFrame, 'set' | 'muzzle' | 'joints'>[],
): Pick<PackSheet, 'muzzles' | 'joints'> {
  const round = ([x, y]: [number, number]): [number, number] => [
    Math.round(x * 10) / 10,
    Math.round(y * 10) / 10,
  ];
  const muzzles: Record<string, [number, number][]> = {};
  const joints: Record<string, Record<string, [number, number]>> = {};
  for (const f of raw) {
    if (f.muzzle) (muzzles[f.set] ??= []).push(round(f.muzzle));
    if (f.joints)
      joints[f.set] = Object.fromEntries(Object.entries(f.joints).map(([id, p]) => [id, round(p)]));
  }
  return {
    ...(Object.keys(muzzles).length ? { muzzles } : {}),
    ...(Object.keys(joints).length ? { joints } : {}),
  };
}

export interface EncodedSheet {
  info: PackSheet;
  width: number;
  height: number;
  /** One grey per pixel: color number × `INDEX_STEP`. */
  pixels: Uint8Array;
}

/** r, g, b, alpha, primary, secondary, tertiary. */
const CHANNELS = 7;
const SHEET_WIDTH = 1024;

export function encodeSheet(raw: readonly RawFrame[], colors: number): EncodedSheet {
  const { palette, nearest } = pickColors(raw, colors);
  const sets: Record<string, number[]> = {};
  const unique: { x: number; y: number; w: number; h: number; data: Uint8Array }[] = [];
  const seen = new Map<string, number>();
  for (const f of raw) {
    const data = new Uint8Array(f.w * f.h);
    for (let i = 0; i < data.length; i++) data[i] = nearest(f, i * 4);
    const key = `${f.x},${f.y},${f.w},${f.h},${String.fromCharCode(...data.map((d) => d + 32))}`;
    let at = seen.get(key);
    if (at === undefined) {
      seen.set(key, (at = unique.length));
      unique.push({ x: f.x, y: f.y, w: f.w, h: f.h, data });
    }
    (sets[f.set] ??= []).push(at);
  }

  const { spots, height } = shelve(unique, SHEET_WIDTH);
  const pixels = new Uint8Array(SHEET_WIDTH * height);
  unique.forEach((f, n) => {
    const [x, y] = spots[n]!;
    for (let row = 0; row < f.h; row++)
      for (let col = 0; col < f.w; col++)
        pixels[(y + row) * SHEET_WIDTH + x + col] = f.data[row * f.w + col]! * INDEX_STEP;
  });
  const frames = unique.map((f, n) => [...spots[n]!, f.w, f.h, f.x, f.y]);
  return { info: { palette, frames, sets, ...points(raw) }, width: SHEET_WIDTH, height, pixels };
}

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

/**
 * The best `colors` colors for all the frames together, by k-means. A color is the bare sprite and
 * its paint mask at once, so painting an army is a matter of changing the palette.
 */
function pickColors(
  raw: readonly RawFrame[],
  colors: number,
): { palette: number[][]; nearest: (f: RawFrame, i: number) => number } {
  /** Alike pixels are counted together, as `sum` over `n` of them. */
  const bins = new Map<number, { n: number; sum: Float64Array }>();
  const keyAt = ({ bare, mask }: RawFrame, i: number): number => {
    let key = 0;
    for (let c = 0; c < 4; c++) key = key * 16 + (bare[i + c]! >> 4);
    for (let c = 0; c < 3; c++) key = key * 8 + (mask[i + c]! >> 5);
    return key;
  };
  for (const f of raw)
    for (let i = 0; i < f.bare.length; i += 4) {
      if (f.bare[i + 3]! < CLEAR) continue;
      const key = keyAt(f, i);
      let bin = bins.get(key);
      if (!bin) bins.set(key, (bin = { n: 0, sum: new Float64Array(CHANNELS) }));
      bin.n++;
      for (let c = 0; c < 4; c++) bin.sum[c]! += f.bare[i + c]!;
      for (let c = 0; c < 3; c++) bin.sum[4 + c]! += f.mask[i + c]!;
    }
  const points = [...bins].map(([key, { n, sum }]) => {
    const mean = sum.map((v) => v / n);
    return { key, n, mean, felt: felt(mean) };
  });

  // Start from the color farthest from those already picked, weighed by how much there is of it.
  const centers: Float64Array[] = [];
  const gap = new Float64Array(points.length).fill(Infinity);
  while (centers.length < Math.min(colors - 1, points.length)) {
    let best = 0;
    let most = -1;
    points.forEach((p, i) => {
      const score = centers.length ? gap[i]! * Math.sqrt(p.n) : p.n;
      if (score > most) [best, most] = [i, score];
    });
    centers.push(points[best]!.felt.slice());
    points.forEach((p, i) => (gap[i] = Math.min(gap[i]!, distance(p.felt, centers.at(-1)!))));
  }
  const closest = (p: Float64Array): number => {
    let best = 0;
    let least = Infinity;
    for (let c = 0; c < centers.length; c++) {
      const d = distance(p, centers[c]!);
      if (d < least) [best, least] = [c, d];
    }
    return best;
  };
  let means: Float64Array[] = [];
  for (let round = 0; round < 24; round++) {
    const total = centers.map(() => ({
      n: 0,
      felt: new Float64Array(CHANNELS),
      mean: new Float64Array(CHANNELS),
    }));
    for (const p of points) {
      const t = total[closest(p.felt)]!;
      t.n += p.n;
      for (let c = 0; c < CHANNELS; c++) {
        t.felt[c]! += p.felt[c]! * p.n;
        t.mean[c]! += p.mean[c]! * p.n;
      }
    }
    total.forEach((t, i) => {
      if (t.n) centers[i] = t.felt.map((v) => v / t.n);
    });
    means = total.map((t, i) => (t.n ? t.mean.map((v) => v / t.n) : means[i]!));
  }
  // Number 0 is clear.
  const numbers = new Map(points.map((p) => [p.key, closest(p.felt) + 1]));
  return {
    palette: [new Array<number>(CHANNELS).fill(0), ...means.map((m) => Array.from(m, Math.round))],
    nearest: (f, i) => (f.bare[i + 3]! < CLEAR ? 0 : numbers.get(keyAt(f, i))!),
  };
}

const CLEAR = 16;

/** Differences count for less in faint pixels; paint counts through the color it will put on. */
function felt(p: Float64Array): Float64Array {
  const a = p[3]! / 255;
  return Float64Array.from([
    p[0]! * a,
    p[1]! * a,
    p[2]! * a,
    p[3]! * 0.9,
    p[4]! * a,
    p[5]! * a,
    p[6]! * a,
  ]);
}

function distance(a: Float64Array, b: Float64Array): number {
  let sum = 0;
  for (let c = 0; c < CHANNELS; c++) sum += (a[c]! - b[c]!) ** 2;
  return sum;
}
