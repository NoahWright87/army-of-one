import { vehicleOf } from '../../content/loadouts';
import { gunDamageKind, gunStats, isGun, shellStats } from '../../content/gun-stats';
import { aimWithinVehicleArc, isVehicleRole } from '../../sim/entities/soldier';
/**
 * Auto-aim: picks a target for the live soldier from the read-only view, and an
 * `InputSource` decorator that aims (and optionally fires) at it. Works on top of keyboard/mouse
 * or touch.
 *
 * What's recorded doesn't change: the sim sees an ordinary aim angle and fire flag, and
 * the recording stores the resulting shot (origin + angle), so echoes of auto-aimed lives replay
 * exactly like any other (`echo.autoAimReplay: 'recorded'`).
 *
 * Picker rules (pure, tested):
 * - Candidates: live turrets and enemy soldiers, then live objectives, in weapon range, with a clear line past solid
 *   walls and closed gates (partial cover doesn't block: shots roll against it).
 * - Priority: a turret winding up on you > a turret tracking you > any other turret > objective;
 *   within a tier, the nearest (ties by id).
 * - Sticky: keep the current target while it's still a valid candidate, unless a turret starts
 *   winding up on you.
 */
import { DEFAULT_TUNING, type Tuning } from '../../content/tuning';
import { concealmentAimError, sideVisibility, viewScouts } from '../../sim/world/concealment';
import { roleDef } from '../../content/roles';
import { hash01 } from '../../sim/core/hash';
import { damageShare, WORTH_SHOOTING } from '../../sim/combat/armor';
import { leadPoint, wrapAngle, type Vec2 } from '../../sim/core/vec';
export { leadPoint };
import type { SoldierInput } from '../../sim/entities/soldier';
import type { SoldierView, WorldView } from '../../sim/view';
import { terrainClear } from '../../sim/world/elevation';
import { bodyOf, headOf } from '../../sim/entities/head';
import { rayRect } from '../../sim/world/collision';
import type { MapDef, Rect } from '../../sim/world/map';
import { fireScape } from '../../sim/world/fire-view';
import type { InputSource } from './input-source';

/** A mounted gun is on its target within this (radians). */
const MOUNTED_ON_TARGET = 0.04; // TUNE

/** A mounted gun shoots, and sees, from where it stands, not from its crew's place behind it. */
export const atGun = (s: SoldierView): SoldierView =>
  s.mountedGun ? { ...s, x: s.mountedGun.x, y: s.mountedGun.y } : s;

export interface AimTarget {
  id: string;
  x: number;
  y: number;
}

/** Weapon reach for auto-aim, by role (and the gun in hand, `SoldierView.gun`). */
export function autoAimRange(
  tuning: Tuning,
  roleId: SoldierView['roleId'],
  gun?: SoldierView['gun'],
): number {
  const w = gun ?? roleDef(roleId).weapon;
  if (isGun(w)) return gunStats(tuning, w, roleId).range;
  switch (w) {
    case 'grenade':
      return tuning.grenade.maxRange;
    case 'molotov':
      return tuning.molotov.maxRange;
    case 'flame':
      return tuning.flame.range;
    case 'rocket':
      return tuning.rocket.range;
    case 'shell':
      return shellStats(tuning, roleId).range;
    default:
      return tuning.rifle.range;
  }
}

export function autoAimRetainRange(tuning: Tuning, range: number, gun: SoldierView['gun']): number {
  return rangeAtPower(tuning, range, gun, tuning.aimAssist.retainDamageShare);
}

/** Bullets lose damage in proportion to speed. Integrating the exponential drag gives
 * the extra distance travelled by the time the bullet is down to `share` of its power. */
export function rangeAtPower(
  tuning: Tuning,
  range: number,
  gun: SoldierView['gun'],
  share: number,
): number {
  if (!tuning.bullets.enabled || !gun || !(gun in tuning.bullets.drag)) return range;
  const kind = gun as keyof Tuning['bullets']['drag'];
  const drag = tuning.bullets.drag[kind];
  if (drag <= 0) return range;
  const power = Math.max(share, tuning.bullets.minSpeedShare);
  return Math.min(range * 6, range + (tuning.bullets.speed[kind] / drag) * (1 - power));
}

