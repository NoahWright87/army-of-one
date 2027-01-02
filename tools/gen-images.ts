/**
 * Placeholder image recipes + a tiny anti-aliased shape rasterizer (signed distance fields,
 * 4×4 supersampling). Pure JS (pngjs), deterministic: no randomness, no time.
 *
 * Every image key in the manifest MUST have a recipe here (enforced by the `Record<ImageKey, …>`
 * type), so the manifest and the generator cannot drift.
 */
import { PNG } from 'pngjs';
import type { ImageKey } from '../src/content/assets';
import { isPropKey, PROPS, type PropDef, type PropKey } from '../src/content/props';
import { isNpcKey, NPCS, type NpcKey } from '../src/content/npcs';

export type Sdf = (x: number, y: number) => number;
type Rgba = readonly [number, number, number, number];

export class Raster {
  readonly data: Float32Array; // straight RGBA, 0..1
  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    this.data = new Float32Array(w * h * 4);
  }

  /** Paints `color` wherever `sdf <= 0`, anti-aliased, composited "over" existing pixels. */
  paint(sdf: Sdf, color: Rgba | string, alphaMul = 1): this {
    const c = typeof color === 'string' ? hex(color) : color;
    const S = 4;
    for (let py = 0; py < this.h; py++) {
      for (let px = 0; px < this.w; px++) {
        // Quick reject using the pixel-center distance.
        const d = sdf(px + 0.5, py + 0.5);
        let cover: number;
        if (d > 1) continue;
        if (d < -1) cover = 1;
        else {
          let n = 0;
          for (let sy = 0; sy < S; sy++) {
            for (let sx = 0; sx < S; sx++) {
              if (sdf(px + (sx + 0.5) / S, py + (sy + 0.5) / S) <= 0) n++;
            }
          }
          cover = n / (S * S);
        }
        if (cover <= 0) continue;
        this.blend(px, py, c, cover * c[3] * alphaMul);
      }
    }
    return this;
  }

  /** Per-pixel shader, composited over existing pixels. Return null to skip a pixel. */
  shade(fn: (x: number, y: number) => Rgba | null, mask?: Sdf): this {
    for (let py = 0; py < this.h; py++) {
      for (let px = 0; px < this.w; px++) {
        if (mask && mask(px + 0.5, py + 0.5) > 0) continue;
        const c = fn(px, py);
        if (c) this.blend(px, py, c, c[3]);
      }
    }
    return this;
  }

  /** Filled shape with a dark outline of width `ow` drawn outside it. */
  shape(sdf: Sdf, fill: string, outline = '#111111', ow = 3): this {
    if (ow > 0) this.paint(grow(sdf, ow), outline);
    return this.paint(sdf, fill);
  }

  private blend(px: number, py: number, c: Rgba, a: number): void {
    const i = (py * this.w + px) * 4;
    const d = this.data;
    const da = d[i + 3]!;
    const oa = a + da * (1 - a);
    if (oa <= 0) return;
    for (let k = 0; k < 3; k++) {
      d[i + k] = (c[k]! * a + d[i + k]! * da * (1 - a)) / oa;
    }
    d[i + 3] = oa;
  }

  toRgba8(): Buffer {
    const out = Buffer.alloc(this.w * this.h * 4);
    for (let i = 0; i < out.length; i++) {
      out[i] = Math.max(0, Math.min(255, Math.round(this.data[i]! * 255)));
    }
    return out;
  }

  toPng(): Buffer {
    const png = new PNG({ width: this.w, height: this.h });
    this.toRgba8().copy(png.data);
    return PNG.sync.write(png, { colorType: 6, deflateLevel: 9 });
  }
}

// ---- colors & noise ----------------------------------------------------------------------

export function hex(s: string, alpha = 1): Rgba {
  const v = s.replace('#', '');
  const n = parseInt(v.length === 3 ? [...v].map((c) => c + c).join('') : v.slice(0, 6), 16);
  const a = v.length === 8 ? parseInt(v.slice(6, 8), 16) / 255 : alpha;
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, a];
}

/** Deterministic integer hash noise in [0, 1). */
export function noise(x: number, y: number, seed = 0): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const mix = (a: Rgba, b: Rgba, t: number): Rgba => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
  a[3] + (b[3] - a[3]) * t,
];

// ---- SDF primitives (pixel coordinates) ---------------------------------------------------

export const circle =
  (cx: number, cy: number, r: number): Sdf =>
  (x, y) =>
    Math.hypot(x - cx, y - cy) - r;

export const ring = (cx: number, cy: number, r: number, thickness: number): Sdf => {
  const c = circle(cx, cy, r);
  return (x, y) => Math.abs(c(x, y)) - thickness / 2;
};

export const ellipse =
  (cx: number, cy: number, rx: number, ry: number, rot = 0): Sdf =>
  (x, y) => {
    const [lx, ly] = rotate(x - cx, y - cy, -rot);
    return (Math.hypot(lx / rx, ly / ry) - 1) * Math.min(rx, ry);
  };

/** Rotated rounded box centered at (cx, cy) with half extents (hw, hh). */
export const box =
  (cx: number, cy: number, hw: number, hh: number, radius = 0, rot = 0): Sdf =>
  (x, y) => {
    const [lx, ly] = rotate(x - cx, y - cy, -rot);
    const qx = Math.abs(lx) - (hw - radius);
    const qy = Math.abs(ly) - (hh - radius);
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - radius;
  };

