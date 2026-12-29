import { loadImage } from '../assets/load-image';
import { TERRAIN_ART } from '../../content/terrain-art';
import type { GroundKind } from '../../content/ground';
import { drawPaintedFeatures } from './concealment-art';
import { canvasConcealmentPainter } from './concealment-canvas';
import {
  TERRAIN_LAYERS,
  TRANSITION_MASKS,
  edgeStyle,
  isPaintedSurfaceFeature,
  transitionDistance,
  terrainEdges,
  terrainSurfaceRows,
  kindAt,
  type EdgeStyle,
} from './transition-rules';

export const TERRAIN_EDGE_ATLAS_KEY = 'terrain_edge_atlas';
const TILE = 26,
  GUTTER = 1,
  STRIDE = TILE + GUTTER * 2,
  COLUMNS = 73;
const PERIOD = TILE * 2;

// Tileable value noise, sampled at different scales for drifts, clumps and grit.
function pavementNoise(u: number, v: number, count: number): number {
  const x = u * count;
  const y = v * count;
  const left = Math.floor(x);
  const top = Math.floor(y);
  const weight = (t: number) => t * t * (3 - 2 * t);
  const tx = weight(x - left);
  const ty = weight(y - top);
  const sample = (col: number, row: number) => {
    const key = (col % count) + (row % count) * count + count * count;
    return (Math.imul(key ^ (key >>> 4), 0x9e3779b1) >>> 0) / 0xffffffff;
  };
  const north = sample(left, top) * (1 - tx) + sample(left + 1, top) * tx;
  const south = sample(left, top + 1) * (1 - tx) + sample(left + 1, top + 1) * tx;
  return north * (1 - ty) + south * ty;
}

const PAVEMENT_GRAIN = Float32Array.from({ length: PERIOD * PERIOD }, (_, index) => {
  const u = ((index % PERIOD) + 0.5) / PERIOD;
  const v = (Math.floor(index / PERIOD) + 0.5) / PERIOD;
  return (
    0.2 * (pavementNoise(u, v, 4) - 0.5) +
    0.13 * (pavementNoise(u, v, 11) - 0.5) +
    0.1 * (pavementNoise(u, v, 23) - 0.5)
  );
});

export type TerrainImages = Record<GroundKind, CanvasImageSource>;
interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface TerrainAtlas {
  canvas: HTMLCanvasElement;
  frames: Map<string, Box>;
}
export const edgeFrame = (kind: GroundKind, style: EdgeStyle, mask: number, x: number, y: number) =>
  `${kind}:${style}:${mask}:${x & 1}:${y & 1}`;

/** Shared by the Canvas editor and Phaser. Reusable masks choose actual textured edges,
 * outer/inner corners and multi-terrain junctions without a bespoke sheet for each pair. */