interface RetainedTarget {
  id: string;
  range: number;
}

/**
 * Auto-aim's own error, radians: a Sniper's rifle is bad against
 * moving targets (× their speed, a walk = 1), and a Bazooka is bad against people (vehicles
 * and structures get none). A deterministic jitter per tick and target.
 */
export function autoAimError(
  tuning: Tuning,
  gun: SoldierView['gun'],
  target: { id: string; soldier: boolean; speedFrac: number },
  tick: number,
): number {
  let size = 0;
  if (gun === 'sniper' && target.soldier) {
    size = tuning.sniper.movingTargetAimError * target.speedFrac;
  } else if (gun === 'rocket' && target.soldier) {
    size = tuning.rocket.soldierAimError;
  }
  return size > 0 ? (hash01(`autoaim@${tick}:${target.id}`) * 2 - 1) * size : 0;
}

/** Solid line-of-sight blockers: walls and closed gates. */
export function solidBlockers(map: MapDef, view: WorldView): Rect[] {
  return [
    ...map.walls,
    ...view.gates.filter((g) => !g.open).map((g) => ({ x: g.x, y: g.y, w: g.w, h: g.h })),
  ];
}

export function clearLine(from: Vec2, to: Vec2, blockers: readonly Rect[]): boolean {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const d = Math.hypot(dx, dy);
  if (d === 0) return true;
  const dir = { x: dx / d, y: dy / d };
  for (const r of blockers) {
    const t = rayRect(from, dir, r);
    if (t !== null && t < d - 1) return false;
  }
  return true;
}

interface Candidate extends AimTarget {
  tier: number;
  d: number;
}

/** Valid targets for a soldier at `me` with reach `range`, best first. */
export function rankTargets(
  view: WorldView,
  map: MapDef,
  me: { id: string; x: number; y: number },
  range: number,
  /** The Bazooka goes for vehicles first. */
  preferVehicles = false,
  /** Share of a hit that gets through a soldier/vehicle of this role. */
  share: (roleId: SoldierView['roleId']) => number = () => 1,
  canAimAt?: (target: AimTarget) => boolean,
  retained?: RetainedTarget,
  /** Enemy soldiers in sight (absent: judged by range, walls and concealment only). */
  inSight?: (id: string) => boolean,
): Candidate[] {
  const blockers = solidBlockers(map, view);
  const out: Candidate[] = [];
  const overHill = (a: Vec2, b: Vec2) => !terrainClear(map, DEFAULT_TUNING.elevation, a, b);
  // Our role's concealment piercing, and what our Scouts see.
  const meRole = view.soldiers.find((s) => s.id === me.id)?.roleId;
  const eye = { x: me.x, y: me.y, ...(meRole ? { roleId: meRole } : {}) };
  const scouts = viewScouts(view.soldiers);
  const consider = (t: AimTarget, tier: number, visibility?: number) => {
    const { id, x, y } = t;
    const d = Math.hypot(x - me.x, y - me.y);
    const reach = retained?.id === id ? retained.range : range;
    if (d > reach || (canAimAt && !canAimAt(t))) return;
    const sight = sideVisibility(
      eye,
      scouts,
      t,
      visibility,
      map.concealment,
      view.smoke,
      view.sight,
      {
        map,
        tick: view.tick,
        fire: fireScape(view.fire),
      },
    );
    if (sight <= 0 || d > reach * sight || !clearLine(me, t, blockers)) return;
    if (overHill(me, t)) return;
    out.push({ id, x, y, tier, d });
  };
  for (const t of view.turrets) {
    if (t.state === 'destroyed') continue;
    const onMe = t.targetId === me.id;
    consider(t, onMe && t.state === 'windup' ? 0 : onMe ? 1 : 2);
  }
  if (preferVehicles) {
    for (const v of view.vehicles) if (v.state !== 'wreck') consider(v, -1);
  }
  // Enemy soldiers are threats like turrets.
  // Units the weapon can barely hurt (a tank vs a rifle) come last, and
  // a Bazooka goes for enemy vehicles first.
  for (const s of view.soldiers) {
    if (!s.alive || s.role !== 'enemy' || inSight?.(s.id) === false) continue;
    const armored = share(s.roleId) < WORTH_SHOOTING;
    const vehicle = isVehicleRole(s.roleId);
    consider(s, preferVehicles && vehicle ? -1 : armored ? 4 : 2, s.visibility);
  }
  for (const o of view.objectives) if (!o.destroyed) consider(o, 3);
  out.sort((a, b) => a.tier - b.tier || a.d - b.d || (a.id < b.id ? -1 : 1));
  return out;
}