/** Capsule from a to b with radius r (thick line with round caps). */
export const segment =
  (ax: number, ay: number, bx: number, by: number, r: number): Sdf =>
  (x, y) => {
    const pax = x - ax;
    const pay = y - ay;
    const bax = bx - ax;
    const bay = by - ay;
    const h = Math.max(0, Math.min(1, (pax * bax + pay * bay) / (bax * bax + bay * bay || 1)));
    return Math.hypot(pax - bax * h, pay - bay * h) - r;
  };

export const polygon =
  (pts: readonly (readonly [number, number])[]): Sdf =>
  (x, y) => {
    let d = Infinity;
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i]!;
      const [xj, yj] = pts[j]!;
      d = Math.min(d, segment(xi, yi, xj, yj, 0)(x, y));
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside ? -d : d;
  };

export const regular = (cx: number, cy: number, r: number, n: number, rot = 0): Sdf =>
  polygon(
    Array.from({ length: n }, (_, i) => {
      const a = rot + (i / n) * Math.PI * 2;
      return [cx + Math.cos(a) * r, cy + Math.sin(a) * r] as const;
    }),
  );

export const star = (cx: number, cy: number, ro: number, ri: number, n: number, rot = 0): Sdf =>
  polygon(
    Array.from({ length: n * 2 }, (_, i) => {
      const a = rot + (i / (n * 2)) * Math.PI * 2;
      const r = i % 2 === 0 ? ro : ri;
      return [cx + Math.cos(a) * r, cy + Math.sin(a) * r] as const;
    }),
  );

export const union =
  (...s: Sdf[]): Sdf =>
  (x, y) =>
    Math.min(...s.map((f) => f(x, y)));
export const subtract =
  (a: Sdf, b: Sdf): Sdf =>
  (x, y) =>
    Math.max(a(x, y), -b(x, y));
export const intersect =
  (a: Sdf, b: Sdf): Sdf =>
  (x, y) =>
    Math.max(a(x, y), b(x, y));
export const grow =
  (s: Sdf, d: number): Sdf =>
  (x, y) =>
    s(x, y) - d;

function rotate(x: number, y: number, a: number): [number, number] {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [x * c - y * s, x * s + y * c];
}

// ---- recipes ------------------------------------------------------------------------------

const OUT = '#111111';

interface SoldierPalette {
  body: string;
  helmet: string;
  gun: string;
  outline: string;
  ow: number;
}

function soldier(r: Raster, p: SoldierPalette): Raster {
  // Facing +x. Body circle radius 22 (incl. outline) centered at (32, 32), rifle to x≈58.
  r.shape(segment(34, 37, 57.5, 37, 3.5), p.gun, p.outline, 2.5);
  r.shape(circle(32, 32, 22 - p.ow), p.body, p.outline, p.ow);
  r.paint(circle(29, 32, 9), p.helmet);
  r.paint(ring(29, 32, 9, 1.5), p.outline, 0.6);
  return r;
}

function tile(r: Raster, fn: (x: number, y: number) => Rgba): Raster {
  return r.shade(fn);
}

type PlaceholderImageKey = Exclude<
  ImageKey,
  | `mini_${string}`
  | `sidecar_${string}`
  | `fx_${string}`
  | `projectile_${string}`
  | `parachute_${string}`
  | 'arrival_truck'
  | 'arrival_boat'
  | `terrain_${string}`
  | `cover_${string}`
  | `rubble_${string}`
  | `ui_${string}`
  | `prop_${string}`
  | `wreck_${string}`
  | `npc_${string}`
>;

