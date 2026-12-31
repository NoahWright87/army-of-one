/**
 * How the editor's drawn pieces get their size. No DOM.
 *
 * - **Lines** (walls, cover, gates, ladders): a drag sets the length along a row or column,
 *   whole tiles at a time; the thickness is fixed (`LINE_THICKNESS`), so the art repeats along
 *   the line as in the game. A tap makes a one-tile piece.
 * - **Stamps** (props, practice targets): a fixed size (`PROP_WIDTH`), centred where you let go.
 * - **Areas** (raised ground, water, ground mist, bushes, trenches): the drag is the rectangle.
 */
import { imageAsset, type ImageKey } from '../../content/assets';
import { DEFAULT_PROP_WIDTH, LINE_THICKNESS, PROP_WIDTH } from '../../content/editor-pieces';
import { PROP_KEYS, PROPS, propImage, isPropKey } from '../../content/props';
import { BLOCK_TUNING } from '../../content/tuning';
import type { BlockItem, CellRect, ItemKind } from '../../gen/block';
import type { Vec2 } from '../../sim/core/vec';
import type { CoverMaterial } from '../../sim/world/map';

export type PieceShape = 'line' | 'stamp' | 'area' | 'point';

export function pieceShape(kind: ItemKind): PieceShape {
  switch (kind) {
    case 'wall':
    case 'cover':
    case 'gate':
    case 'ladder':
      return 'line';
    case 'prop':
    case 'target':
    case 'station':
      return 'stamp';
    case 'raised':
    case 'hill':
    case 'roof':
    case 'water':
    case 'mist':
    case 'bush':
    case 'trench':
    case 'cue':
      return 'area';
    default:
      return 'point';
  }
}

/** A line piece's fixed thickness, in tiles. */
export function lineThickness(kind: ItemKind, material?: CoverMaterial): number {
  if (kind === 'cover') return LINE_THICKNESS.cover[material ?? 'sandbags'];
  if (kind === 'wall' || kind === 'gate' || kind === 'ladder') return LINE_THICKNESS[kind];
  return 0.5;
}

const half = (v: number) => Math.round(v * 2) / 2;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * A line from `a` to `b` (cells) in a `world` of `w` × `h` cells: along whichever axis the drag
 * went furthest, covering every tile it crossed (at least one), centred on the nearest half
 * line across.
 */
export function lineRect(a: Vec2, b: Vec2, thickness: number, world: Vec2): CellRect {
  const horizontal = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
  const along = (lo: number, hi: number, max: number): [number, number] => {
    const start = clamp(Math.floor(lo), 0, max - 1);
    const end = clamp(Math.max(start + 1, Math.ceil(hi)), start + 1, max);
    return [start, end - start];
  };
  const across = (v: number, max: number) =>
    clamp(half(v) - thickness / 2, 0, Math.max(0, max - thickness));
  if (horizontal) {
    const [x, len] = along(Math.min(a.x, b.x), Math.max(a.x, b.x), world.x);
    return [x, across(a.y, world.y), len, thickness];
  }
  const [y, len] = along(Math.min(a.y, b.y), Math.max(a.y, b.y), world.y);
  return [across(a.x, world.x), y, thickness, len];
}

export const namedStamps = PROP_KEYS.filter((k) => imageAsset(propImage(k)).status === 'final');

function stampKey(image: ImageKey) {
  const key = image.slice('prop_'.length);
  return image.startsWith('prop_') && isPropKey(key) ? key : undefined;
}

/** Use the same collision and cover rules as generated floor plans. */
export function propStamp(image: ImageKey, rect: CellRect) {
  const prop = stampKey(image);
  if (prop) {
    const plays = PROPS[prop].plays;
    const base = { prop, rect, facing: 90 };
    if (plays === 'solid') return { ...base, kind: 'wall' as const };
    if (plays === 'hedge') return { ...base, kind: 'bush' as const };
    if (plays !== 'none') return { ...base, kind: 'cover' as const, material: plays };
  }
  return { kind: 'prop' as const, image, rect };
}

/** A stamp's fixed size in cells: its width in world units over `cellSize`, height by picture. */
export function stampSize(image: ImageKey, cellSize: number): { w: number; h: number } {
  const prop = stampKey(image);
  if (prop) {
    const [w, h] = PROPS[prop].size;
    const scale = BLOCK_TUNING.floorPlan.unitsPerFoot / cellSize;
    return { w: w * scale, h: h * scale };
  }
  const width = (PROP_WIDTH[image] ?? DEFAULT_PROP_WIDTH) / cellSize;
  const { w, h } = imageAsset(image).size;
  return { w: width, h: (width * h) / w };
}

/** A stamp centred on `at` (snapped to half tiles), kept inside the map. */
export function stampRect(image: ImageKey, at: Vec2, cellSize: number, world: Vec2): CellRect {
  const { w, h } = stampSize(image, cellSize);
  return [
    clamp(half(at.x) - w / 2, 0, Math.max(0, world.x - w)),
    clamp(half(at.y) - h / 2, 0, Math.max(0, world.y - h)),
    w,
    h,
  ];
}

/** How big a stamp is next to its usual size (1 = as stamped), whichever way it's turned. */
export function stampScale(image: ImageKey, rect: CellRect, cellSize: number): number {
  const { w, h } = stampSize(image, cellSize);
  return Math.max(rect[2], rect[3]) / Math.max(w, h);
}

/** A stamp at `scale` × its usual size: same centre and proportions, pushed back onto the map. */
export function scaledStamp(
  image: ImageKey,
  rect: CellRect,
  scale: number,
  cellSize: number,
  world: Vec2,
): CellRect {
  const k = scale / stampScale(image, rect, cellSize);
  const round = (v: number) => Math.round(v * 1000) / 1000;
  const w = round(rect[2] * k);
  const h = round(rect[3] * k);
  return [
    round(clamp(rect[0] + rect[2] / 2 - w / 2, 0, Math.max(0, world.x - w))),
    round(clamp(rect[1] + rect[3] / 2 - h / 2, 0, Math.max(0, world.y - h))),
    w,
    h,
  ];
}

/** A line piece with a new length (tiles), keeping its start, direction and thickness. */
export function withLength(rect: CellRect, length: number): CellRect {
  const [x, y, w, h] = rect;
  return w >= h ? [x, y, length, h] : [x, y, w, length];
}

/** A line piece's length (its long side). */
export const lineLength = ([, , w, h]: CellRect) => Math.max(w, h);

/**
 * A line piece re-thickened for a new material (crates are thicker than sandbags), keeping its
 * centre line and length.
 */
export function rethickened(item: BlockItem, thickness: number): CellRect | null {
  if (!('rect' in item)) return null;
  const [x, y, w, h] = item.rect;
  if (w >= h) return [x, y + h / 2 - thickness / 2, w, thickness];
  return [x + w / 2 - thickness / 2, y, thickness, h];
}