/** Picks the target: sticky on `currentId` unless a turret is winding up on us. */
export function pickTarget(
  view: WorldView,
  map: MapDef,
  me: { id: string; x: number; y: number },
  range: number,
  currentId: string | null,
  preferVehicles = false,
  share?: (roleId: SoldierView['roleId']) => number,
  canAimAt?: (target: AimTarget) => boolean,
  retained?: RetainedTarget,
  inSight?: (id: string) => boolean,
): AimTarget | null {
  const ranked = rankTargets(
    view,
    map,
    me,
    range,
    preferVehicles,
    share,
    canAimAt,
    retained,
    inSight,
  );
  if (ranked.length === 0) return null;
  const best = ranked[0]!;
  const current = currentId ? ranked.find((c) => c.id === currentId) : undefined;
  const pick = current && !(best.tier <= 0 && current.tier > best.tier) ? current : best;
  return { id: pick.id, x: pick.x, y: pick.y };
}

export type AutoFireMode = 'auto' | 'hold';

/**
 * Would an explosive landing at `at` catch one of ours (the shooter included) in
 * its blast? Auto-aim holds fire then, so the Bazooka doesn't blow up its friends.
 */
export function friendlyInBlast(view: WorldView, at: Vec2, radius: number): boolean {
  return view.soldiers.some(
    (s) =>
      s.alive &&
      (s.role === 'live' || s.role === 'echo') &&
      Math.hypot(s.x - at.x, s.y - at.y) <= radius,
  );
}

/** The reticle stops this far short of an auto-aim target (world units). */
export const RETICLE_SHORT_OF_TARGET = 36;

export interface AutoAimOptions {
  map: MapDef;
  tuning: Tuning;
  liveId: string;
  /** 'auto': fire whenever there's a target; 'hold': fire only while the base source fires. */
  fireMode(): AutoFireMode;
  /** Auto-aim on for this role? (settings per role; default every role.) */
  enabledFor?(roleId: SoldierView['roleId']): boolean;
  /** Can the player see this enemy? Auto-aim doesn't point out the others. */
  inSight?(id: string): boolean;
  /** The autopilot's pick, taken if it's a valid target (vehicles still come first). */
  prefer?(): string | null;
}

/**
 * Wraps an input source: with a target, aim at it (and set `aimDistance` to it); fire per
 * `fireMode`. The Grenadier's auto throw winds up to full and releases. Without a target, the
 * base input passes through unchanged.
 */
export class AutoAimInput implements InputSource {
  private target: AimTarget | null = null;
  private firingAt: { id: string; gun: SoldierView['gun'] } | null = null;
  private view: WorldView | null = null;
  private lastPos: Vec2 | null = null;
  /** Positions one view ago (target speed: the Sniper's error, rocket leading). */
  private prevSoldiers = new Map<string, Vec2>();
  private prevTicks = 1;

  constructor(
    private readonly base: InputSource,
    private readonly opts: AutoAimOptions,
  ) {}

  /** The current target (the renderer draws its marker). */
  get currentTarget(): AimTarget | null {
    return this.target;
  }

