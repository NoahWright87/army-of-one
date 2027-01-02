/**
 * Who the player is aiming at: for the red reticle, and for the reticle's grip on them.
 * Pure, from the read-only view. Everything is judged where a bullet fired now would meet them, so
 * a red reticle ahead of a runner is right, and one on their back is not.
 */
import { isGun } from '../../content/gun-stats';
import { AIM_CUE, AIM_GRIP } from '../../content/aim-assist';
import type { Tuning } from '../../content/tuning';
import { leadPoint, type Vec2 } from '../../sim/core/vec';
import type { SoldierInput } from '../../sim/entities/soldier';
import { bodyOf, headOf, type Disc } from '../../sim/entities/head';
import type { SoldierView, WorldView } from '../../sim/view';
import type { MapDef } from '../../sim/world/map';
import { terrainClear } from '../../sim/world/elevation';
import { atGun, autoAimRange, clearLine, rangeAtPower, solidBlockers } from './auto-aim';
import type { InputSource } from './input-source';

/** An enemy who can be aimed at. */
export interface AimMark extends Vec2 {
  id: string;
  /** Where they are now; `x`, `y` is where a bullet fired now would meet them. */
  now: Vec2;
  /** World units a tick. */
  velocity: Vec2;
  /** Where the body and the head are from there; no head: a vehicle. */
  body: Disc;
  head: Disc | null;
}

export interface AimScene {
  view: WorldView;
  /** An earlier view: how fast everyone is going. */
  prev: WorldView | null;
  map: MapDef;
  tuning: Tuning;
  /** Can the player see this enemy? */
  inSight?(id: string): boolean;
}

/** Faster than this (world units a tick) is a jump between two moments, not running. */
const MAX_STEP = 20;

/** Everyone `me` could hit with the gun in hand: seen, in range, no wall between. */
export function aimMarks(
  { view, prev, map, tuning, inSight }: AimScene,
  live: SoldierView,
): AimMark[] {
  const me = atGun(live);
  if (!me.alive || !isGun(me.gun) || (me.loadout && !isGun(me.loadout.weapon))) return [];
  const range = me.maxDamageRange ?? autoAimRange(tuning, me.roleId, me.gun);
  const reach = rangeAtPower(tuning, range, me.gun, AIM_CUE.power);
  const speed = tuning.bullets.enabled ? tuning.bullets.speed[me.gun] / 60 : 0;
  const ticks = prev ? view.tick - prev.tick : 0;
  const out: AimMark[] = [];
  let walls: ReturnType<typeof solidBlockers> | null = null;
  for (const s of view.soldiers) {
    if (s.role !== 'enemy' || !s.alive || Math.hypot(s.x - me.x, s.y - me.y) > reach) continue;
    if (inSight?.(s.id) === false) continue;
    walls ??= solidBlockers(map, view);
    if (!clearLine(me, s, walls) || !terrainClear(map, tuning.elevation, me, s)) continue;
    const was = ticks > 0 ? prev!.soldiers.find((o) => o.id === s.id) : undefined;
    let velocity = { x: 0, y: 0 };
    if (was) {
      const v = { x: (s.x - was.x) / ticks, y: (s.y - was.y) / ticks };
      if (Math.hypot(v.x, v.y) <= MAX_STEP) velocity = v;
    }
    const at = speed > 0 ? leadPoint(me, s, velocity, speed) : s;
    out.push({
      id: s.id,
      x: at.x,
      y: at.y,
      now: { x: s.x, y: s.y },
      velocity,
      body: beside(s, bodyOf(tuning, s))!,
      head: beside(s, headOf(tuning, s)),
    });
  }
  return out;
}

const beside = (s: Vec2, part: Disc | null): Disc | null =>
  part && { ...part, x: part.x - s.x, y: part.y - s.y };

export interface AimCue {
  id: string;
  /** Lined up for a headshot. */
  headshot: boolean;
}

/** Whom a shot from `me` along `aim` would hit; null: nobody. */
export function aimCue(
  marks: readonly AimMark[],
  me: Pick<SoldierView, 'x' | 'y' | 'aimSpread' | 'gun' | 'roleId'>,
  aim: number,
  tuning: Tuning,
): AimCue | null {
  let best: { mark: AimMark; along: number } | null = null;
  for (const mark of marks) {
    const { along, off } = fromLine(me, aim, at(mark, mark.body));
    if (along <= 0 || (best && along >= best.along)) continue;
    if (off > mark.body.radius && !(mark.head && offHead(me, aim, mark) <= mark.head.radius))
      continue;
    best = { mark, along };
  }
  if (!best) return null;
  const { mark, along } = best;
  const pellets = me.gun === 'shotgun' ? tuning.shotgun.pelletSpread : 0;
  const spread = along * Math.tan(Math.min(1.2, (me.aimSpread ?? 0) + pellets));
  return {
    id: mark.id,
    headshot:
      !!mark.head &&
      headshotChance(offHead(me, aim, mark), spread, mark.head.radius) >= AIM_CUE.headshotChance,
  };
}

/** A shot lands evenly anywhere within `spread` of the line, which passes `off` from the head's middle. */
export function headshotChance(off: number, spread: number, head: number): number {
  if (spread <= 1e-6) return off <= head ? 1 : 0;
  const hit = Math.min(off + spread, head) - Math.max(off - spread, -head);
  return Math.max(0, hit) / (2 * spread);
}