export const IMAGE_RECIPES: Record<PlaceholderImageKey, (r: Raster) => Raster> = {
  ...signRecipes(),
  soldier_live: (r) =>
    soldier(r, { body: '#ffc928', helmet: '#d98c00', gun: '#2b2b2b', outline: OUT, ow: 3.5 }),
  soldier_echo: (r) =>
    soldier(r, { body: '#8ea4b8', helmet: '#6b8196', gun: '#4a5560', outline: '#26303a', ow: 2.5 }),
  soldier_enemy: (r) =>
    soldier(r, { body: '#c2413a', helmet: '#5a1714', gun: '#2b2b2b', outline: '#2a0c0a', ow: 3 }),
  soldier_static: (r) => {
    soldier(r, { body: '#dfe5ea', helmet: '#b9c2ca', gun: '#8a949c', outline: '#5c6670', ow: 2.5 });
    const body = circle(32, 32, 20);
    return r.shade((_x, y) => (y % 4 < 2 ? hex('#000000', 0.18) : null), body);
  },
  soldier_corpse: (r) => {
    r.paint(ellipse(32, 34, 24, 18), hex('#3a0d0d', 0.45));
    r.shape(segment(20, 50, 46, 56, 3), '#3a3a3a', '#1a1a1a', 2);
    r.shape(ellipse(30, 32, 20, 15, 0.4), '#5b4a42', '#1d1512', 2.5);
    r.paint(circle(40, 26, 7), '#433630');
    r.paint(segment(22, 28, 30, 36, 1.8), '#1d1512');
    return r.paint(segment(30, 28, 22, 36, 1.8), '#1d1512');
  },
  soldier_shield_ring: (r) => {
    r.paint(ring(48, 48, 32, 10), hex('#35e0ff', 0.18));
    r.paint(ring(48, 48, 32, 4), hex('#7ff0ff', 0.95));
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      r.paint(circle(48 + Math.cos(a) * 32, 48 + Math.sin(a) * 32, 3.5), '#e8fdff');
    }
    return r;
  },
  soldier_live_marker: (r) => {
    r.paint(circle(48, 48, 36), hex('#ffd34d', 0.16));
    return r.paint(ring(48, 48, 34, 4), hex('#ffd34d', 0.85));
  },
  static_overlay: (r) => {
    const mask = circle(32, 32, 22);
    return r.shade((x, y) => {
      const n = noise(x, y, 7);
      const fade = Math.max(0, Math.min(1, -mask(x + 0.5, y + 0.5) / 4));
      return n > 0.5 ? hex('#ffffff', 0.7 * fade) : hex('#000000', 0.5 * fade);
    }, mask);
  },
  icon_interrupted: (r) => {
    r.shape(
      polygon([
        [16, 2.5],
        [29.5, 27.5],
        [2.5, 27.5],
      ]),
      '#ffb020',
      OUT,
      2.5,
    );
    r.paint(segment(16, 10, 16, 18.5, 2.4), OUT);
    return r.paint(circle(16, 23.5, 2.4), OUT);
  },
  icon_x: (r) => {
    const x = union(segment(8, 8, 24, 24, 3.5), segment(24, 8, 8, 24, 3.5));
    return r.shape(x, '#ff3b3b', OUT, 2.5);
  },
  icon_o: (r) => r.shape(ring(16, 16, 9.5, 6), '#3ddc6e', OUT, 2.5),
  turret_base: (r) => {
    r.shape(regular(32, 32, 26, 8, Math.PI / 8), '#4a4f57', OUT, 3);
    r.paint(regular(32, 32, 18, 8, Math.PI / 8), '#5d636c');
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i * Math.PI) / 2;
      r.paint(circle(32 + Math.cos(a) * 21, 32 + Math.sin(a) * 21, 2.2), '#c0392b');
    }
    return r;
  },
  turret_gun: (r) => {
    r.shape(box(46, 32, 14, 4.5, 2), '#2c2f34', OUT, 2.5);
    r.shape(circle(32, 32, 12), '#7b818a', OUT, 3);
    return r.paint(circle(32, 32, 5), '#c0392b');
  },
  turret_wreck: (r) => {
    r.shape(regular(32, 32, 26, 8, Math.PI / 8 + 0.2), '#2b2b2b', OUT, 3);
    r.paint(circle(32, 32, 14), hex('#000000', 0.5));
    r.paint(segment(14, 20, 34, 34, 1.5), '#111');
    r.paint(segment(48, 16, 30, 36, 1.5), '#111');
    return r.paint(segment(26, 50, 34, 34, 1.5), '#111');
  },
  mounted_hmg: (r) => {
    for (const [x, y] of [
      [12, 14],
      [12, 50],
      [46, 32],
    ] as const)
      r.shape(segment(30, 32, x, y, 2), '#4a4f45', OUT, 2);
    r.shape(box(47, 32, 14, 2.5, 1), '#2c2f34', OUT, 2);
    r.shape(box(28, 32, 13, 5.5, 2), '#5b6152', OUT, 2.5);
    return r.shape(box(27, 42, 6, 5, 1), '#6b6f3c', OUT, 2);
  },
  mounted_mortar: (r) => {
    r.shape(circle(28, 32, 16), '#4a4f45', OUT, 2.5);
    r.paint(ring(28, 32, 11, 1.5), '#373b33');
    r.shape(segment(32, 32, 48, 20, 1.6), '#5b6152', OUT, 2);
    r.shape(segment(32, 32, 48, 44, 1.6), '#5b6152', OUT, 2);
    r.shape(segment(26, 32, 50, 32, 5.5), '#3a3f45', OUT, 2.5);
    return r.paint(circle(51, 32, 3.4), '#0d0e10');
  },
  mounted_at: (r) => {
    r.shape(segment(40, 96, 146, 96, 5), '#4a4f45', OUT, 2.5);
    r.shape(segment(96, 44, 96, 148, 5), '#4a4f45', OUT, 2.5);
    r.shape(circle(96, 96, 22), '#5b6152', OUT, 3);
    r.shape(box(145, 96, 44, 4.5, 2), '#6a705f', OUT, 2.5);
    r.shape(box(186, 96, 4, 7, 2), '#3a3f38', OUT, 2);
    r.shape(box(78, 96, 28, 9, 3), '#6a705f', OUT, 2.5);
    return r.shape(
      polygon([
        [112, 54],
        [120, 62],
        [120, 130],
        [112, 138],
        [108, 130],
        [108, 62],
      ]),
      '#7b8270',
      OUT,
      2.5,
    );
  },
  mine: (r) => {
    r.shape(circle(16, 16, 10), '#3d4436', OUT, 2.5);
    r.paint(ring(16, 16, 6, 1.5), '#20251c');
    return r.paint(circle(16, 16, 2.5), '#9aa58a');
  },
  mine_armed: (r) => {
    r.paint(circle(16, 16, 15), hex('#ff2a2a', 0.35));
    r.shape(circle(16, 16, 10), '#3d4436', OUT, 2.5);
    return r.paint(circle(16, 16, 5), '#ff3030');
  },
  // Bow to the right: grey hull, raised sides, open deck, engine hatch.
  gunboat: (r) => {
    const hull: [number, number][] = [
      [6, 20],
      [430, 6],
      [522, 75],
      [430, 144],
      [6, 130],
    ];
    r.shape(polygon(hull), '#5b646b', OUT, 5);
    r.paint(
      polygon([
        [22, 34],
        [424, 22],
        [494, 75],
        [424, 128],
        [22, 116],
      ]),
      '#8d8570',
    );
    for (let x = 60; x < 440; x += 38) r.paint(box(x, 75, 1.2, 44, 0), hex('#3a352a', 0.45));
    return r.shape(box(62, 75, 26, 30, 4), '#454c52', OUT, 3);
  },
  // Nose to the right: wings, tail, fuselage, invasion stripes.
  arrival_glider: (r) => {
    const wood = '#5f6447';
    r.shape(box(178, 190, 26, 184, 14), wood, OUT, 3);
    for (const y of [70, 310])
      for (let i = 0; i < 5; i++)
        r.paint(box(178, y - 24 + i * 12, 24, 6, 0), i % 2 ? '#23251f' : '#d9d9cf');
    r.shape(box(30, 190, 14, 62, 8), wood, OUT, 3);
    r.shape(box(150, 190, 136, 20, 18), '#6b7050', OUT, 3);
    for (let i = 0; i < 5; i++)
      r.paint(box(74 + i * 9, 190, 4.5, 18, 0), i % 2 ? '#23251f' : '#d9d9cf');
    r.paint(box(20, 190, 16, 3, 1), '#3d4130');
    return r.shape(box(268, 190, 12, 14, 8), '#9fc3cf', OUT, 2);
  },
  mine_scorch: (r) =>
    r.shade((x, y) => {
      const d = Math.hypot(x + 0.5 - 32, y + 0.5 - 32) / 28;
      if (d >= 1) return null;
      const n = noise(x, y, 3) * 0.25;
      return hex('#140f0a', Math.max(0, (1 - d) * 0.85 - n));
    }),
  vehicle: (r) => {
    r.shape(box(40, 24, 34, 18, 4), '#a8452f', OUT, 3); // cargo bed
    r.shape(box(80, 24, 11, 16, 4), '#c25a3c', OUT, 3); // cab
    r.paint(box(84, 24, 4, 12, 1.5), '#9fd4ff'); // windshield
    r.paint(box(40, 24, 28, 2, 1), hex('#000000', 0.25));
    return r.paint(
      polygon([
        [20, 12],
        [34, 24],
        [20, 36],
      ]),
      '#ffe066',
    );
  },
  vehicle_wreck: (r) => {
    r.shape(box(40, 24, 34, 18, 4, 0.04), '#2f2a27', OUT, 3);
    r.shape(box(79, 25, 11, 16, 4, -0.08), '#3a332f', OUT, 3);
    r.paint(circle(44, 22, 10), hex('#000000', 0.55));
    return r.paint(circle(66, 28, 6), hex('#ff7a1a', 0.5));
  },
  gate_closed: (r) => {
    r.paint(box(32, 32, 32, 32), '#6b4a2b');
    r.shade((x, y) => ((x + y) % 16 < 4 || (x - y + 64) % 16 < 4 ? hex('#3a2715', 1) : null));
    r.paint(subtract(box(32, 32, 32, 32), box(32, 32, 28, 28)), '#1a120b');
    return r.paint(circle(32, 32, 5), '#ffb020');
  },
  gate_open: (r) => {
    r.paint(subtract(box(32, 32, 32, 32), box(32, 32, 29, 29)), hex('#6b4a2b', 0.8));
    return r.shade((x, y) => ((x + y) % 16 < 2 ? hex('#6b4a2b', 0.25) : null));
  },
  lever_a: (r) => {
    r.shape(box(16, 22, 11, 6, 2), '#55595f', OUT, 2.5);
    r.shape(segment(16, 22, 6, 6, 2.5), '#9aa0a8', OUT, 2);
    return r.shape(circle(6, 6, 4), '#e04040', OUT, 2);
  },
  lever_b: (r) => {
    r.shape(box(16, 22, 11, 6, 2), '#55595f', OUT, 2.5);
    r.shape(segment(16, 22, 26, 6, 2.5), '#9aa0a8', OUT, 2);
    return r.shape(circle(26, 6, 4), '#40e070', OUT, 2);
  },
  bridge_down: (r) =>
    tile(r, (x, y) => {
      const plank = Math.floor(x / 8);
      const base = mix(hex('#8a6239'), hex('#a07444'), noise(plank, 0, 11));
      const seam = x % 8 === 0 ? 0.45 : 0;
      const grain = noise(x, y >> 2, plank) * 0.12;
      return mix(base, hex('#2a1a0c'), seam + grain);
    }),
  bridge_up: (r) =>
    tile(r, (x, y) => {
      const stripe = Math.floor((x + y) / 8) % 2 === 0;
      return stripe ? hex('#2b2b2b') : hex('#e0a020');
    }),
  bridge_destroyed: (r) =>
    tile(r, (x, y) => {
      const n = noise(x >> 3, y >> 3, 5);
      if (n < 0.45) return hex('#0d0a08', 0.9);
      return mix(hex('#3b2a1a'), hex('#120c07'), noise(x, y, 9) * 0.6);
    }),
  water_tile: (r) =>
    tile(r, (x, y) => {
      const w = Math.sin(((x + 2 * Math.sin((y / 64) * Math.PI * 2) * 4) / 64) * Math.PI * 4);
      const t = 0.5 + 0.5 * Math.sin((y / 64) * Math.PI * 6 + w);
      return mix(hex('#1f4e79'), hex('#2a6aa0'), t * 0.6 + noise(x, y, 2) * 0.08);
    }),
  ground_tile: (r) =>
    tile(r, (x, y) => {
      const coarse = noise(x >> 3, y >> 3, 1);
      const fine = noise(x, y, 4);
      return mix(hex('#34432f'), hex('#3d4c35'), coarse * 0.7 + fine * 0.3);
    }),
  wall_tile: (r) =>
    tile(r, (x, y) => {
      const row = Math.floor(y / 16);
      const off = row % 2 === 0 ? 0 : 16;
      const mortar = y % 16 < 2 || (x + off) % 32 < 2;
      if (mortar) return hex('#2c2f33');
      const brick = noise(Math.floor((x + off) / 32), row, 6);
      return mix(hex('#5d636b'), hex('#6c737c'), brick * 0.8 + noise(x, y, 8) * 0.2);
    }),
  objective: (r) => {
    r.shape(box(48, 48, 38, 38, 6), '#7a2a2a', OUT, 4);
    r.paint(box(48, 48, 30, 30, 4), '#943434');
    r.paint(ring(48, 48, 20, 5), '#ffd0d0');
    r.paint(ring(48, 48, 9, 4), '#ffd0d0');
    r.paint(circle(48, 48, 3), '#ffd0d0');
    return r;
  },
  objective_destroyed: (r) => {
    r.paint(circle(48, 48, 42), hex('#140f0a', 0.7));
    for (let i = 0; i < 9; i++) {
      const a = i * 2.3;
      const d = 10 + (i % 3) * 9;
      const cx = 48 + Math.cos(a) * d;
      const cy = 48 + Math.sin(a) * d;
      r.shape(box(cx, cy, 6 + (i % 3) * 2, 4 + (i % 2) * 2, 1, a), '#4a3030', OUT, 2);
    }
    return r.paint(circle(48, 48, 8), hex('#ff7a1a', 0.6));
  },
  capture_base: (r) => {
    r.paint(circle(64, 64, 60), hex('#5b6168', 0.85));
    r.paint(ring(64, 64, 58, 3), hex('#2c2f33', 0.9));
    r.paint(ring(64, 64, 40, 2), hex('#e8e8e8', 0.35));
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      const cx = 64 + Math.cos(a) * 49;
      const cy = 64 + Math.sin(a) * 49;
      r.paint(regular(cx, cy, 6, 3, a), hex('#e8e8e8', 0.5));
    }
    r.shape(circle(64, 64, 7), '#3a3d42', OUT, 2);
    return r;
  },
  flag_pole: (r) => r.shape(box(6, 48, 1.8, 45, 1), '#c9cdd2', OUT, 1.5),
  flag_enemy: (r) => {
    r.shape(
      polygon([
        [2, 3],
        [45, 8],
        [42, 16],
        [45, 25],
        [2, 29],
      ]),
      '#c0392b',
      OUT,
      2,
    );
    return r.paint(star(18, 16, 7, 3, 5, -Math.PI / 2), '#2b0d0a');
  },
  flag_ours: (r) => {
    r.shape(
      polygon([
        [2, 3],
        [45, 8],
        [42, 16],
        [45, 25],
        [2, 29],
      ]),
      '#2fa35a',
      OUT,
      2,
    );
    return r.paint(star(18, 16, 7, 3, 5, -Math.PI / 2), '#ffffff');
  },
  spawn_marker: (r) => {
    r.paint(circle(32, 32, 28), hex('#3ddc6e', 0.15));
    r.paint(ring(32, 32, 27, 3), hex('#3ddc6e', 0.9));
    return r.shape(
      polygon([
        [52, 32],
        [30, 18],
        [34, 32],
        [30, 46],
      ]),
      '#3ddc6e',
      OUT,
      2,
    );
  },
  muzzle_flash: (r) => {
    r.paint(star(12, 16, 13, 5, 5), hex('#ffb020', 0.8));
    r.paint(
      polygon([
        [8, 11],
        [31, 16],
        [8, 21],
      ]),
      '#fff2a8',
    );
    return r.paint(circle(10, 16, 4), '#ffffff');
  },
  impact: (r) => {
    r.paint(star(16, 16, 13, 4, 6, 0.3), hex('#ffd27a', 0.9));
    return r.paint(circle(16, 16, 3.5), '#ffffff');
  },
  explosion: (r) => {
    r.paint(star(64, 64, 62, 44, 11, 0.2), hex('#5a3a2a', 0.55));
    r.paint(star(64, 64, 52, 36, 9), '#ff6a1a');
    r.paint(circle(64, 64, 30), '#ffb020');
    return r.paint(circle(64, 64, 15), '#fff2a8');
  },
  reticle: (r) => {
    const cross = union(
      segment(16, 2, 16, 10, 1),
      segment(16, 22, 16, 30, 1),
      segment(2, 16, 10, 16, 1),
      segment(22, 16, 30, 16, 1),
      ring(16, 16, 7, 1.5),
    );
    r.paint(grow(cross, 1.5), OUT);
    r.paint(cross, '#ffffff');
    return r.paint(circle(16, 16, 1.2), '#ff4040');
  },
};