export function buildTerrainAtlas(images: TerrainImages): TerrainAtlas {
  const entries: { kind: GroundKind; style: EdgeStyle; mask: number; px: number; py: number }[] =
    [];
  const surfaces = TERRAIN_LAYERS.filter((kind) => !isPaintedSurfaceFeature(kind));
  for (const kind of surfaces) {
    const styles = new Set(surfaces.map((under) => edgeStyle(kind, under)));
    for (const style of styles) {
      if (!style) continue;
      for (const mask of TRANSITION_MASKS.filter((m) => m !== 0))
        for (let py = 0; py < 2; py++)
          for (let px = 0; px < 2; px++) entries.push({ kind, style, mask, px, py });
    }
  }
  const canvas = document.createElement('canvas');
  canvas.width = COLUMNS * STRIDE;
  canvas.height = Math.ceil(entries.length / COLUMNS) * STRIDE;
  const ctx = canvas.getContext('2d')!;
  const cell = document.createElement('canvas');
  cell.width = TILE;
  cell.height = TILE;
  const c = cell.getContext('2d', { willReadFrequently: true })!;
  const frames = new Map<string, Box>();
  const distances = new Map<string, Float32Array>();
  entries.forEach(({ kind, style, mask, px, py }, index) => {
    c.clearRect(0, 0, TILE, TILE);
    c.drawImage(images[kind], px * 64, py * 64, 64, 64, 0, 0, TILE, TILE);
    const pixels = c.getImageData(0, 0, TILE, TILE);
    const shapeKey = `${style}:${mask}`;
    let shape = distances.get(shapeKey);
    if (!shape) {
      shape = new Float32Array(TILE * TILE);
      for (let y = 0; y < TILE; y++)
        for (let x = 0; x < TILE; x++)
          shape[y * TILE + x] = transitionDistance(mask, (x + 0.5) / TILE, (y + 0.5) / TILE, style);
      distances.set(shapeKey, shape);
    }
    for (let y = 0; y < TILE; y++)
      for (let x = 0; x < TILE; x++) {
        const k = (y * TILE + x) * 4,
          d = shape[y * TILE + x]!;
        const alpha = Math.max(0, Math.min(1, d * TILE + 0.5));
        if (style === 'surface-spill') {
          const grain = PAVEMENT_GRAIN[(y + py * TILE) * PERIOD + x + px * TILE]!;
          const fade = Math.max(0, Math.min(1, (d + grain) / 0.23));
          const seam = Math.max(0, Math.min(1, (d - 0.18) / 0.085));
          pixels.data[k + 3] = Math.round(Math.max(seam, fade * fade * (3 - 2 * fade)) * 255);
          continue;
        }
        if (style === 'paving-joint' && d < 0.045) {
          // A thin, recessed joint between two different constructed materials.
          const joint = Math.max(0, 1 - Math.abs(d - 0.016) / 0.043);
          for (let channel = 0; channel < 3; channel++)
            pixels.data[k + channel] = Math.round(pixels.data[k + channel]! * (1 - 0.6 * joint));
          pixels.data[k + 3] = Math.round(Math.max(alpha, joint * 0.85) * 255);
          continue;
        }
        // A square cap over a dark face makes a wall read as raised above the floor.
        if (style === 'wall') {
          const color = d >= 0.102 ? [143, 149, 149] : [25, 30, 33];
          const mix = d >= 0.102 ? 0.7 : 0.74;
          for (let channel = 0; channel < 3; channel++)
            pixels.data[k + channel] = Math.round(
              pixels.data[k + channel]! * (1 - mix) + color[channel]! * mix,
            );
          const shadow = Math.max(0, 1 + Math.min(0, d) / 0.045) * 0.46;
          pixels.data[k + 3] = Math.round(Math.max(alpha, shadow) * 255);
          continue;
        }
        // Keep the slab square. Tint the water just outside its edge, then leave a small gap
        // before the broken ripple. The periodic pattern meets at opposite cell borders.
        if (style === 'paved-shore' && d < 0) {
          const u = (x + 0.5) / TILE;
          const v = (y + 0.5) / TILE;
          const wave = Math.sin(u * Math.PI * 6) * Math.sin(v * Math.PI * 6);
          const shadow = Math.max(0, 1 + d / 0.041) * 0.9;
          const ripple =
            Math.max(0, 1 - Math.abs(d + 0.075 + wave * 0.012) / 0.022) * (0.3 + wave * 0.2);
          const color = shadow > 0 ? [14, 33, 43] : [161, 198, 200];
          for (let channel = 0; channel < 3; channel++) pixels.data[k + channel] = color[channel]!;
          pixels.data[k + 3] = Math.round(Math.max(shadow, ripple) * 255);
          continue;
        }
        if (style === 'ice-bank' && d < 0.04) {
          // Frost at the shelf edge and a soft blue shadow on the water underneath it.
          const rim = Math.max(0, 1 - Math.abs(d - 0.025) / 0.045);
          const shade = Math.max(0, 1 + Math.min(0, d) / 0.09);
          const tint = d < 0 ? [102, 154, 180] : [220, 241, 244];
          for (let channel = 0; channel < 3; channel++)
            pixels.data[k + channel] = Math.round(
              pixels.data[k + channel]! * (1 - rim * 0.68) + tint[channel]! * rim * 0.68,
            );
          pixels.data[k + 3] = Math.round(Math.max(alpha, shade * 0.34) * 255);
          continue;
        }
        // Paint into the water beyond the bank. Fade the silt into the existing water
        // texture, using the same edge distance at straight edges and corners.
        if (style === 'shore' && d < 0) {
          const silt = Math.max(0, 1 + d / 0.14);
          const ripple = Math.max(0, 1 - Math.abs(d + 0.052) / 0.032);
          const waterColor = [102 + 62 * ripple, 134 + 51 * ripple, 121 + 56 * ripple];
          for (let channel = 0; channel < 3; channel++)
            pixels.data[k + channel] = Math.round(waterColor[channel]!);
          pixels.data[k + 3] = Math.round((silt * 0.32 + ripple * 0.26) * 255);
          continue;
        }
        if (style === 'shore' && d < 0.075) {
          const col = [173, 151, 107];
          const mix = 0.8 * (1 - d / 0.075);
          for (let channel = 0; channel < 3; channel++)
            pixels.data[k + channel] = Math.round(
              pixels.data[k + channel]! * (1 - mix) + col[channel]! * mix,
            );
        } else if ((style === 'rock' || style === 'hard') && d >= 0 && d < 0.025) {
          for (let channel = 0; channel < 3; channel++)
            pixels.data[k + channel] = Math.round(pixels.data[k + channel]! * 0.68);
        }
        pixels.data[k + 3] = Math.round(alpha * 255);
      }
    const box = {
      x: (index % COLUMNS) * STRIDE + GUTTER,
      y: Math.floor(index / COLUMNS) * STRIDE + GUTTER,
      w: TILE,
      h: TILE,
    };
    // Extrude border pixels into the gutter: linear filtering must not reveal a grid of
    // transparent lines where two neighbouring transition frames meet.
    const padded = ctx.createImageData(STRIDE, STRIDE);
    for (let y = 0; y < STRIDE; y++)
      for (let x = 0; x < STRIDE; x++) {
        const src =
          (Math.min(TILE - 1, Math.max(0, y - GUTTER)) * TILE +
            Math.min(TILE - 1, Math.max(0, x - GUTTER))) *
          4;
        const dst = (y * STRIDE + x) * 4;
        for (let channel = 0; channel < 4; channel++)
          padded.data[dst + channel] = pixels.data[src + channel]!;
      }
    ctx.putImageData(padded, box.x - GUTTER, box.y - GUTTER);
    frames.set(edgeFrame(kind, style, mask, px, py), box);
  });
  return { canvas, frames };
}

