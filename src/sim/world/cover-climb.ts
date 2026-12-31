/**
 * Climbing over low cover (sandbags, crates, windows…). Push straight at it and a bar fills; when it
 * is full you go over, and can't stop, turn or shoot until you land.
 *
 * Nobody may climb by accident, because people also walk up to cover to hide behind it, and along it.
 * So it takes a push almost straight at it, for a while; anything else empties the bar, and so does
 * shooting. The AI only climbs what its path goes over (`climbLinks`).
 */
import type { Tuning } from '../../content/tuning';
import type { RoleId } from '../../contracts/mission';
import { DT } from '../core/time';
import type { Vec2 } from '../core/vec';
import type { World } from '../state';
import { circleOverlapsRect, rayRect } from './collision';
import { allCover, coverGrid, type CoverPiece } from './cover';
import { cliffsOf } from './height-map';
import { canClimb, climbTime, type LedgeClimb } from './ledge';
import type { MapDef, Rect } from './map';
import { wallGrid } from './rect-grid';

export interface CoverClimb {
  /** The piece being climbed. */
  id: string;
  from: Vec2;
  to: Vec2;
  /** Seconds of pushing so far. */
  pushed: number;
  /** 0..1 of the way over; absent while the bar still fills. */
  over?: number;
}

type Climber = Vec2 & { roleId?: RoleId; coverClimb?: CoverClimb };

/** On top of the cover: out of reach of walls and shoving, and busy. */
export function goingOver(s: { coverClimb?: CoverClimb }): boolean {
  return s.coverClimb?.over !== undefined;
}

/** 0..1 for the bar over his head; undefined: none (a mere bump doesn't show). */
export function climbBar(
  s: { roleId?: RoleId; coverClimb?: CoverClimb },
  tuning: Tuning,
): number | undefined {
  const c = s.coverClimb;
  const { bumpSeconds, fillSeconds } = tuning.climb;
  if (!c || c.over !== undefined || c.pushed <= bumpSeconds) return undefined;
  return Math.min(1, (c.pushed - bumpSeconds) / (fillSeconds * climbTime(tuning, s.roleId)));
}

/** What to show of a climb: the bar, and the soldier on top. Ledges are climbed while it fills. */
export function climbView(
  s: { roleId?: RoleId; coverClimb?: CoverClimb; ledgeClimb?: LedgeClimb },
  tuning: Tuning,
): { climb?: number; over?: { at: number; angle: number } } {
  const { coverClimb: c, ledgeClimb: l } = s;
  const angle = ({ from, to }: { from: Vec2; to: Vec2 }) =>
    Math.atan2(to.y - from.y, to.x - from.x);
  if (l) return { climb: l.progress, over: { at: l.progress, angle: angle(l) } };
  if (c?.over !== undefined) return { over: { at: c.over, angle: angle(c) } };
  const climb = climbBar(s, tuning);
  return climb === undefined ? {} : { climb };
}

/** Where someone at `p` lands going over `r` along `axis`, or null: too thick, or no room there. */
function landing(
  p: Vec2,
  r: Rect,
  axis: 'x' | 'y',
  radius: number,
  solids: readonly Rect[],
  map: MapDef,
  tuning: Tuning,
): Vec2 | null {
  const along = axis === 'x' ? 'y' : 'x';
  const [near, depth] = axis === 'x' ? [r.x, r.w] : [r.y, r.h];
  const [lo, size] = axis === 'x' ? [r.y, r.h] : [r.x, r.w];
  if (depth > tuning.climb.maxDepth) return null;
  // Half off the end of it (a narrow window): he shifts over as he climbs.
  if (p[along] < lo - radius / 2 || p[along] > lo + size + radius / 2) return null;
  const side = p[axis] < near + depth / 2 ? 1 : -1;
  const to = { x: 0, y: 0 };
  to[axis] = side > 0 ? near + depth + radius + 1 : near - radius - 1;
  to[along] = Math.max(lo, Math.min(lo + size, p[along]));
  if (to.x < radius || to.y < radius || to.x > map.width - radius || to.y > map.height - radius)
    return null;
  // Nothing else in between either: a wall behind it, or the edge of a tower.
  const length = Math.hypot(to.x - p.x, to.y - p.y);
  const dir = { x: (to.x - p.x) / length, y: (to.y - p.y) / length };
  const crosses = (o: Rect) => (rayRect(p, dir, o) ?? Infinity) <= length;
  const inTheWay = (o: Rect) =>
    o !== r &&
    !(o.x === r.x && o.y === r.y && o.w === r.w && o.h === r.h) &&
    (circleOverlapsRect(to, radius, o) || crosses(o));
  return solids.some(inTheWay) || cliffsOf(map.heights).ledges.some(inTheWay) ? null : to;
}

/** The AI pushes at cover for other reasons: is the next leg of its path the one over `to`? */
function pathGoesOver(ai: { path: Vec2[] | null; pathIdx: number }, from: Vec2, to: Vec2): boolean {
  const next = ai.path?.[ai.pathIdx];
  if (!next) return false;
  const [dx, dy] = [to.x - from.x, to.y - from.y];
  const length = Math.hypot(dx, dy);
  const ahead = ((next.x - from.x) * dx + (next.y - from.y) * dy) / length;
  const aside = Math.abs((next.x - from.x) * dy - (next.y - from.y) * dx) / length;
  // Links end just past the landing.
  return ahead >= length - 1 && ahead < length + 24 && aside < 16;
}