// ---- signposts ------------------------------------------------------------------------------

/** A post seen from above: a short stub and its shadow, under the sign. */
function post(r: Raster): Raster {
  r.paint(ellipse(34, 50, 9, 4), hex('#000000', 0.3));
  return r.shape(box(32, 46, 3, 8, 1), '#5a4128', OUT, 2);
}

const woodGrain = (x: number, y: number): Rgba => {
  const plank = Math.floor(y / 9);
  const base = mix(hex('#8a6239'), hex('#a8794a'), noise(plank, 0, 3));
  const seam = y % 9 === 0 ? 0.5 : 0;
  return mix(base, hex('#2a1a0c'), seam + noise(x >> 2, y, plank) * 0.15);
};

/** 9-slice frame: an outer border, an inner panel, corner studs. */
function frame(
  r: Raster,
  border: Rgba | ((x: number, y: number) => Rgba),
  panel: Rgba | ((x: number, y: number) => Rgba),
  bw: number,
  radius: number,
  stud?: string,
): Raster {
  const outer = box(48, 48, 46, 46, radius);
  const inner = box(48, 48, 46 - bw, 46 - bw, Math.max(1, radius - bw / 2));
  r.paint(grow(outer, 2), OUT);
  r.shade((x, y) => (typeof border === 'function' ? border(x, y) : border), outer);
  r.shade((x, y) => (typeof panel === 'function' ? panel(x, y) : panel), inner);
  if (stud) {
    for (const [cx, cy] of [
      [8, 8],
      [88, 8],
      [8, 88],
      [88, 88],
    ] as const) {
      r.shape(circle(cx, cy, 2.6), stud, OUT, 1);
    }
  }
  return r;
}