export function drawTerrainCanvas(
  ctx: CanvasRenderingContext2D,
  rows: readonly string[],
  cellPx: number,
  images: TerrainImages,
  atlas: TerrainAtlas,
): void {
  const surfaceRows = terrainSurfaceRows(rows);
  surfaceRows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const kind = kindAt(surfaceRows, x, y);
      if (!kind) continue;
      ctx.drawImage(
        images[kind],
        (x & 1) * 64,
        (y & 1) * 64,
        64,
        64,
        x * cellPx,
        y * cellPx,
        cellPx,
        cellPx,
      );
    }
  });
  surfaceRows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++)
      for (const edge of terrainEdges(surfaceRows, x, y)) {
        const box = atlas.frames.get(edgeFrame(edge.kind, edge.style, edge.mask, x, y))!;
        ctx.drawImage(
          atlas.canvas,
          box.x,
          box.y,
          box.w,
          box.h,
          x * cellPx,
          y * cellPx,
          cellPx,
          cellPx,
        );
      }
  });
  drawPaintedFeatures(canvasConcealmentPainter(ctx), rows, cellPx);
}

/** UI-only image loading. Phaser supplies its already-loaded sources instead. */
export async function loadTerrainImages(
  url: (key: (typeof TERRAIN_ART)[GroundKind]) => string,
): Promise<TerrainImages> {
  const entries = await Promise.all(
    TERRAIN_LAYERS.map(async (kind) => {
      const img = await loadImage(url(TERRAIN_ART[kind]));
      return [kind, img] as const;
    }),
  );
  return Object.fromEntries(entries) as TerrainImages;
}
