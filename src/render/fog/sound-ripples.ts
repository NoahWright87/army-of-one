/**
 * What the player hears but doesn't see: rings spreading from noises in the fog. Little
 * ones round footsteps, guns and engines close by; a faint wide wave from an explosion, which
 * reaches you from far off. Reads views only; no Phaser (ripple-layer.ts draws them).
 */
import { SOUND_RIPPLES as R } from '../../content/fog';
import { roleDef } from '../../content/roles';
import type { Tuning } from '../../content/tuning';
import { meters } from '../../content/units';
import type { Vec2 } from '../../sim/core/vec';
import { driveOf } from '../../sim/entities/soldier';
import { vehicleOf } from '../../content/loadouts';
import type { SoundKind } from '../../sim/ai/senses';
import type { WorldView } from '../../sim/view';
import { nearById } from '../interp';

export interface Ripple {
  x: number;
  y: number;
  /** How far it spreads, and how long that takes (seconds). */
  reach: number;
  life: number;
  age: number;
  /** Opacity at the start, 0..1. */
  strength: number;
  wave: boolean;
}

export interface Ear {
  /** Our soldier, who listens. */
  at: Vec2;
  liveId: string;
  /** Rain and storms drown sounds: hearing range × this. */
  hearing: number;
  /** Does any of us see this spot? Then a ring would tell nothing new… */
  inSight(p: Vec2): boolean;
  /** …if it's on screen: a fight our echoes see far away is still news to the player. */
  onScreen(p: Vec2): boolean;
}

/** A soldier's steps are heard every so many ticks. */
const STEP_TICKS = 20;

export class SoundRipples {
  readonly rings: Ripple[] = [];
  /** When each noise-maker last got a ring (tick). */
  private readonly last = new Map<string, number>();

  constructor(private readonly tuning: Tuning) {}

  clear(): void {
    this.rings.length = 0;
    this.last.clear();
  }

  advance(dt: number): void {
    let n = 0;
    for (const r of this.rings) {
      r.age += dt;
      if (r.age < r.life) this.rings[n++] = r;
    }
    this.rings.length = n;
  }

  /** Once per sim step. */
  hear(prev: WorldView, cur: WorldView, ear: Ear): void {
    this.hearMovement(prev, cur, ear);
    for (const e of cur.events) {
      switch (e.kind) {
        case 'shotFired': {
          const by = this.foe(cur, e.by);
          if (!by) break;
          const w = e.weapon ?? (by.roleId ? roleDef(by.roleId).weapon : 'rifle');
          const kind = w === 'grenade' || w === 'molotov' ? 'rifle' : w;
          if (kind === 'rocket' || kind === 'shell') break; // the launch has its own event
          this.near(kind, e.by, { x: e.fromX, y: e.fromY }, e.loudness ?? 1, cur.tick, ear);
          break;
        }
        case 'flameSprayed':
          if (this.foe(cur, e.by))
            this.near('flame', e.by, { x: e.fromX, y: e.fromY }, 1, cur.tick, ear);
          break;
        case 'rocketLaunched':
          if (e.by !== ear.liveId)
            this.wave(e.shell ? 'shell' : 'rocket', { x: e.fromX, y: e.fromY }, cur.tick, ear);
          break;
        case 'grenadeExploded':
        case 'rocketExploded':
        case 'drumExploded':
        case 'mineDetonated':
          this.wave('explosion', e, cur.tick, ear);
          break;
        case 'hazardDestroyed':
        case 'objectiveDestroyed': {
          const all = [
            ...cur.turrets,
            ...cur.vehicles,
            ...cur.objectives,
            ...(cur.mountedGuns ?? []),
          ];
          const it = all.find((x) => x.id === e.id);
          if (it) this.wave('explosion', it, cur.tick, ear);
          break;
        }
        default:
          break;
      }
    }
  }

  /** Whoever isn't one of ours: an enemy soldier, or a turret. */
  private foe(view: WorldView, id: string): { roleId?: Parameters<typeof roleDef>[0] } | null {
    const s = view.soldiers.find((x) => x.id === id);
    return s ? (s.role === 'enemy' ? s : null) : {};
  }