function signRecipes() {
  return {
    sign_post_plain: (r: Raster) => {
      post(r);
      return r.shape(box(32, 30, 20, 12, 2), '#8c949c', OUT, 2.5);
    },
    sign_post_wood: (r: Raster) => {
      post(r);
      r.paint(grow(box(32, 30, 22, 13, 1, -0.05), 2.5), OUT);
      r.shade((x, y) => woodGrain(x, y), box(32, 30, 22, 13, 1, -0.05));
      r.paint(circle(13, 24, 1.4), '#2a2a2a');
      return r.paint(circle(51, 22, 1.4), '#2a2a2a');
    },
    sign_clipboard: (r: Raster) => {
      r.paint(box(34, 35, 17, 22, 2, 0.12), hex('#000000', 0.3));
      r.shape(box(32, 32, 17, 22, 3, 0.12), '#7a5232', OUT, 2.5);
      r.paint(box(32, 34, 13, 17, 1, 0.12), '#efe6cf');
      for (let i = 0; i < 4; i++)
        r.paint(box(32 - i * 0.6, 28 + i * 6, 9, 0.8, 0, 0.12), hex('#5a6470', 0.8));
      return r.shape(box(30.5, 12, 7, 3, 1.5, 0.12), '#b8bec6', OUT, 1.5);
    },
    sign_plate: (r: Raster) => {
      post(r);
      r.shape(box(32, 30, 21, 13, 2), '#4f5a34', OUT, 2.5);
      r.paint(box(32, 30, 12, 2.2), '#e8dfbd');
      for (const [x, y] of [
        [14, 20],
        [50, 20],
        [14, 40],
        [50, 40],
      ] as const) {
        r.paint(circle(x, y, 1.6), '#2a2f1e');
      }
      return r;
    },
    target_dummy: (r: Raster) => {
      r.paint(ellipse(34, 36, 24, 22), hex('#000000', 0.3));
      r.shape(circle(32, 32, 24), '#f4efe0', OUT, 3);
      r.paint(ring(32, 32, 17, 5), '#c0392b');
      r.paint(ring(32, 32, 8, 4), '#c0392b');
      return r.paint(circle(32, 32, 3), '#c0392b');
    },
    target_down: (r: Raster) => {
      r.shape(ellipse(32, 36, 26, 10, 0.2), '#a07444', OUT, 2.5);
      return r.paint(ellipse(32, 36, 12, 4, 0.2), hex('#c0392b', 0.7));
    },
    sign_map_table: (r: Raster) => {
      r.paint(box(130, 84, 124, 74, 6), hex('#000000', 0.3));
      r.shape(box(128, 80, 124, 74, 6), '#6b4a2a', OUT, 3);
      r.shade(
        (x, y) => mix(hex('#c9b98a'), hex('#a8c48a'), noise(x >> 4, y >> 4, 21) * 0.9),
        box(128, 80, 110, 62, 2),
      );
      r.paint(segment(40, 60, 120, 100, 2.5), hex('#c0392b', 0.9));
      r.paint(segment(120, 100, 200, 50, 2.5), hex('#c0392b', 0.9));
      for (const [x, y] of [
        [40, 60],
        [120, 100],
        [200, 50],
      ] as const) {
        r.shape(circle(x, y, 5), '#e74c3c', OUT, 1.5);
      }
      return r;
    },
    sign_tv: (r: Raster) => {
      post(r);
      r.shape(box(32, 28, 22, 16, 3), '#2b2f36', OUT, 2.5);
      return r.paint(box(32, 28, 17, 11, 2), '#5aa0c8');
    },
    sign_trophy: (r: Raster) => {
      r.shape(box(32, 32, 24, 20, 2), '#5a3d22', OUT, 2.5);
      r.paint(box(32, 32, 20, 16, 1), hex('#bfe3ff', 0.6));
      r.shape(circle(22, 32, 5), '#ffd34d', OUT, 1.5);
      r.shape(regular(36, 30, 6, 5), '#c0c6cc', OUT, 1.5);
      return r.shape(circle(45, 34, 4), '#cd7f32', OUT, 1.5);
    },
    sign_gun_table: (r: Raster) => {
      r.shape(box(48, 24, 44, 18, 3), '#7a5a3a', OUT, 2.5);
      r.paint(segment(14, 16, 50, 16, 2), '#2a2a2a');
      r.paint(segment(18, 26, 60, 26, 2.5), '#2a2a2a');
      r.paint(segment(56, 14, 84, 14, 3.5), '#4f5a34');
      r.shape(circle(76, 30, 4), '#4f5a34', OUT, 1.5);
      return r.shape(circle(66, 32, 4), '#4f5a34', OUT, 1.5);
    },
    // HQ stations: labelled boxes until the real art arrives.
    campaign_table: (r: Raster) => labelledBox(r, '#6b4a2b', 'Campaign table'),
    mission_table: (r: Raster) => labelledBox(r, '#596068', 'Mission table'),
    projector: (r: Raster) => labelledBox(r, '#2b2f36', 'Projector'),
    records_desk: (r: Raster) => labelledBox(r, '#7a5a3a', 'Records desk'),
    stats_desk: (r: Raster) => labelledBox(r, '#5a4a3a', 'Stats desk'),
    lab_terminal: (r: Raster) => labelledBox(r, '#4c5560', 'Lab terminal'),
    armory_rack: (r: Raster) => labelledBox(r, '#4f5a34', 'Armory'),
    flag_stand: (r: Raster) => labelledBox(r, '#5a4a2a', 'Flag'),
    comms_desk: (r: Raster) => labelledBox(r, '#2e4a5a', 'Comms'),
    editor_table: (r: Raster) => labelledBox(r, '#6a5a3a', 'Map editor'),
    weapon_bench: (r: Raster) => labelledBox(r, '#4a4f55', 'Weapon lab'),
    arena_table: (r: Raster) => labelledBox(r, '#5a6a3a', 'Arena'),
    mannequin: (r: Raster) => labelledBox(r, '#4f6a5a', 'Soldier lab'),
    hq_truck: (r: Raster) => {
      r.shape(box(48, 36, 36, 30, 6), '#4f5a34', OUT, 3);
      r.shape(box(48, 122, 42, 64, 4), '#5d6a3e', OUT, 3);
      r.paint(box(48, 122, 34, 56, 2), '#3d4628');
      return label(r, 'Truck');
    },
    // The game's logo over the HQ board: a plate with the name until the real logo.
    hq_logo: (r: Raster) => labelledBox(r, '#2a2f22', 'Army of One'),
    hub_banner: (r: Raster) => {
      r.shape(box(256, 64, 248, 56, 4), '#4f5a34', OUT, 3);
      r.paint(box(256, 64, 238, 46, 2), hex('#3d4628', 0.8));
      for (const x of [20, 492]) r.shape(circle(x, 14, 4), '#c8c0a0', OUT, 1.5);
      return r;
    },
    frame_plain: (r: Raster) => frame(r, hex('#c9d1d9', 0.95), hex('#14181d', 0.9), 3, 10),
    frame_wood: (r: Raster) =>
      frame(
        r,
        (x, y) => mix(woodGrain(y, x), hex('#2a1a0c'), 0.35),
        (x, y) => woodGrain(x, y),
        9,
        6,
        '#3a3a3a',
      ),
    frame_clipboard: (r: Raster) =>
      frame(
        r,
        (x, y) => mix(hex('#7a5232'), hex('#5a3a20'), noise(x >> 3, y >> 3, 4) * 0.5),
        hex('#f1ead6'),
        8,
        8,
      ),
    frame_plate: (r: Raster) =>
      frame(
        r,
        (x, y) => mix(hex('#3d4628'), hex('#2a301b'), noise(x >> 1, y >> 1, 8) * 0.6),
        (x, y) => mix(hex('#56623a'), hex('#4a5531'), noise(x >> 2, y >> 2, 6) * 0.6),
        7,
        4,
        '#c8c0a0',
      ),
  };
}