  read(soldierPos: Vec2): SoldierInput {
    const input = this.base.read(soldierPos);
    this.lastPos = soldierPos;
    const view = this.view;
    const me = view?.soldiers.find((s) => s.id === this.opts.liveId);
    if (!view || !me || !me.alive) {
      this.target = null;
      this.firingAt = null;
      return input;
    }
    // Off for this role, or the player is aiming by hand (tap-to-aim): pass through.
    if (this.opts.enabledFor?.(me.roleId) === false || this.base.manualAim?.()) {
      this.target = null;
      this.firingAt = null;
      return input;
    }
    const tuning = this.opts.tuning;
    const mortar = me.loadout?.weapon === 'mortar';
    const mounted = me.mountedGun;
    const range = mounted
      ? mounted.max
      : mortar
        ? tuning.mortar.maxRange
        : (me.maxDamageRange ?? autoAimRange(tuning, me.roleId, me.gun));
    const rockets = me.gun === 'rocket' || me.gun === 'shell';
    const kind = mortar
      ? 'mortar'
      : me.gun === 'flame' || me.roleId === 'molotov'
        ? 'fire'
        : isGun(me.gun)
          ? gunDamageKind(tuning, me.gun, me.roleId)
          : (me.gun ?? (roleDef(me.roleId).weapon === 'grenade' ? 'grenade' : 'rifle'));
    // Sandbags are laid by hand, even when the shooting is automatic.
    const byItself = this.opts.fireMode() === 'auto' && me.loadout?.weapon !== 'sandbags';
    const wantsFire = byItself || input.fire;
    const retained =
      wantsFire && this.firingAt && this.firingAt.gun === me.gun
        ? { id: this.firingAt.id, range: autoAimRetainRange(tuning, range, me.gun) }
        : undefined;
    this.target = pickTarget(
      view,
      this.opts.map,
      atGun(me),
      range,
      this.opts.prefer?.() ?? this.target?.id ?? null,
      rockets,
      (r) => damageShare(tuning, kind, r),
      mounted
        ? (target) =>
            Math.hypot(target.x - mounted.x, target.y - mounted.y) >= mounted.min &&
            (!me.arc ||
              Math.abs(
                wrapAngle(Math.atan2(target.y - mounted.y, target.x - mounted.x) - me.arc.center),
              ) <= me.arc.half)
        : mortar
          ? (target) => Math.hypot(target.x - me.x, target.y - me.y) >= tuning.mortar.minRange
          : vehicleOf(me.roleId) === 'sidecar'
            ? (target) =>
                aimWithinVehicleArc(
                  tuning,
                  me.roleId,
                  me.facing,
                  Math.atan2(target.y - me.y, target.x - me.x),
                )
            : undefined,
      retained,
      this.opts.inSight,
    );
    this.firingAt = null;
    if (!this.target) return input;
    const tgt = this.target;
    const sv = view.soldiers.find((s) => s.id === tgt.id);
    const prev = this.prevSoldiers.get(tgt.id);
    const walk = this.opts.tuning.soldier.speed / 60;
    const vel = prev
      ? { x: (tgt.x - prev.x) / this.prevTicks, y: (tgt.y - prev.y) / this.prevTicks }
      : { x: 0, y: 0 };
    const speedFrac = sv ? Math.hypot(vel.x, vel.y) / walk : 0;
    const isVehicle = sv ? isVehicleRole(sv.roleId) : view.vehicles.some((v) => v.id === tgt.id);
    // A rocket or shell is slow: lead a moving vehicle so it meets it.
    const projectile =
      me.gun === 'rocket'
        ? tuning.rocket.speed
        : me.gun === 'shell'
          ? (mounted ? tuning.mountedGuns.at : shellStats(tuning, me.roleId)).speed
          : 0;
    // Bullets fly too: lead a moving soldier by `aimAssist.leadShare`.
    const bullet =
      me.gun && me.gun in tuning.bullets.speed
        ? tuning.bullets.speed[me.gun as keyof typeof tuning.bullets.speed]
        : 0;
    const share = tuning.aimAssist.leadShare;
    let aimAt: Vec2 =
      projectile > 0 && isVehicle
        ? leadPoint(me, tgt, vel, projectile / 60)
        : !isVehicle && (projectile > 0 || bullet > 0) && share > 0
          ? leadPoint(me, tgt, { x: vel.x * share, y: vel.y * share }, (projectile || bullet) / 60)
          : { x: tgt.x, y: tgt.y };
    // A sniper goes for the head; everyone else for the body.
    if (sv) {
      const spot = (me.gun === 'sniper' && headOf(tuning, sv)) || bodyOf(tuning, sv);
      aimAt = { x: aimAt.x + spot.x - sv.x, y: aimAt.y + spot.y - sv.y };
    }
    const err = autoAimError(
      this.opts.tuning,
      me.gun,
      // Vehicles aren't "people" for the Bazooka's error.
      { id: tgt.id, soldier: !!sv && !isVehicle, speedFrac },
      view.tick,
    );
    const visibility = sideVisibility(
      me,
      viewScouts(view.soldiers),
      tgt,
      sv?.visibility,
      this.opts.map.concealment,
      view.smoke,
      view.sight,
      { map: this.opts.map, tick: view.tick, fire: fireScape(view.fire) },
    );
    const concealmentError = concealmentAimError(
      tuning,
      visibility,
      `autoaim@${view.tick}:${tgt.id}:concealment`,
    );
    const aim = Math.atan2(aimAt.y - me.y, aimAt.x - me.x) + err + concealmentError;
    const aimDistance = Math.hypot(aimAt.x - me.x, aimAt.y - me.y);
    let fire = wantsFire;
    // A mounted gun takes its time to come round: no shot before it points there.
    if (
      mounted &&
      byItself &&
      Math.abs(wrapAngle(Math.atan2(aimAt.y - mounted.y, aimAt.x - mounted.x) - me.facing)) >
        MOUNTED_ON_TARGET
    )
      fire = false;
    // Never set off an explosive on our own soldiers (or ourselves).
    const weapon = roleDef(me.roleId).weapon;
    const blast = mounted
      ? mounted.kind === 'hmg'
        ? 0
        : (mounted.kind === 'at' ? tuning.mountedGuns.at : tuning.mortar).blastRadius
      : mortar
        ? tuning.mortar.blastRadius
        : weapon === 'rocket'
          ? tuning.rocket.blastRadius
          : weapon === 'shell'
            ? shellStats(tuning, me.roleId).blastRadius
            : weapon === 'grenade'
              ? tuning.grenade.blastRadius * 1.5
              : weapon === 'molotov'
                ? tuning.molotov.globTo
                : 0;
    if (fire && blast > 0 && friendlyInBlast(view, aimAt, blast + tuning.soldier.hitboxRadius)) {
      fire = false;
    }
    if (fire) this.firingAt = { id: tgt.id, gun: me.gun };
    return { ...input, aim, aimDistance, fire };
  }

  /**
   * The reticle: with a target, along the line to it, stopping just short of it, so the
   * one reticle shows who's targeted. Otherwise wherever the base source puts it.
   */
  pointerWorld(): Vec2 | null {
    const t = this.target;
    const p = this.lastPos;
    if (t && p) {
      const d = Math.hypot(t.x - p.x, t.y - p.y);
      const k = d > 0 ? Math.max(0, d - RETICLE_SHORT_OF_TARGET) / d : 0;
      return { x: p.x + (t.x - p.x) * k, y: p.y + (t.y - p.y) * k };
    }
    return this.base.pointerWorld();
  }

  observe(view: WorldView): void {
    if (this.view && this.view.tick !== view.tick) {
      this.prevSoldiers = new Map([
        ...this.view.soldiers.map((s) => [s.id, { x: s.x, y: s.y }] as const),
        ...this.view.vehicles.map((v) => [v.id, { x: v.x, y: v.y }] as const),
      ]);
      this.prevTicks = Math.max(1, view.tick - this.view.tick);
    }
    this.view = view;
    this.base.observe?.(view);
  }

  aimTarget(): Vec2 | null {
    return this.target;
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
