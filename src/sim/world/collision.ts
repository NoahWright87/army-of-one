import type { Vec2 } from '../core/vec';
import type { Rect } from './map';
import { simPerf } from '../perf';
import { wallGrid } from './rect-grid';

/** Penetration resolution for a circle against an AABB. Returns the push-out vector (0,0 if none). */
export function circleRectPush(center: Vec2, radius: number, r: Rect): Vec2 {
  const cx = Math.max(r.x, Math.min(center.x, r.x + r.w));
  const cy = Math.max(r.y, Math.min(center.y, r.y + r.h));
  const dx = center.x - cx;
  const dy = center.y - cy;
  const d2 = dx * dx + dy * dy;
  if (d2 > 0) {
    if (d2 >= radius * radius) return { x: 0, y: 0 };
    const d = Math.sqrt(d2);
    const push = radius - d;
    return { x: (dx / d) * push, y: (dy / d) * push };
  }
  // Center is inside the rect: push out along the axis of least penetration.
  const left = center.x - r.x + radius;
  const right = r.x + r.w - center.x + radius;
  const top = center.y - r.y + radius;
  const bottom = r.y + r.h - center.y + radius;
  const m = Math.min(left, right, top, bottom);
  if (m === left) return { x: -left, y: 0 };
  if (m === right) return { x: right, y: 0 };
  if (m === top) return { x: 0, y: -top };
  return { x: 0, y: bottom };
}

export function circleOverlapsRect(center: Vec2, radius: number, r: Rect): boolean {
  const cx = Math.max(r.x, Math.min(center.x, r.x + r.w));
  const cy = Math.max(r.y, Math.min(center.y, r.y + r.h));
  const dx = center.x - cx;
  const dy = center.y - cy;
  return dx * dx + dy * dy < radius * radius;
}

/**
 * Moves a circle by `delta`, sliding along any solid rects. Sub-steps so fast movers can't tunnel
 * through thin walls. Deterministic: rects are resolved in array order.
 *
 * (05-b) With `simPerf.collisionBroadphase`, only rects near the move are tested. That is exact:
 * a rect at least `radius` away from every position the circle is tested at pushes by exactly
 * 0, so skipping it changes nothing. If pushes ever carry the circle outside the safe box the
 * candidates were chosen for, the move is redone against every rect.
 */
export function moveCircle(
  start: Vec2,
  delta: Vec2,
  radius: number,
  solids: readonly Rect[],
): Vec2 {
  if (!simPerf.collisionBroadphase || solids.length <= 4) {
    return moveCircleIn(start, delta, radius, solids, null)!;
  }
  const x0 = Math.min(start.x, start.x + delta.x) - BROAD_SLACK;
  const x1 = Math.max(start.x, start.x + delta.x) + BROAD_SLACK;
  const y0 = Math.min(start.y, start.y + delta.y) - BROAD_SLACK;
  const y1 = Math.max(start.y, start.y + delta.y) + BROAD_SLACK;
  // Candidates: every rect within `radius` of the safe box [x0, x1] × [y0, y1].
  const cand: Rect[] = [];
  const consider = (list: readonly Rect[]) => {
    for (const r of list) {
      if (
        r.x - radius < x1 &&
        r.x + r.w + radius > x0 &&
        r.y - radius < y1 &&
        r.y + r.h + radius > y0
      )
        cand.push(r);
    }
  };
  // ([D254]) Of what never moves, only the squares round the move.
  const parts = partsOf.get(solids);
  if (parts) {
    consider(wallGrid(parts.fixed).inBox(x0 - radius, y0 - radius, x1 + radius, y1 + radius));
    consider(parts.rest);
  } else consider(solids);
  const box = { x0, x1, y0, y1 };
  const res = moveCircleIn(start, delta, radius, cand, box);
  return res ?? moveCircleIn(start, delta, radius, solids, null)!;
}

const partsOf = new WeakMap<readonly Rect[], { fixed: readonly Rect[]; rest: readonly Rect[] }>();

/** One list of solids that `moveCircle` can look up by place: what never moves, then the rest. */
export function solidList(fixed: readonly Rect[], rest: readonly Rect[]): Rect[] {
  const all = [...fixed, ...rest];
  partsOf.set(all, { fixed, rest });
  return all;
}

/** `solids` and a few more, still looked up by place. */
export function alsoSolid(solids: readonly Rect[], extra: readonly Rect[]): readonly Rect[] {
  if (extra.length === 0) return solids;
  const parts = partsOf.get(solids);
  return parts ? solidList(parts.fixed, [...parts.rest, ...extra]) : [...solids, ...extra];
}

/** How far (beyond the move itself) the broadphase box reaches. */
const BROAD_SLACK = 48;