  private hearMovement(prev: WorldView, cur: WorldView, ear: Ear): void {
    const { senses, soldier } = this.tuning;
    const engineTicks = Math.max(1, Math.round(senses.engine.everySeconds * 60));
    const sprint = soldier.speed * soldier.sprintMultiplier;
    for (let i = 0; i < cur.soldiers.length; i++) {
      const s = cur.soldiers[i]!;
      if (!s.alive || s.role !== 'enemy') continue;
      const vehicle = driveOf(this.tuning, s.roleId) !== null;
      // Not all on the same beat.
      if ((cur.tick + i * 7) % (vehicle ? engineTicks : STEP_TICKS) !== 0) continue;
      const was = nearById(prev.soldiers, i, s.id);
      const speed = was
        ? (Math.hypot(s.x - was.x, s.y - was.y) * 60) / Math.max(1, cur.tick - prev.tick)
        : 0;
      if (vehicle) {
        const truck = vehicleOf(s.roleId) === 'truck' ? senses.engine.truckShare : 1;
        const loud = truck * (speed > 1 ? 1 : senses.engine.idleShare);
        this.near('engine', s.id, s, loud, cur.tick, ear);
      } else if (speed > R.stillSpeed) {
        this.near('footsteps', s.id, s, Math.min(1, speed / sprint), cur.tick, ear);
      }
    }
  }

  /** How far a sound carries to our soldier (world units). */
  private carries(kind: SoundKind, loud: number, ear: Ear): number {
    return meters(this.tuning.senses.sounds[kind].audibleMeters * loud * ear.hearing);
  }

  private near(kind: SoundKind, by: string, at: Vec2, loud: number, tick: number, ear: Ear): void {
    const carries = this.carries(kind, loud, ear);
    const d = Math.hypot(at.x - ear.at.x, at.y - ear.at.y);
    if (d >= carries || this.tooSoon(by, tick, R.everySeconds) || ear.inSight(at)) return;
    this.last.set(by, tick);
    this.add({
      x: at.x,
      y: at.y,
      reach: Math.max(meters(R.minMeters), carries * R.sizeShare),
      life: R.lifeSeconds,
      age: 0,
      strength:
        R.strength *
        Math.min(1, R.quietShare + carries / meters(R.fullMeters)) *
        (R.farShare + (1 - R.farShare) * (1 - d / carries)),
      wave: false,
    });
  }

  private wave(kind: SoundKind, at: Vec2, tick: number, ear: Ear): void {
    const carries = this.carries(kind, R.waveCarry, ear);
    const d = Math.hypot(at.x - ear.at.x, at.y - ear.at.y);
    if (d >= carries || this.tooSoon('wave', tick, R.waveEverySeconds)) return;
    if (ear.onScreen(at) && ear.inSight(at)) return;
    this.last.set('wave', tick);
    const reach = d + meters(R.wavePastMeters);
    this.add({
      x: at.x,
      y: at.y,
      reach,
      life: reach / meters(R.waveMetersPerSecond),
      age: 0,
      strength: R.waveStrength * (R.farShare + (1 - R.farShare) * (1 - d / carries)),
      wave: true,
    });
  }

  private tooSoon(by: string, tick: number, seconds: number): boolean {
    const last = this.last.get(by);
    // Time may have gone back (a new life).
    return last !== undefined && tick >= last && tick - last < seconds * 60;
  }

  /** Never more than `max` of each kind: a louder one takes the faintest one's place. */
  private add(r: Ripple): void {
    let n = 0;
    let faintest = -1;
    for (let i = 0; i < this.rings.length; i++) {
      const o = this.rings[i]!;
      if (o.wave !== r.wave) continue;
      n++;
      if (faintest < 0 || o.strength < this.rings[faintest]!.strength) faintest = i;
    }
    if (n < (r.wave ? R.maxWaves : R.maxRings)) this.rings.push(r);
    else if (this.rings[faintest]!.strength < r.strength) this.rings[faintest] = r;
  }
}

/**
 * The part of a circle that can be in a window: first angle and how far round, or null for none.
 * All of it when the middle is in the window.
 */
export function arcInWindow(
  c: Vec2,
  radius: number,
  w: { x0: number; y0: number; x1: number; y1: number },
): { from: number; sweep: number } | null {
  const nx = Math.max(w.x0, Math.min(c.x, w.x1));
  const ny = Math.max(w.y0, Math.min(c.y, w.y1));
  if (Math.hypot(nx - c.x, ny - c.y) > radius) return null;
  const fx = Math.max(c.x - w.x0, w.x1 - c.x);
  const fy = Math.max(c.y - w.y0, w.y1 - c.y);
  if (Math.hypot(fx, fy) < radius) return null; // gone past
  if (nx === c.x && ny === c.y) return { from: 0, sweep: 2 * Math.PI };
  // From outside, a window is less than half a turn wide.
  const mid = Math.atan2((w.y0 + w.y1) / 2 - c.y, (w.x0 + w.x1) / 2 - c.x);
  let lo = 0;
  let hi = 0;
  for (const x of [w.x0, w.x1]) {
    for (const y of [w.y0, w.y1]) {
      const a = Math.atan2(y - c.y, x - c.x) - mid;
      const off = Math.atan2(Math.sin(a), Math.cos(a));
      lo = Math.min(lo, off);
      hi = Math.max(hi, off);
    }
  }
  return { from: mid + lo, sweep: hi - lo };
}
