/**
 * The battle tape: what actually played, as frames of the whole world (every unit,
 * human and AI, plus doors, objectives, captures and what happened). It is the truth for
 * playback: rewinding, fast-forwarding and the after-action replay read it instead of
 * re-simulating, so they always show exactly what happened.
 *
 * - A frame is a `WorldView` (the renderer's contract) taken every `frameEvery` ticks; the
 *   events of the ticks in between ride on the next frame.
 * - Runs (attempts, resolve passes) are stitched in with `splice`: a run replaces the tape from
 *   the tick it starts to matter (the live soldier's control tick; a resolve's first tick) on,
 *   and the tape ends where the run ended (later battle time is re-simulated as it plays).
 * - `viewAt(tick)` blends the frames around `tick`, so playback is smooth at any rate.
 *
 * Pure: no DOM, no clocks.
 */
import type { Tick } from '../core/time';
import {
  isBlastEvent,
  isGroundEvent,
  type BlastEvent,
  type GroundEvent,
  type SimEvent,
} from '../events';
import type { SoldierView, WorldView } from '../view';

export interface TapeFrame {
  tick: Tick;
  /** The world at `tick`; `view.events` holds every event since the previous frame. */
  view: WorldView;
}

/** A frame for the tape: the view without per-live-soldier extras the tape never shows. */
export function tapeFrame(view: WorldView, events: WorldView['events']): TapeFrame {
  const v: WorldView = { ...view, events };
  delete v.coverArcs;
  return { tick: view.tick, view: v };
}

function collectEvents<E extends SimEvent>(
  frames: readonly TapeFrame[],
  matches: (event: SimEvent) => event is E,
): E[] {
  const events: E[] = [];
  for (const frame of frames) {
    for (const event of frame.view.events) if (matches(event)) events.push(event);
  }
  return events;
}

function spliceEvents<E extends SimEvent>(
  cache: E[] | null,
  cutoff: number,
  frames: readonly TapeFrame[],
  matches: (event: SimEvent) => event is E,
): E[] | null {
  if (!cache) return null;
  const newest = collectEvents(frames, matches);
  if ((cache.at(-1)?.tick ?? -Infinity) > cutoff) {
    return cache.filter((event) => event.tick <= cutoff).concat(newest);
  }
  for (const event of newest) cache.push(event);
  return cache;
}

/** Collects a run's frames: one every `every` ticks (and on demand), events in between. */
export class TapeRecorder {
  private frames: TapeFrame[] = [];
  private events: WorldView['events'] = [];
  private lastTick: Tick = -1;

  constructor(private readonly every: number) {}

  /** After every step (and at the start): keeps the events, takes a frame when due. */
  onTick(tick: Tick, events: WorldView['events'], view: () => WorldView, force = false): void {
    if (events.length) this.events.push(...events);
    if (tick === this.lastTick) return;
    if (!force && tick % this.every !== 0) return;
    this.frames.push(tapeFrame(view(), this.events));
    this.events = [];
    this.lastTick = tick;
  }

  /** Frames recorded since the last drain. */
  drain(): TapeFrame[] {
    return this.frames.splice(0, this.frames.length);
  }

  /** For an on-demand paused report, including the as-yet unsampled end of a life. */
  preview(view: WorldView): TapeFrame[] {
    if (view.tick === this.lastTick && this.events.length === 0) return [...this.frames];
    return [...this.frames, tapeFrame(view, this.events)];
  }

  /** Impacts during fast-forward, including the ticks waiting for their next frame. */
  get groundEvents(): readonly GroundEvent[] {
    return collectEvents(this.frames, isGroundEvent).concat(this.events.filter(isGroundEvent));
  }
}

export class Tape {
  private frames: TapeFrame[] = [];
  private blastCache: BlastEvent[] | null = null;
  /** Bumped by every change: two different tapes can have the same length and span. */
  private revision = 0;
  private groundCache: GroundEvent[] | null = null;

  constructor(frames: readonly TapeFrame[] = []) {
    this.frames = [...frames].sort((a, b) => a.tick - b.tick);
  }

  /** Changes whenever the frames do (for "has it changed since I saved it?"). */
  get rev(): number {
    return this.revision;
  }

  get length(): number {
    return this.frames.length;
  }

  /** First and last recorded tick (null when empty). */
  get start(): Tick | null {
    return this.frames[0]?.tick ?? null;
  }
  get end(): Tick | null {
    return this.frames[this.frames.length - 1]?.tick ?? null;
  }