/** The reference algorithm. With `box`, returns null if any tested position leaves it. */
function moveCircleIn(
  start: Vec2,
  delta: Vec2,
  radius: number,
  solids: readonly Rect[],
  box: { x0: number; x1: number; y0: number; y1: number } | null,
): Vec2 | null {
  const dist = Math.hypot(delta.x, delta.y);
  const steps = Math.max(1, Math.ceil(dist / (radius * 0.5)));
  let x = start.x;
  let y = start.y;
  for (let s = 0; s < steps; s++) {
    x += delta.x / steps;
    y += delta.y / steps;
    // Two passes handle corners where resolving one rect pushes into another.
    for (let pass = 0; pass < 2; pass++) {
      for (const r of solids) {
        if (box && (x < box.x0 || x > box.x1 || y < box.y0 || y > box.y1)) {
          return null;
        }
        // Inlined circleRectPush (same arithmetic, no allocation).
        const cx = Math.max(r.x, Math.min(x, r.x + r.w));
        const cy = Math.max(r.y, Math.min(y, r.y + r.h));
        const dx = x - cx;
        const dy = y - cy;
        const d2 = dx * dx + dy * dy;
        if (d2 > 0) {
          if (d2 >= radius * radius) continue;
          const d = Math.sqrt(d2);
          const push = radius - d;
          x += (dx / d) * push;
          y += (dy / d) * push;
          continue;
        }
        const p = circleRectPush({ x, y }, radius, r);
        x += p.x;
        y += p.y;
      }
    }
  }
  if (box && (x < box.x0 || x > box.x1 || y < box.y0 || y > box.y1)) return null;
  return { x, y };
}

/**
 * Distance along a ray (origin `o`, unit direction `d`) to where it enters `r`, or null if it
 * misses. A ray starting inside the rect hits at 0.
 */
export function rayRect(o: Vec2, d: Vec2, r: Rect): number | null {
  return meetsRect(o, d, r) ? enters : null;
}

/** Where a ray (unit direction) enters and leaves `r`: [t0, t1], or null if it misses. */
export function rayRectSpan(o: Vec2, d: Vec2, r: Rect): [number, number] | null {
  return meetsRect(o, d, r) ? [enters, leaves] : null;
}

/** Of the last `meetsRect` that hit (asked thousands of times a tick: it allocates nothing). */
let enters = 0;
let leaves = 0;
function meetsRect(o: Vec2, d: Vec2, r: Rect): boolean {
  enters = 0;
  leaves = Infinity;
  return axis(o.x, d.x, r.x, r.x + r.w) && axis(o.y, d.y, r.y, r.y + r.h);
}

function axis(p: number, dir: number, lo: number, hi: number): boolean {
  if (dir === 0) return p >= lo && p <= hi;
  const a = (lo - p) / dir;
  const b = (hi - p) / dir;
  enters = Math.max(enters, Math.min(a, b));
  leaves = Math.min(leaves, Math.max(a, b));
  return enters <= leaves;
}

/**
 * (2026-12, [D194]) A ray that only clips a corner of `r`: where it enters and leaves are both
 * within `reach` of the same corner. Returns that corner's index (0..3) and position, or null.
 */
export function cornerClip(
  o: Vec2,
  d: Vec2,
  r: Rect,
  span: [number, number],
  reach: number,
): { index: number; at: Vec2 } | null {
  const ax = o.x + d.x * span[0];
  const ay = o.y + d.y * span[0];
  const bx = o.x + d.x * span[1];
  const by = o.y + d.y * span[1];
  const corners: Vec2[] = [
    { x: r.x, y: r.y },
    { x: r.x + r.w, y: r.y },
    { x: r.x, y: r.y + r.h },
    { x: r.x + r.w, y: r.y + r.h },
  ];
  const r2 = reach * reach;
  for (let i = 0; i < 4; i++) {
    const c = corners[i]!;
    if ((ax - c.x) ** 2 + (ay - c.y) ** 2 <= r2 && (bx - c.x) ** 2 + (by - c.y) ** 2 <= r2) {
      return { index: i, at: c };
    }
  }
  return null;
}

/** Distance along a ray to where it enters a circle, or null. Starting inside hits at 0. */
export function rayCircle(o: Vec2, d: Vec2, c: Vec2, radius: number): number | null {
  const fx = o.x - c.x;
  const fy = o.y - c.y;
  const cc = fx * fx + fy * fy - radius * radius;
  if (cc <= 0) return 0;
  const b = fx * d.x + fy * d.y;
  if (b > 0) return null; // pointing away
  const disc = b * b - cc;
  if (disc < 0) return null;
  return -b - Math.sqrt(disc);
}

export function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}