// ---- props: a box with its name on it, a pale stripe along its front -----------------

const PROP_COLORS: Record<PropDef['where'], string> = {
  house: '#8c6f9c',
  garage: '#5f7f9c',
  yard: '#5f8a4a',
  office: '#9c8453',
  depot: '#a06a45',
  base: '#6b7a52',
  battlefield: '#6d6f5c',
};

/** 5 × 7 capitals, one row per string. */
const GLYPHS: Record<string, string> = {
  A: '01110 10001 10001 11111 10001 10001 10001',
  B: '11110 10001 10001 11110 10001 10001 11110',
  C: '01111 10000 10000 10000 10000 10000 01111',
  D: '11110 10001 10001 10001 10001 10001 11110',
  E: '11111 10000 10000 11110 10000 10000 11111',
  F: '11111 10000 10000 11110 10000 10000 10000',
  G: '01111 10000 10000 10011 10001 10001 01111',
  H: '10001 10001 10001 11111 10001 10001 10001',
  I: '11111 00100 00100 00100 00100 00100 11111',
  J: '00111 00010 00010 00010 00010 10010 01100',
  K: '10001 10010 10100 11000 10100 10010 10001',
  L: '10000 10000 10000 10000 10000 10000 11111',
  M: '10001 11011 10101 10101 10001 10001 10001',
  N: '10001 11001 10101 10011 10001 10001 10001',
  O: '01110 10001 10001 10001 10001 10001 01110',
  P: '11110 10001 10001 11110 10000 10000 10000',
  Q: '01110 10001 10001 10001 10101 10010 01101',
  R: '11110 10001 10001 11110 10100 10010 10001',
  S: '01111 10000 10000 01110 00001 00001 11110',
  T: '11111 00100 00100 00100 00100 00100 00100',
  U: '10001 10001 10001 10001 10001 10001 01110',
  V: '10001 10001 10001 10001 10001 01010 00100',
  W: '10001 10001 10001 10101 10101 11011 10001',
  X: '10001 10001 01010 00100 01010 10001 10001',
  Y: '10001 10001 01010 00100 00100 00100 00100',
  Z: '11111 00001 00010 00100 01000 10000 11111',
};