  all(): readonly TapeFrame[] {
    return this.frames;
  }

  /** Sparse index, built only for consumers that need blast history after a seek. */
  get blasts(): readonly BlastEvent[] {
    return (this.blastCache ??= collectEvents(this.frames, isBlastEvent));
  }

  get groundEvents(): readonly GroundEvent[] {
    return (this.groundCache ??= collectEvents(this.frames, isGroundEvent));
  }

  clear(): void {
    this.revision++;
    this.frames = [];
    this.blastCache = null;
    this.groundCache = null;
  }

  /**
   * Stitches a run in. Frames before `fromTick` stay (the past didn't change), except where the
   * tape had nothing yet (the run fills the gap); from `fromTick` on, the run's frames replace
   * everything, and the tape ends where the run ends.
   */
  splice(fromTick: Tick, run: readonly TapeFrame[]): void {
    if (run.length === 0) return;
    this.revision++;
    const oldEnd = this.end ?? -1;
    const keep = this.frames.filter((f) => f.tick < fromTick);
    const add = run.filter((f) => f.tick >= fromTick || f.tick > oldEnd);
    const next = add[0];
    const replaced = this.frames[keep.length];
    if (next && replaced) {
      // Events can precede their sampled frame. A cut through an interval preserves
      // those from the old history before the cut, then takes the incoming events.
      const past = replaced.view.events.filter((event) => event.tick < fromTick);
      const future = next.view.events.filter((event) => event.tick >= fromTick);
      add[0] = tapeFrame(next.view, [...past, ...future]);
    }
    const cutoff = keep.at(-1)?.tick ?? -Infinity;
    this.blastCache = spliceEvents(this.blastCache, cutoff, add, isBlastEvent);
    this.groundCache = spliceEvents(this.groundCache, cutoff, add, isGroundEvent);
    this.frames = [...keep, ...add].sort((a, b) => a.tick - b.tick);
    this.dedupe();
  }

  /**
   * Appends frames that continue the tape (a resolve pass streaming in): anything at or after
   * the first new frame is replaced.
   */
  append(run: readonly TapeFrame[]): void {
    if (run.length === 0) return;
    this.splice(run[0]!.tick, run);
  }

  /** Drops every frame after `tick`. */
  truncateAfter(tick: Tick): void {
    this.revision++;
    this.frames = this.frames.filter((f) => f.tick <= tick);
    const end = this.end ?? -Infinity;
    if (this.groundCache && (this.groundCache.at(-1)?.tick ?? -Infinity) > end) {
      this.groundCache = this.groundCache.filter((event) => event.tick <= end);
    }
    if (this.blastCache && (this.blastCache.at(-1)?.tick ?? -Infinity) > end) {
      this.blastCache = this.blastCache.filter((event) => event.tick <= end);
    }
  }

