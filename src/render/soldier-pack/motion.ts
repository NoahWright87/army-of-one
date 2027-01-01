/**
 * What a soldier's body is doing, worked out from what the game shows of him: where he goes, which
 * way he faces, when he fired. Pure and read-only, so it can't affect a battle. Distances set the
 * pace of the legs, so they also run backwards when time does.
 */
import { actionSeconds } from '../../content/soldier-actions';
import { PACK_MOVES, type PackMove } from '../../content/soldier-pack';
import { DROP_SECONDS, KNEEL_SECONDS, SIDEWAYS, SPRINT_PACE } from '../../content/soldier-poses';
import { UNITS_PER_METER } from '../../content/units';
import { TICKS_PER_SECOND } from '../../sim/core/time';
import { wrapAngle } from '../../sim/core/vec';

/** Meters per second: below `walk` he stands, and above the others he changes gait. */
const PACE = { crawl: 0.1, walk: 0.25, jog: 2.4, sprint: SPRINT_PACE }; // TUNE
/** A longer step than this in one frame is a jump in time, not a stride. */
const JUMP_UNITS = 60;

export interface Moment {
  tick: number;
  x: number;
  y: number;
  facing: number;
  /** World units per second. */
  vx: number;
  vy: number;
  prone: boolean;
  /** On one knee: braced on cover, or behind a machine gun he has set up. */
  kneeling?: boolean;
  /** 0..1 of the way over something he climbs. */
  climbing?: number;
  /** 0..1 while the game says he is reloading. */
  reloading?: number;
}

/** One picture: a move, and how far through it (0..1). */
export interface Shown {
  move: PackMove;
  at: number;
}
/** Legs and upper body apart, or one `whole` body. `over` is the arms' own move on a whole body. */
export type Pictures = { legs: Shown; arms: Shown } | { whole: Shown; over: Shown | null };

const STAND: Shown = { move: 'stand', at: 0 };

export class SoldierMotion {
  private last: { tick: number; x: number; y: number } | null = null;
  /** Loops done, whichever gait. */
  private stride = 0;
  private sideways = false;
  /** 0 standing to 1 prone. */
  private down: number | null = null;
  /** 0 standing to 1 on one knee. */
  private knee: number | null = null;
  private firedAt: number | null = null;
  private reloadAt: number | null = null;
  private threwAt: number | null = null;

  /** Was he down when last seen? */
  get lying(): boolean {
    return this.prone > 0.5;
  }

  /** 0 standing to 1 prone, when last seen. */
  get prone(): number {
    return this.down ?? 0;
  }

  fired(tick: number): void {
    this.firedAt = tick;
    this.reloadAt = null;
  }

  /** He threw what was in his hand. */
  threw(tick: number): void {
    this.threwAt = tick;
  }

  /** For soldiers the game doesn't follow through a reload (echoes): it starts now. */
  reloads(tick: number): void {
    this.reloadAt = tick;
  }

  step(now: Moment): Pictures {
    const { tick, x, y, facing, vx, vy } = now;
    const last = this.last;
    this.last = { tick, x, y };
    const passed = last ? Math.abs(tick - last.tick) / TICKS_PER_SECOND : 0;

    const target = now.prone ? 1 : 0;
    this.down ??= target;
    const turn = passed / DROP_SECONDS;
    this.down += Math.max(-turn, Math.min(turn, target - this.down));

    const kneel = now.kneeling ? 1 : 0;
    this.knee ??= kneel;
    const bend = passed / KNEEL_SECONDS;
    this.knee += Math.max(-bend, Math.min(bend, kneel - this.knee));

    if (now.climbing !== undefined)
      return { whole: { move: 'climb', at: now.climbing }, over: null };

    const arms = this.arms(now);
    if (this.down > 0) {
      if (this.down < 1) return { whole: { move: 'drop', at: this.down }, over: null };
      if (!arms && Math.hypot(vx, vy) / UNITS_PER_METER > PACE.crawl) {
        this.advance(now, last, 'crawl');
        return { whole: { move: 'crawl', at: this.stride - Math.floor(this.stride) }, over: null };
      }
      const over: Shown | null = arms && {
        move: arms.move === 'fire' ? 'proneFire' : 'proneReload',
        at: arms.at,
      };
      return { whole: { move: 'prone', at: 0 }, over };
    }

    const speed = Math.hypot(vx, vy) / UNITS_PER_METER;
    const ahead = speed > 0 ? Math.cos(wrapAngle(Math.atan2(vy, vx) - facing)) : 1;
    // Snapping to the cover slides him along; his legs stay under him.
    if (kneel || (this.knee > 0 && speed < PACE.walk))
      return { legs: { move: 'kneel', at: this.knee }, arms: arms ?? STAND };
    this.sideways = Math.abs(ahead) < (this.sideways ? SIDEWAYS.stop : SIDEWAYS.start);
    if (speed < PACE.walk || this.sideways) return { legs: STAND, arms: arms ?? STAND };

    const move =
      speed < PACE.jog ? 'walk' : speed < PACE.sprint || arms || ahead < 0 ? 'jog' : 'sprint';
    this.advance(now, last, move);
    const legs: Shown = { move, at: this.stride - Math.floor(this.stride) };
    return move === 'sprint' ? { whole: legs, over: null } : { legs, arms: arms ?? STAND };
  }

  /** Move the legs on by the ground covered since the last picture. */
  private advance(
    { x, y, facing }: Moment,
    last: { x: number; y: number } | null,
    move: 'walk' | 'jog' | 'sprint' | 'crawl',
  ): void {
    if (!last) return;
    const step = Math.hypot(x - last.x, y - last.y);
    if (step >= JUMP_UNITS) return;
    const forward = Math.cos(wrapAngle(Math.atan2(y - last.y, x - last.x) - facing)) >= 0;
    this.stride += ((forward ? 1 : -1) * step) / UNITS_PER_METER / PACK_MOVES[move].meters;
  }

  private arms({ tick, reloading }: Moment): Shown | null {
    const since = (from: number | null): number =>
      from === null ? -1 : (tick - from) / TICKS_PER_SECOND;
    const thrown = since(this.threwAt) / actionSeconds('throw');
    if (thrown >= 0 && thrown < 1) return { move: 'throw', at: thrown };
    const fire = since(this.firedAt) / actionSeconds('fire');
    if (fire >= 0 && fire < 1) return { move: 'fire', at: fire } as const;
    if (reloading !== undefined) return { move: 'reload', at: reloading };
    const reload = since(this.reloadAt) / actionSeconds('reload');
    return reload >= 0 && reload < 1 ? { move: 'reload', at: reload } : null;
  }
}