/** The label as big as it fits: on one line or a word per line, across or up the side. */
function label(r: Raster, text: string): Raster {
  const words = text.toUpperCase().split(' ');
  let best = { scale: 0, lines: [] as string[], up: false };
  for (const up of [false, true]) {
    for (const lines of [[words.join(' ')], words]) {
      const [w, h] = up ? [r.h, r.w] : [r.w, r.h];
      const across = Math.max(...lines.map((l) => l.length * 6 - 1));
      const scale = Math.min(
        4,
        Math.floor(Math.min((w - 4) / across, (h - 3) / (lines.length * 9 - 2))),
      );
      if (scale > best.scale) best = { scale, lines, up };
    }
  }
  const { scale, lines, up } = best;
  if (!scale) return r; // too thin for words
  const [W, H] = up ? [r.h, r.w] : [r.w, r.h];
  const on = new Set<string>();
  lines.forEach((line, i) => {
    const x0 = Math.floor((W - (line.length * 6 - 1) * scale) / 2);
    const y0 = Math.floor((H - (lines.length * 9 - 2) * scale) / 2) + i * 9 * scale;
    [...line].forEach((ch, c) =>
      GLYPHS[ch]?.split(' ').forEach((row, gy) =>
        [...row].forEach((bit, gx) => {
          if (bit !== '1') return;
          for (let a = 0; a < scale; a++)
            for (let b = 0; b < scale; b++) {
              const x = x0 + (c * 6 + gx) * scale + a;
              const y = y0 + gy * scale + b;
              on.add(up ? `${y},${r.h - 1 - x}` : `${x},${y}`);
            }
        }),
      ),
    );
  });
  return r.shade((x, y) => (on.has(`${x},${y}`) ? hex('#ffffff') : null));
}

