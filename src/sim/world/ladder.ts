import type { Tuning } from '../../content/tuning';
import { POSITION_QUANTUM } from '../../contracts/quantize';
import { clampLength, distance, type Vec2 } from '../core/vec';
import { advanceClimbProgress } from './cover-movement';
import { circleOverlapsRect, moveCircle } from './collision';
import type { LadderDef, Rect } from './map';

export interface LadderClimb {
  id: string;
  ascending: boolean;
  progress: number;
}

/** Escarpment edges block walking. Shots use the separately authored walls and cover. */
export function raisedEdges({ x, y, w, h }: Rect): Rect[] {
  return [
    { x: x - 1, y: y - 1, w: w + 2, h: 2 },
    { x: x - 1, y: y + h - 1, w: w + 2, h: 2 },
    { x: x - 1, y, w: 2, h },
    { x: x + w - 1, y, w: 2, h },
  ];
}

export function ladderEffort(ladder: LadderDef, tuning: Tuning): number {
  return Math.max(distance(ladder.bottom, ladder.top), tuning.concealment.trench.rimDepth);
}

type Climber = Vec2 & { ladderClimb?: LadderClimb };

export function climbLadder(
  s: Climber,
  dir: Vec2,
  walk: number,
  solids: readonly Rect[],
  tuning: Tuning,
  ladders: readonly LadderDef[],
  /** Slide over to a ladder that's a little to the side (people; the AI walks where it means to). */
  assist = false,
): Vec2 | undefined {
  const active = s.ladderClimb;
  const radius = tuning.soldier.wallRadius;
  for (const ladder of ladders) {
    const { id, bottom, top } = ladder;
    if (active && active.id !== id) continue;
    const ascending = active?.ascending ?? distance(s, bottom) <= distance(s, top);
    const from = ascending ? bottom : top;
    const to = ascending ? top : bottom;
    const length = distance(from, to);
    if (length === 0 || (!active && distance(s, from) > tuning.ladder.reach)) continue;
    const along = (dir.x * (to.x - from.x) + dir.y * (to.y - from.y)) / length;
    // Holding on, any way that's more or less up (or down) will do.
    const push =
      active && assist && Math.abs(along) >= tuning.ladder.assist.minPush
        ? Math.sign(along) * Math.hypot(dir.x, dir.y)
        : along;
    if (!active) {
      if (push <= 0) continue;
      const offset = { x: from.x - s.x, y: from.y - s.y };
      const dock = moveCircle(s, offset, radius, solids);
      if (distance(dock, from) > POSITION_QUANTUM) continue;
      if (distance(s, from) > POSITION_QUANTUM) {
        return moveCircle(s, clampLength(offset, walk), radius, solids);
      }
    }
    const effort = ladderEffort(ladder, tuning);
    const previous = active?.progress ?? 0;
    let progress = advanceClimbProgress(previous, effort, walk, push, tuning);
    const landing = progress === effort ? to : progress === 0 ? from : undefined;
    if (landing) {
      if (!solids.some((r) => circleOverlapsRect(landing, radius, r))) {
        delete s.ladderClimb;
        return landing;
      }
      progress = previous;
    }
    s.ladderClimb = { id, ascending, progress };
    return {
      x: from.x + ((to.x - from.x) * progress) / effort,
      y: from.y + ((to.y - from.y) * progress) / effort,
    };
  }
  delete s.ladderClimb;
  return assist ? slideToLadder(s, dir, walk, solids, tuning, ladders) : undefined;
}

/**
 * Walking into what a ladder goes over, but not quite in front of the ladder: a sideways step
 * toward it, instead of none. Undefined when nothing is in the way, the ladder is too far off, or
 * you're heading away from it.
 */
function slideToLadder(
  s: Vec2,
  dir: Vec2,
  walk: number,
  solids: readonly Rect[],
  tuning: Tuning,
  ladders: readonly LadderDef[],
): Vec2 | undefined {
  const { reach, minPush, probe } = tuning.ladder.assist;
  const radius = tuning.soldier.wallRadius;
  let best: { off: number; next: Vec2 } | undefined;
  for (const { bottom, top } of ladders) {
    const up = distance(s, bottom) <= distance(s, top);
    const [from, to] = up ? [bottom, top] : [top, bottom];
    const length = distance(from, to);
    if (length === 0 || distance(s, from) > reach + probe) continue;
    const u = { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
    const offset = { x: from.x - s.x, y: from.y - s.y };
    const ahead = offset.x * u.x + offset.y * u.y;
    const side = { x: offset.x - ahead * u.x, y: offset.y - ahead * u.y };
    const off = Math.hypot(side.x, side.y);
    if (off > reach || (best && off >= best.off)) continue;
    if (dir.x * u.x + dir.y * u.y < minPush) continue;
    // Heading away from it: only if you're all but on it already.
    if (off > reach / 2 && dir.x * side.x + dir.y * side.y < -minPush * off) continue;
    // Is something in the way, just ahead?
    const on = moveCircle(s, { x: u.x * probe, y: u.y * probe }, radius, solids);
    if ((on.x - s.x) * u.x + (on.y - s.y) * u.y > probe - POSITION_QUANTUM) continue;
    // Can you walk to it from here? (Not when it starts up on the other side of that wall.)
    const beside = moveCircle(s, side, radius, solids);
    const start = moveCircle(
      beside,
      { x: from.x - beside.x, y: from.y - beside.y },
      radius,
      solids,
    );
    if (distance(start, from) > POSITION_QUANTUM) continue;
    // Beside it first, then back or forth to where it starts.
    const step = clampLength(off > POSITION_QUANTUM ? side : offset, walk);
    const next = moveCircle(s, step, radius, solids);
    if (distance(next, s) > POSITION_QUANTUM / 2) best = { off, next };
  }
  return best?.next;
}

function fractionOnLadder(p: Vec2, { bottom, top }: LadderDef): number | undefined {
  const dx = top.x - bottom.x;
  const dy = top.y - bottom.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return undefined;
  const fraction = ((p.x - bottom.x) * dx + (p.y - bottom.y) * dy) / lengthSquared;
  const clamped = Math.max(0, Math.min(1, fraction));
  return distance(p, { x: bottom.x + dx * clamped, y: bottom.y + dy * clamped }) <= POSITION_QUANTUM
    ? clamped
    : undefined;
}

/** Follow consecutive recorded poses along the ladder without applying wall collision. */
export function recordedLadderStep(
  ladders: readonly LadderDef[],
  previous: Vec2,
  target: Vec2,
  actual: Vec2,
  walk: number,
  radius: number,
  solids: readonly Rect[],
  tuning: Tuning,
): { climb?: LadderClimb } | undefined {
  if (
    distance(actual, previous) > POSITION_QUANTUM ||
    distance(previous, target) > walk * tuning.concealment.trench.climbSpeed + 2 * POSITION_QUANTUM
  ) {
    return undefined;
  }
  for (const ladder of ladders) {
    const prior = fractionOnLadder(previous, ladder);
    const next = fractionOnLadder(target, ladder);
    if (prior === undefined || next === undefined) continue;
    if (next === 0 || next === 1) {
      if (solids.some((r) => circleOverlapsRect(target, radius, r))) continue;
      return {};
    }
    const ascending = next >= prior;
    return {
      climb: {
        id: ladder.id,
        ascending,
        progress: (ascending ? next : 1 - next) * ladderEffort(ladder, tuning),
      },
    };
  }
  return undefined;
}