  /** The frame at or before `tick` (index), or -1. */
  private indexAtOrBefore(tick: Tick): number {
    let lo = 0;
    let hi = this.frames.length - 1;
    let best = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (this.frames[mid]!.tick <= tick) {
        best = mid;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    return best;
  }

  /** The frame recorded exactly at `tick`, if any. */
  frameAt(tick: Tick): TapeFrame | null {
    const f = this.frameAtOrBefore(tick);
    return f && f.tick === tick ? f : null;
  }

  frameAtOrBefore(tick: Tick): TapeFrame | null {
    const i = this.indexAtOrBefore(tick);
    return i >= 0 ? this.frames[i]! : null;
  }

  /** True if the tape covers `tick` (between its first and last frame). */
  covers(tick: Tick): boolean {
    const s = this.start;
    const e = this.end;
    return s !== null && e !== null && tick >= s && tick <= e;
  }

  /**
   * The world at `tick` (may be fractional), blended between the frames around it. Events are
   * those of every frame in (`sinceTick`, tick] (default: only a frame exactly at `tick`), so a
   * player stepping through the tape fires each event once. Null outside the tape.
   */
  viewAt(tick: number, sinceTick?: number): WorldView | null {
    if (!this.covers(Math.floor(tick)) && !this.covers(Math.ceil(tick))) return null;
    const i = this.indexAtOrBefore(Math.floor(tick));
    if (i < 0) return null;
    const a = this.frames[i]!;
    const b = this.frames[i + 1];
    const events: WorldView['events'] = [];
    const from = sinceTick ?? Math.floor(tick) - 1;
    for (let k = i; k >= 0 && this.frames[k]!.tick > from; k--) {
      events.unshift(...this.frames[k]!.view.events);
    }
    if (!b || tick <= a.tick) return { ...a.view, tick: Math.floor(tick), events };
    const t = (tick - a.tick) / (b.tick - a.tick);
    return { ...blendViews(a.view, b.view, t, tick), tick: Math.floor(tick), events };
  }

  private dedupe(): void {
    const out: TapeFrame[] = [];
    for (const f of this.frames) {
      if (out.length && out[out.length - 1]!.tick === f.tick) out[out.length - 1] = f;
      else out.push(f);
    }
    this.frames = out;
  }
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function lerpAngle(a: number, b: number, t: number): number {
  let d = b - a;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return a + d * t;
}

/** Moving things lerp toward their next position (matched by id); everything else is `a`'s. */
export function blendViews(
  a: WorldView,
  b: WorldView,
  t: number,
  tick = lerp(a.tick, b.tick, t),
): WorldView {
  if (t <= 0) return a;
  const byId = <T extends { id: string }>(xs: readonly T[] | undefined) =>
    new Map((xs ?? []).map((x) => [x.id, x]));
  const nextSoldier = byId(b.soldiers);
  const soldiers = a.soldiers.map((s): SoldierView => {
    const n = nextSoldier.get(s.id);
    if (!n) return s;
    const remains = n.blastRemains && n.blastRemains.tick <= tick ? n.blastRemains : s.blastRemains;
    if (!s.alive) return remains === s.blastRemains ? s : { ...s, blastRemains: remains };
    if (!n.alive && n.deathTick !== undefined && n.deathTick <= tick) {
      return remains === n.blastRemains ? n : { ...n, blastRemains: remains };
    }
    return {
      ...s,
      x: lerp(s.x, n.x, t),
      y: lerp(s.y, n.y, t),
      facing: lerpAngle(s.facing, n.facing, t),
      ...(s.turret !== undefined && n.turret !== undefined
        ? { turret: lerpAngle(s.turret, n.turret, t) }
        : {}),
    };
  });
  // New live soldiers appear halfway through the sample. A soldier who spawned and died
  // inside the same sample instead shows their fallen state from its recorded tick.
  if (t >= 0.5 || b.soldiers.length > a.soldiers.length) {
    const had = new Set(a.soldiers.map((s) => s.id));
    for (const s of b.soldiers) {
      if (had.has(s.id)) continue;
      const present = s.deathTick === undefined ? t >= 0.5 : s.deathTick <= tick;
      if (!present) continue;
      soldiers.push(
        s.blastRemains && s.blastRemains.tick > tick ? { ...s, blastRemains: undefined } : s,
      );
    }
  }
  const moving = <T extends { id: string; x: number; y: number }>(
    xs: readonly T[] | undefined,
    ys: readonly T[] | undefined,
  ): T[] | undefined => {
    if (!xs) return undefined;
    const next = byId(ys);
    return xs.map((x) => {
      const n = next.get(x.id);
      return n ? { ...x, x: lerp(x.x, n.x, t), y: lerp(x.y, n.y, t) } : x;
    });
  };
  const out: WorldView = { ...a, soldiers };
  const bullets = moving(a.bullets, b.bullets);
  if (bullets) out.bullets = bullets;
  const globs = moving(a.fireGlobs, b.fireGlobs);
  if (globs) out.fireGlobs = globs;
  const rockets = moving(a.rockets, b.rockets);
  if (rockets) out.rockets = rockets;
  const grenades = moving(a.grenades, b.grenades);
  if (grenades) out.grenades = grenades;
  const boats = moving(a.boats, b.boats);
  if (boats) out.boats = boats;
  out.vehicles = moving(a.vehicles, b.vehicles) ?? a.vehicles;
  out.turrets = a.turrets.map((tu) => {
    const n = b.turrets.find((x) => x.id === tu.id);
    return n ? { ...tu, aim: lerpAngle(tu.aim, n.aim, t) } : tu;
  });
  if (a.mountedGuns) {
    out.mountedGuns = a.mountedGuns.map((g, i) => {
      const n = b.mountedGuns?.[i];
      return n ? { ...g, aim: lerpAngle(g.aim, n.aim, t) } : g;
    });
  }
  return out;
}