function propPlaceholder(r: Raster, key: PropKey): Raster {
  const p = PROPS[key];
  const color = PROP_COLORS[p.where];
  if (key === 'tree_canopy' || key === 'tree_trunk') {
    const c = r.w / 2;
    r.shape(circle(c, c, c - 2), key === 'tree_trunk' ? '#6b4a2c' : '#4f7f3a', OUT, 1.5);
    return label(r, p.label);
  }
  const ow = Math.min(2, r.h / 8);
  r.shape(box(r.w / 2, r.h / 2, r.w / 2 - ow, r.h / 2 - ow), color, OUT, ow);
  const stripe = Math.min(3, r.h / 6);
  r.paint(box(r.w / 2, r.h - ow - stripe / 2, r.w / 2 - ow, stripe / 2), hex('#ffffff', 0.55));
  return label(r, p.label);
}

/** A coloured box with its name on it: placeholders for things that will be drawn later. */
function labelledBox(r: Raster, color: string, text: string): Raster {
  const ow = Math.min(3, r.h / 8);
  r.shape(box(r.w / 2, r.h / 2, r.w / 2 - ow, r.h / 2 - ow, 4), color, OUT, ow);
  return label(r, text);
}

/** An NPC: a circle (a soldier from above) with their job written across. */
function npcPlaceholder(r: Raster, key: NpcKey): Raster {
  const c = r.w / 2;
  r.shape(circle(c, c, c - 2), '#4f6a8a', OUT, 2);
  return label(r, NPCS[key].label);
}

export function renderImage(key: ImageKey, w: number, h: number): Raster {
  const npc = key.replace(/^npc_/, '');
  if (key.startsWith('npc_') && isNpcKey(npc)) return npcPlaceholder(new Raster(w, h), npc);
  const prop = key.replace(/^prop_/, '');
  if (key.startsWith('prop_') && isPropKey(prop)) return propPlaceholder(new Raster(w, h), prop);
  const recipe = IMAGE_RECIPES[key as PlaceholderImageKey];
  if (!recipe) throw new Error(`No placeholder recipe for delivered art: ${key}`);
  return recipe(new Raster(w, h));
}
