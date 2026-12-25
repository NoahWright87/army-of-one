/**
 * ([D267]) Where recorded soldiers are about to go: the next few seconds of their recordings, for
 * the minimap's dotted lines and the ones on the ground. Pure; nothing here touches the sim.
 *
 * A forecast is what is on record, not a promise: this life may save someone or get in the way.
 */
import type { LaneTruth, SoldierRecord } from '../contracts/mission';
import type { Tick } from '../sim/core/time';
import type { Vec2 } from '../sim/core/vec';
import { buildSchedule, poseAt, type Schedule } from '../sim/recording/schedule';

/** Ticks between the points of a line. */
export const FORECAST_STEP: Tick = 6;

/** How a lane ends: they can be resumed there, or they can't. */
export type ForecastEnd = 'open' | 'dead';

export interface ForecastPath {
  /** From where they are now, onwards (at least two). */
  points: Vec2[];
  /** Distance they had walked at the first point: keeps the dots still while they walk along. */
  walked: number;
  /** Set when the lane ends within the forecast, at the last point. */
  end: ForecastEnd | null;
}

interface Plan {
  schedule: Schedule;
  /** Where the lane ends in the current truth (never after the recording does). */
  endTick: Tick;
  end: ForecastEnd | null;
  /** Poses every `FORECAST_STEP` ticks from the spawn tick, and the distance walked by then. */
  samples: { at: Vec2; walked: number }[] | null;
}

export class Forecast {
  private readonly plans = new Map<string, Plan>();

  constructor(records: readonly SoldierRecord[], lanes: readonly LaneTruth[]) {
    const ends = new Map(lanes.map((l) => [l.soldierId, l.end]));
    for (const r of records) {
      const schedule = buildSchedule(r);
      const lane = ends.get(r.id);
      const known = lane?.kind === 'death' || lane?.kind === 'open' || lane?.kind === 'interrupted';
      this.plans.set(r.id, {
        schedule,
        endTick: known ? Math.min(lane.tick, schedule.endTick) : schedule.endTick,
        end: !known ? null : lane.kind === 'open' ? 'open' : 'dead',
        samples: null,
      });
    }
  }

  /** The next `ticks` of soldier `id`, who is at `from` now; null: nothing (more) on record. */
  path(id: string, tick: number, from: Vec2, ticks: number): ForecastPath | null {
    const p = this.plans.get(id);
    if (!p || ticks <= 0) return null;
    const s = p.schedule;
    // Outlived what the truth says (saved just now): the recording may still go on.
    const outlived = tick >= p.endTick;
    const last = outlived ? s.endTick : p.endTick;
    if (tick >= last || tick < s.spawnTick) return null;
    const to = Math.min(last, tick + ticks);
    const samples = (p.samples ??= sample(s));
    const first = Math.floor((tick - s.spawnTick) / FORECAST_STEP) + 1;
    const points: Vec2[] = [{ x: from.x, y: from.y }];
    const add = (at: Vec2) => {
      const q = points[points.length - 1]!;
      if (at.x !== q.x || at.y !== q.y) points.push({ x: at.x, y: at.y });
    };
    for (let i = first; s.spawnTick + i * FORECAST_STEP < to; i++) add(samples[i]!.at);
    add(poseAt(s, Math.floor(to)));
    const end = !outlived && to === p.endTick ? p.end : null;
    if (points.length < 2) {
      if (!end) return null; // standing still
      points.push({ ...points[0]! });
    }
    const next = samples[Math.min(first, samples.length - 1)]!;
    const walked = Math.max(0, next.walked - Math.hypot(next.at.x - from.x, next.at.y - from.y));
    return { points, walked, end };
  }
}

function sample(s: Schedule): { at: Vec2; walked: number }[] {
  const out: { at: Vec2; walked: number }[] = [];
  let walked = 0;
  for (let t = s.spawnTick; t < s.endTick + FORECAST_STEP; t += FORECAST_STEP) {
    const { x, y } = poseAt(s, t);
    const prev = out[out.length - 1];
    if (prev) walked += Math.hypot(x - prev.at.x, y - prev.at.y);
    out.push({ at: { x, y }, walked });
  }
  return out;
}

/** The `n` soldiers nearest `to`, so a big army doesn't bury the map in lines. */
export function nearest<T extends Vec2>(
  of: readonly T[],
  to: Vec2 | null,
  n: number,
): readonly T[] {
  if (!to || of.length <= n) return of;
  const d = (p: Vec2) => (p.x - to.x) ** 2 + (p.y - to.y) ** 2;
  return [...of].sort((a, b) => d(a) - d(b)).slice(0, n);
}

/** A path as dashes ([x0, y0, x1, y1]…), for drawing without a dashed-line API. */
export function dashes(path: ForecastPath, dash: number, gap: number): number[] {
  const out: number[] = [];
  const period = dash + gap;
  let pos = path.walked % period;
  for (let i = 1; i < path.points.length; i++) {
    const a = path.points[i - 1]!;
    const b = path.points[i]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    let done = 0;
    while (done < len) {
      const on = pos < dash;
      const left = (on ? dash : period) - pos;
      const step = Math.min(left, len - done);
      if (on) {
        const k0 = done / len;
        const k1 = (done + step) / len;
        out.push(
          a.x + (b.x - a.x) * k0,
          a.y + (b.y - a.y) * k0,
          a.x + (b.x - a.x) * k1,
          a.y + (b.y - a.y) * k1,
        );
      }
      done += step;
      pos = step === left ? (on ? dash : 0) : pos + step;
    }
  }
  return out;
}
