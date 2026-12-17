/**
 * (2026-12, [D209]) Arena maps as editor documents. The arena's built-in layouts (open, woods,
 * rubble, trenches, town, indoors) become `kind: 'arena'` scenarios the editor opens as templates;
 * what the owner draws plays in the arena (`ArenaConfig.map`), and the ones handed over become
 * official (`src/content/arenas/`). Pure TS.
 */
import { BLOCK_VERSION, type BlockDef, type BlockItem, type CellRect } from './block';
import { ARENA_SIZES, formationZone, type ArenaSize } from './arena';
import { arenaTerrain, type ArenaTerrain } from './arena-terrain';
import type { Rect } from '../sim/world/map';

/** World units per tile of an arena map: 1600 × 1000 is 40 × 25 tiles. */
export const ARENA_CELL = 40;

/** A built-in layout as an arena map to edit (`id`, `name` as given). */
export function terrainDoc(
  kind: ArenaTerrain,
  id: string,
  name: string,
  size: ArenaSize = 'small',
): BlockDef {
  const { w: W, h: H } = ARENA_SIZES[size];
  const zone = { size };
  const t = arenaTerrain(kind, W, H, [formationZone(zone, 'left'), formationZone(zone, 'right')]);
  const cs = ARENA_CELL;
  const cell = (r: Rect): CellRect =>
    [r.x / cs, r.y / cs, r.w / cs, r.h / cs].map(tidy) as CellRect;
  let n = 0;
  const next = (k: string) => `${k}-${++n}`;
  const items: BlockItem[] = [
    ...t.walls.map((r): BlockItem => ({
      id: next('wall'),
      priority: 0,
      kind: 'wall',
      rect: cell(r),
    })),
    ...t.cover.map((c): BlockItem => ({
      id: next('cover'),
      priority: 0,
      kind: 'cover',
      rect: cell(c.rect),
      material: c.material,
    })),
    ...t.concealment.flatMap((a): BlockItem[] =>
      a.kind === 'bush' || a.kind === 'trench'
        ? [{ id: next(a.kind), priority: 0, kind: a.kind, rect: cell(a.rect) }]
        : [],
    ),
    ...t.roofs.map((r): BlockItem => ({
      id: next('roof'),
      priority: 0,
      kind: 'roof',
      rect: cell(r),
    })),
  ];
  const cols = Math.ceil(W / cs);
  const rows = Math.ceil(H / cs);
  return {
    v: BLOCK_VERSION,
    id,
    name,
    kind: 'arena',
    cellSize: cs,
    ground: Array.from({ length: rows }, () => 'G'.repeat(cols)),
    items,
    groups: [],
  };
}

/** Rounds away float noise (1/1000 of a tile). */
function tidy(v: number): number {
  return Math.round(v * 1000) / 1000;
}
