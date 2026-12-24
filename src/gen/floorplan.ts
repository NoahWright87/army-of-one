/**
 * Real floor plans as map pieces. A plan is written the way it's read off a drawing: wall runs in
 * feet, with the doors and windows in them, and furniture. `floorPlanItems` turns it into ordinary
 * block items (walls, windows, half walls, a roof), so the result opens in the map editor and
 * plays with the rules the game already has.
 *
 * A plan's (0, 0) is its north-west corner. Doors are openings: nothing to open or shut.
 *
 * Pure TS: no DOM, no Phaser.
 */
import { BLOCK_TUNING } from '../content/tuning';
import { isPropKey, PROPS, type PropKey } from '../content/props';
import type { CoverMaterial } from '../sim/world/map';
import type { BlockItem, CellRect } from './block';

/** [kind, start, length]: feet along the wall, from its north or west end. */
export type PlanOpening = ['door' | 'window', number, number];

export interface PlanWall {
  /** The wall's centre line, straight along x or y. */
  from: [number, number];
  to: [number, number];
  openings?: PlanOpening[];
}

/** Furniture and stores: cover you can shoot over, or `solid` for things as tall as a wall. */
export interface PlanFixture {
  /** What it is: a prop's name with spaces ([D251]), or part of the building ("closet"). */
  name: string;
  /** x, y, w, h in feet. */
  rect: [number, number, number, number];
  /** Default: how the prop plays. */
  material?: CoverMaterial | 'solid';
}

export interface FloorPlan {
  id: string;
  name: string;
  /** Where the layout came from. */
  source: string;
  walls: PlanWall[];
  fixtures: PlanFixture[];
  /** Covered areas (x, y, w, h in feet). */
  roofs: [number, number, number, number][];
}

const T = BLOCK_TUNING.floorPlan;
/** Tiles per foot. */
export const CELLS_PER_FOOT = T.unitsPerFoot / BLOCK_TUNING.cellSize;

/** Drops float noise, so the JSON stays readable. */
const tidy = (n: number) => Math.round(n * 1e4) / 1e4;

/**
 * Where a piece of furniture's front points (degrees): of the ways its picture fits, the one that
 * puts its back nearest a wall.
 */
function awayFromWall(prop: PropKey, [x, y, w, h]: PlanFixture['rect'], walls: PlanWall[]): number {
  const [pw, ph] = PROPS[prop].size;
  const square = Math.abs(w - h) < 0.3 || pw === ph;
  const upright = pw > ph === w > h;
  const ways = square ? [90, 270, 0, 180] : upright ? [90, 270] : [0, 180];
  const gap = (facing: number) => {
    const alongX = facing % 180 === 90;
    // The back edge: north of a prop facing south, and so on.
    const back = { 90: y, 270: y + h, 0: x, 180: x + w }[facing]!;
    let best = Infinity;
    for (const { from, to } of walls) {
      if ((from[1] === to[1]) !== alongX) continue;
      const at = alongX ? from[1] : from[0];
      const a = alongX ? [from[0], to[0]] : [from[1], to[1]];
      const [lo, hi] = alongX ? [x, x + w] : [y, y + h];
      if (Math.max(...a) <= lo || Math.min(...a) >= hi) continue;
      best = Math.min(best, Math.abs(at - back));
    }
    return best;
  };
  return ways.reduce((best, way) => (gap(way) < gap(best) ? way : best));
}

/** The plan's pieces, in tiles, with its north-west corner at `at` (tiles). */
export function floorPlanItems(plan: FloorPlan, at: [number, number] = [0, 0]): BlockItem[] {
  const k = CELLS_PER_FOOT;
  const half = T.wallFeet / 2;
  const rect = (x: number, y: number, w: number, h: number): CellRect => [
    tidy(at[0] + x * k),
    tidy(at[1] + y * k),
    tidy(w * k),
    tidy(h * k),
  ];
  const out: BlockItem[] = [];
  let n = 0;
  const id = (what: string) => `${plan.id}-${what}-${++n}`;

  for (const wall of plan.walls) {
    const [x0, y0] = wall.from;
    const [x1, y1] = wall.to;
    if (x0 !== x1 && y0 !== y1) throw new Error(`${plan.id}: a wall must run along x or y`);
    const alongX = y0 === y1;
    const start = alongX ? Math.min(x0, x1) : Math.min(y0, y1);
    const length = Math.abs(alongX ? x1 - x0 : y1 - y0);
    // Runs reach half a thickness past both ends, so corners close.
    const piece = (a: number, b: number) =>
      alongX
        ? rect(start + a, y0 - half, b - a, T.wallFeet)
        : rect(x0 - half, start + a, T.wallFeet, b - a);

    const openings = (wall.openings ?? [])
      .map(([kind, a, len]) => {
        // Real doors are too tight for a squad under fire: widen narrow ones about their middle.
        const w = kind === 'door' ? Math.max(len, T.minDoorFeet) : len;
        const from = Math.min(Math.max(a + len / 2 - w / 2, half), length - half - w);
        return { kind, a: from, b: from + w };
      })
      .sort((p, q) => p.a - q.a);
    let cursor = -half;
    for (const o of openings) {
      if (o.a < cursor || o.b > length) throw new Error(`${plan.id}: openings overlap or overrun`);
      if (o.a > cursor)
        out.push({ id: id('wall'), kind: 'wall', rect: piece(cursor, o.a), priority: 0 });
      if (o.kind === 'window')
        out.push({
          id: id('window'),
          kind: 'cover',
          material: 'window',
          rect: piece(o.a, o.b),
          priority: 0,
        });
      cursor = o.b;
    }
    if (length + half > cursor)
      out.push({ id: id('wall'), kind: 'wall', rect: piece(cursor, length + half), priority: 0 });
  }
  for (const f of plan.fixtures) {
    const key = f.name.replace(/ /g, '_');
    const prop = isPropKey(key) ? key : undefined;
    const plays = f.material ?? (prop && PROPS[prop].plays);
    if (!plays || plays === 'none' || plays === 'hedge')
      throw new Error(`${plan.id}: no prop called ${f.name}`);
    const base = {
      id: id(f.name.replace(/\W+/g, '-')),
      rect: rect(...f.rect),
      priority: 0 as const,
      ...(prop ? { prop, facing: awayFromWall(prop, f.rect, plan.walls) } : {}),
    };
    out.push(
      plays === 'solid' ? { ...base, kind: 'wall' } : { ...base, kind: 'cover', material: plays },
    );
  }
  for (const r of plan.roofs)
    out.push({ id: id('roof'), kind: 'roof', rect: rect(...r), priority: 0 });
  return out;
}

/** Floors: every tile a roof reaches well into is concrete, so no lawn shows indoors (painted walls and roads stay). */
export function pave(rows: string[], items: readonly BlockItem[]): string[] {
  const roofs = items.flatMap((i) => (i.kind === 'roof' ? [i.rect] : []));
  const overlap = (a: number, len: number, cell: number) =>
    Math.min(a + len, cell + 1) - Math.max(a, cell);
  const indoors = (x: number, y: number) =>
    roofs.some(([rx, ry, w, h]) => overlap(rx, w, x) > 0.2 && overlap(ry, h, y) > 0.2);
  return rows.map((row, y) =>
    [...row].map((c, x) => (c !== 'X' && c !== 'R' && indoors(x, y) ? 'C' : c)).join(''),
  );
}