/**
 * One tick of climbing cover. Returns where he is while going over; undefined: he walks as usual
 * (into the cover, while the bar fills).
 */
export function climbCover(
  s: Climber & { ai?: { path: Vec2[] | null; pathIdx: number } | null },
  push: Vec2,
  shooting: boolean,
  radius: number,
  cover: readonly CoverPiece[],
  solids: readonly Rect[],
  map: MapDef,
  tuning: Tuning,
): Vec2 | undefined {
  const t = tuning.climb;
  const going = s.coverClimb;
  const time = climbTime(tuning, s.roleId);
  if (going?.over !== undefined) return moveOver(going, time, tuning, s);
  delete s.coverClimb;
  const force = Math.hypot(push.x, push.y);
  if (force < t.minPush || (shooting && !s.ai) || !canClimb(s.roleId)) return undefined;
  for (const axis of ['x', 'y'] as const) {
    if (Math.abs(push[axis]) / force < t.straight) continue;
    const side = Math.sign(push[axis]);
    for (const { id, rect: r, material } of coverGrid(cover).near(s, radius + t.reach)) {
      if (!t.materials.includes(material)) continue;
      const near = side > 0 ? r[axis] : r[axis] + (axis === 'x' ? r.w : r.h);
      const gap = (near - s[axis]) * side - radius;
      if (gap < -radius || gap > t.reach) continue;
      const to = landing(s, r, axis, radius, solids, map, tuning);
      if (!to || (to[axis] - s[axis]) * side <= 0) continue;
      const from = { x: s.x, y: s.y };
      if (s.ai && !pathGoesOver(s.ai, from, to)) continue;
      const pushed = (going?.id === id ? going.pushed : 0) + DT;
      s.coverClimb = { id, from, to, pushed };
      if (pushed < t.bumpSeconds + t.fillSeconds * time) return undefined;
      s.coverClimb.over = 0;
      return moveOver(s.coverClimb, time, tuning, s);
    }
  }
  return undefined;
}

function moveOver(c: CoverClimb, time: number, tuning: Tuning, s: Climber): Vec2 {
  const over = Math.min(1, (c.over ?? 0) + DT / (tuning.climb.overSeconds * time));
  if (over === 1) delete s.coverClimb;
  else c.over = over;
  return {
    x: c.from.x + (c.to.x - c.from.x) * over,
    y: c.from.y + (c.to.y - c.from.y) * over,
  };
}

/** An echo goes over again: its recording moves it, this keeps the rest of him in step. */
export function replayClimb(s: Climber, tuning: Tuning): void {
  if (s.coverClimb?.over !== undefined)
    moveOver(s.coverClimb, climbTime(tuning, s.roleId), tuning, s);
}

/** Ways over cover for path searches: from a cell, the cells beyond and the piece in between. */
export type ClimbLinks = ReadonlyMap<number, readonly { to: number; piece: string }[]>;

const linksOf = new WeakMap<readonly CoverPiece[], ClimbLinks>();

/** Made once per map, and again when an Engineer has built more. */
export function climbLinks(world: World): ClimbLinks {
  const cover = allCover(world);
  let links = linksOf.get(cover);
  if (!links) linksOf.set(cover, (links = findLinks(world, cover)));
  return links;
}

function findLinks(world: World, cover: readonly CoverPiece[]): ClimbLinks {
  const { map, tuning, nav } = world;
  const links = new Map<number, { to: number; piece: string }[]>();
  if (map.noClimbing) return links;
  const cs = nav.cellSize;
  const radius = nav.clearance;
  const add = (from: number, to: number, piece: string) => {
    const list = links.get(from);
    if (list) list.push({ to, piece });
    else links.set(from, [{ to, piece }]);
  };
  for (const { id, rect: r, material } of cover) {
    if (!tuning.climb.materials.includes(material)) continue;
    const around = wallGrid(world.solids).inBox(
      r.x - 3 * cs,
      r.y - 3 * cs,
      r.x + r.w + 3 * cs,
      r.y + r.h + 3 * cs,
    );
    for (const axis of ['x', 'y'] as const) {
      const [lo, hi] = axis === 'x' ? [r.x, r.x + r.w] : [r.y, r.y + r.h];
      const [first, last] = axis === 'x' ? [r.y, r.y + r.h] : [r.x, r.x + r.w];
      const before = Math.ceil((lo - radius) / cs - 0.5) - 1;
      const after = Math.floor((hi + radius) / cs - 0.5) + 1;
      const end = axis === 'x' ? nav.cols : nav.rows;
      if (before < 0 || after >= end) continue;
      for (let k = Math.ceil(first / cs - 0.5); (k + 0.5) * cs <= last; k++) {
        const cell = (n: number) => (axis === 'x' ? k * nav.cols + n : n * nav.cols + k);
        const at = (n: number): Vec2 =>
          axis === 'x'
            ? { x: (n + 0.5) * cs, y: (k + 0.5) * cs }
            : { x: (k + 0.5) * cs, y: (n + 0.5) * cs };
        if (!landing(at(before), r, axis, radius, around, map, tuning)) continue;
        if (!landing(at(after), r, axis, radius, around, map, tuning)) continue;
        add(cell(before), cell(after), id);
        add(cell(after), cell(before), id);
      }
    }
  }
  return links;
}
