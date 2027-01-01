/**
 * The campaign board: the missions' own tiles, and country made up between them. Near a mission
 * the country copies the tiles along its edge, then thins out into fields, so they seem to join.
 */
import type { BoardPoint, BoardStroke, CampaignDef } from '../../content/campaigns';
import { GROUND, isGroundKind, type GroundKind } from '../../content/ground';
import { findMap } from '../../content/maps';
import { BLOCK_TUNING } from '../../content/tuning';
import type { MapDef } from '../../sim/world/map';
import { drawMapSketch } from '../worldmap/map-draw';

const TILE = BLOCK_TUNING.cellSize;
/** How far a mission's edge reaches into the country, in tiles; the first few are copied exactly. */
const SOLID = 2;
const REACH = 16;
const BEACH = 24;

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A mission's place on a board, in tiles. */
export interface Patch extends Box {
  map: MapDef;
}

export interface Board {
  view: Box;
  patches: readonly Patch[];
  coast: number;
  strokes: readonly BoardStroke[];
}

const patchOf = (map: MapDef, [x, y]: BoardPoint): Patch => ({
  map,
  x,
  y,
  w: map.width / TILE,
  h: map.height / TILE,
});

export function campaignBoard(c: CampaignDef): Board {
  const [x, y, w, h] = c.view;
  return {
    view: { x, y, w, h },
    patches: c.missions.map((m) => patchOf(findMap(m.id)!, m.at)),
    coast: c.coast,
    strokes: c.strokes,
  };
}

/** A mission by itself, with country around it. */
export function soloBoard(map: MapDef): Board {
  const p = patchOf(map, [0, 0]);
  const margin = 5;
  return {
    view: { x: -margin, y: -margin, w: p.w + margin * 2, h: p.h + margin * 2 },
    patches: [p],
    coast: Infinity,
    strokes: [],
  };
}

/** The smallest box of the screen's shape that holds `box`, centered on it. */
export function fitBox(box: Box, aspect: number): Box {
  const w = Math.max(box.w, box.h * aspect);
  const h = w / aspect;
  return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h };
}

/** 0–1, always the same for the same place. */
function noise(x: number, y: number, salt: number): number {
  let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(salt, 2147483647);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 2 ** 32;
}

/** The ground of `map` at a point (world units). */
export function groundAt(map: MapDef, x: number, y: number): GroundKind {
  if (map.water.some((w) => x >= w.x && y >= w.y && x < w.x + w.w && y < w.y + w.h)) return 'W';
  const ch =
    map.ground?.rows[Math.floor(y / map.ground.cellSize)]?.[Math.floor(x / map.ground.cellSize)];
  return ch && isGroundKind(ch) ? ch : 'G';
}

function distanceToPath(path: readonly BoardPoint[], x: number, y: number): number {
  let best = Infinity;
  for (let i = 1; i < path.length; i++) {
    const [ax, ay] = path[i - 1]!;
    const [bx, by] = path[i]!;
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(x - ax - dx * t, y - ay - dy * t));
  }
  return best;
}

/** The made-up country's tile at a board position (whole tiles). */
export function countryTile(board: Board, tx: number, ty: number): GroundKind {
  const x = tx + 0.5;
  const y = ty + 0.5;
  let near: { p: Patch; d: number } | null = null;
  for (const p of board.patches) {
    const d = Math.hypot(Math.max(p.x - x, 0, x - p.x - p.w), Math.max(p.y - y, 0, y - p.y - p.h));
    if (d < REACH && (!near || d < near.d)) near = { p, d };
  }
  const edge = (): GroundKind => {
    const { p } = near!;
    const clamp = (n: number, size: number) => Math.max(0.5, Math.min(size - 0.5, n));
    return groundAt(p.map, clamp(x - p.x, p.w) * TILE, clamp(y - p.y, p.h) * TILE);
  };
  if (near && near.d < SOLID) return edge();
  for (const s of board.strokes) if (distanceToPath(s.path, x, y) <= s.width / 2) return s.ground;
  // In clumps of two tiles, so it reads as land and not as static.
  if (near && noise(tx >> 1, ty >> 1, 1) > (near.d - SOLID) / (REACH - SOLID)) return edge();

  const shore = board.coast + Math.sin(tx / 9) * 2 + Math.sin(tx / 23) * 2;
  if (ty >= shore) return 'W';
  if (ty >= shore - BEACH) return 'S';
  // Fields between hedgerows.
  const fx = Math.floor((tx + Math.sin(ty / 11) * 2) / 17);
  const fy = Math.floor((ty + Math.sin(tx / 13) * 2) / 12);
  const left = Math.floor((tx - 1 + Math.sin(ty / 11) * 2) / 17) !== fx;
  const top = Math.floor((ty - 1 + Math.sin(tx / 13) * 2) / 12) !== fy;
  if ((left && noise(fx, fy, 2) < 0.6) || (top && noise(fx, fy, 3) < 0.6)) return 'U';
  return noise(fx, fy, 4) < 0.1 ? 'H' : 'G';
}

/** Paints what `box` (tiles) shows of the board over the whole canvas. */
export function paintBoard(canvas: HTMLCanvasElement, board: Board, box: Box): void {
  const ctx = canvas.getContext('2d')!;
  const px = canvas.width / box.w;
  const x0 = Math.floor(box.x);
  const y0 = Math.floor(box.y);
  const country = document.createElement('canvas');
  country.width = Math.ceil(box.w) + 2;
  country.height = Math.ceil(box.h) + 2;
  const small = country.getContext('2d')!;
  const image = small.createImageData(country.width, country.height);
  for (let r = 0; r < country.height; r++)
    for (let c = 0; c < country.width; c++) {
      const { color } = GROUND[countryTile(board, x0 + c, y0 + r)];
      image.data.set(
        [color >> 16, (color >> 8) & 255, color & 255, 255],
        (r * country.width + c) * 4,
      );
    }
  small.putImageData(image, 0, 0);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(
    country,
    (x0 - box.x) * px,
    (y0 - box.y) * px,
    country.width * px,
    country.height * px,
  );
  for (const p of board.patches) {
    ctx.setTransform(1, 0, 0, 1, (p.x - box.x) * px, (p.y - box.y) * px);
    // Who and what is waiting there is for the player to find out.
    drawMapSketch(
      ctx,
      {
        ...p.map,
        squads: [],
        mines: [],
        turrets: [],
        capturePoints: [],
        spawnPoints: [],
        bounds: [],
        haze: [],
      },
      px / TILE,
    );
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}