/** Where to aim to hit them best: the head, or a vehicle's middle. */
const bestSpot = (m: AimMark): Vec2 => at(m, m.head ?? m.body);

const at = (m: AimMark, part: Vec2): Vec2 => ({ x: m.x + part.x, y: m.y + part.y });

const offHead = (me: Vec2, aim: number, m: AimMark): number => fromLine(me, aim, bestSpot(m)).off;

/** How far along the aim line `p` is, and how far beside it. */
function fromLine(me: Vec2, aim: number, p: Vec2): { along: number; off: number } {
  const [dx, dy] = [p.x - me.x, p.y - me.y];
  const [cos, sin] = [Math.cos(aim), Math.sin(aim)];
  return { along: dx * cos + dy * sin, off: Math.abs(dy * cos - dx * sin) };
}

/**
 * The aim, held back a little by whoever it passes over: it crosses them more slowly and, since it's
 * their head that pulls, goes along with them as they move. At the edge of the grip it is exactly
 * where the player put it, so nothing jumps.
 */
export function gripAim(aim: number, me: Vec2, marks: readonly AimMark[]): number {
  let best: { to: number; off: number; reach: number } | null = null;
  for (const m of marks) {
    const at = bestSpot(m);
    const d = Math.hypot(at.x - me.x, at.y - me.y);
    const reach = Math.min(AIM_GRIP.reach, d * AIM_GRIP.maxShare);
    if (reach <= 0) continue;
    const to = Math.atan2(at.y - me.y, at.x - me.x);
    const angle = Math.atan2(Math.sin(aim - to), Math.cos(aim - to));
    const off = angle * d;
    if (Math.abs(off) >= reach) continue;
    if (best && Math.abs(off) / reach >= Math.abs(best.off) / best.reach) continue;
    best = { to, off: angle, reach: reach / d };
  }
  if (!best) return aim;
  const share = Math.abs(best.off) / best.reach;
  const k = AIM_GRIP.strength;
  return best.to + best.off * (1 - k + k * share);
}

/** The scope's reticle near an enemy: drags move it `gain` ×, and it drifts along with them. */
export function gripScope(
  reticle: Vec2,
  marks: readonly AimMark[],
): { gain: number; drift: Vec2 } | null {
  let near: AimMark | null = null;
  let best: number = AIM_GRIP.scopeReach;
  for (const m of marks) {
    const d = toSegment(reticle, m.now, m);
    if (d < best) [near, best] = [m, d];
  }
  if (!near) return null;
  const { x, y } = near.velocity;
  return { gain: AIM_GRIP.slow, drift: { x: x * AIM_GRIP.follow, y: y * AIM_GRIP.follow } };
}

function toSegment(p: Vec2, a: Vec2, b: Vec2): number {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const len2 = dx * dx + dy * dy;
  const k = len2 > 0 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2 : 0;
  const t = Math.max(0, Math.min(1, k));
  return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t);
}

/**
 * Keeps the last two views of a battle, so whoever aims knows where everyone is heading.
 */
export class AimWatch {
  private view: WorldView | null = null;
  private prev: WorldView | null = null;

  constructor(private readonly scene: Pick<AimScene, 'map' | 'tuning' | 'inSight'>) {}

  observe(view: WorldView): void {
    if (this.view && this.view.tick !== view.tick)
      this.prev = this.view.tick < view.tick ? this.view : null;
    this.view = view;
  }

  me(): SoldierView | undefined {
    return this.view?.soldiers.find((s) => s.role === 'live');
  }

  marks(): AimMark[] {
    const me = this.me();
    return me ? aimMarks({ ...this.scene, view: this.view!, prev: this.prev }, me) : [];
  }
}

/**
 * Wraps the player's own aiming (mouse, stick or finger) with the grip. Goes under auto-aim. The
 * sim and the recordings only ever see an ordinary aim angle. The scope has its own (`gripScope`).
 */
export class GripAimInput implements InputSource {
  private at: Vec2 | null = null;
  /** How far the grip turned the aim last tick. */
  private turned = 0;

  constructor(
    private readonly base: InputSource,
    private readonly watch: AimWatch,
  ) {}

  read(soldierPos: Vec2): SoldierInput {
    const input = this.base.read(soldierPos);
    this.at = soldierPos;
    this.turned = 0;
    if (this.base.scope || input.aimingThrow || input.frag || input.molotov) return input;
    const aim = gripAim(input.aim, soldierPos, this.watch.marks());
    this.turned = aim - input.aim;
    return this.turned === 0 ? input : { ...input, aim };
  }

  pointerWorld(): Vec2 | null {
    const p = this.base.pointerWorld();
    if (!p || !this.at || this.turned === 0) return p;
    const [dx, dy] = [p.x - this.at.x, p.y - this.at.y];
    const [cos, sin] = [Math.cos(this.turned), Math.sin(this.turned)];
    return { x: this.at.x + dx * cos - dy * sin, y: this.at.y + dx * sin + dy * cos };
  }

  observe(view: WorldView): void {
    this.watch.observe(view);
    this.base.observe?.(view);
  }

  manualAim(): boolean {
    return this.base.manualAim?.() ?? false;
  }

  cameraHint() {
    return this.base.cameraHint?.() ?? null;
  }

  aimingThrow() {
    return this.base.aimingThrow?.() ?? null;
  }

  cancelThrow(): void {
    this.base.cancelThrow?.();
  }

  get scope(): boolean {
    return !!this.base.scope;
  }

  destroy(): void {
    this.base.destroy();
  }
}
