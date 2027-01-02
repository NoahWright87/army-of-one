/**
 * Touch input source: reads the on-screen sticks and buttons (`TouchControls`).
 * - Move: the left stick.
 * - Aim: the right stick's direction; pushed past `AIM_FIRE` it also fires (twin-stick style),
 *   and its length sets the throw distance for the Grenadier. Without the aim stick, the soldier
 *   keeps the last aim, or faces the way it moves.
 * - Tap mode: dragging the reticle aims (auto-aim yields while it's held); another
 *   finger fires.
 * - Fire: another finger (tap mode), or the pushed aim stick. Stance: a quick tap on the move stick
 *   Switches are used by tapping their hint in the world (`InteractHint`).
 * - (#79) Twin sticks (the default): a floating aim stick bottom right (inner ring aims, outer
 *   fires, a tap fires at the auto-aim target, letting go hands back to auto-aim); throw buttons
 *   (drag to aim a throw, release to throw, back to the start to cancel; tap: at the target or
 *   along the last throw); the
 *   scope toggle (settles the soldier; settling raises it too; then dragging anywhere moves the reticle, finer when slow,
 *   and the aim stick is a FIRE button). Unscoped, a scoped rifle's stick aims close by.
 *   Sprint and fire: the one started last wins.
 * Usually wrapped in `AutoAimInput`, which overrides the aim when it has a target.
 */
import type { Tuning } from '../../content/tuning';
import type { Vec2 } from '../../sim/core/vec';
import type { SoldierInput } from '../../sim/entities/soldier';
import type { WorldView } from '../../sim/view';
import type { TouchControls } from '../../ui/touch/touch-controls';
import type { CameraHint, InputSource } from './input-source';
import { str } from '../../content/strings';
import { baseRole } from '../../content/roles';
import { gunStats, isGun } from '../../content/gun-stats';
import {
  PRECISION_ROLES,
  TAP_BURST,
  throwablesOf,
  TWIN,
  type ThrowableDef,
} from '../../content/touch';
import type { RoleId } from '../../contracts/mission';
import { gripScope, type AimWatch } from './aim-cue';
import { autoAimRange } from './auto-aim';
import {
  aimRing,
  burstTicks,
  dragCancels,
  dragReticle,
  lobReticle,
  scopeDragGain,
  SprintFireOrder,
  tapThrowOffset,
  throwCooldown,
  throwOffset,
} from './twin-aim';

/** Aim stick pushed this far (0..1) also fires. */
export const AIM_FIRE = 0.6;
/** Reticle distance when nothing else says how far (world units). */
const DEFAULT_AIM_DISTANCE = 220;

export class TouchInput implements InputSource {
  private aim = -Math.PI / 2;
  private aimDistance = DEFAULT_AIM_DISTANCE;
  private lastPos: Vec2 | null = null;
  /** A finger was aiming last read. */
  private aiming = false;
  private view: WorldView | null = null;
  /** Settled into a stance last view (so a new one turns the reticle across cover). */
  private wasSteady = false;
  /** (#79) Twin sticks: auto-aim yields this tick (the aim stick, a throw drag, the scope). */
  private manual = false;
  private readonly order = new SprintFireOrder();
  /** Last throw, as an offset from the thrower (the tap fallback). */
  private lastThrow: Vec2 | null = null;
  /** Throw drag in progress: where it would land (offset from the soldier), for the camera. */
  private throwAim: Vec2 | null = null;
  /** …what it is, and how far that one goes. */
  private throwKind: ThrowableDef['weapon'] | null = null;
  private throwRange = 0;
  private scoped = false;
  /** Settled (or settling) behind the scoped rifle or mortar last view: the scope follows. */
  private scopeSteady = false;
  /** Ticks of trigger left from tapping the aim stick (a burst). */
  private burstLeft = 0;
  private reticle: Vec2 | null = null;

  constructor(
    private readonly controls: TouchControls,
    private readonly opts: {
      tuning: Tuning;
      /** Screen (client px) → world, for tap-to-aim. */
      toWorld?: (clientX: number, clientY: number) => Vec2 | null;
      /** (#79) Twin sticks. */
      twin?: boolean;
      /** (#79) The auto-aim target, if the source is wrapped in auto-aim (tap-to-throw). */
      autoTarget?: () => Vec2 | null;
      /** Who's in sight and where they're heading: the scope's grip on them. */
      watch?: AimWatch;
      /** Stances are taken for you when you stand still, so they don't raise the scope. */
      autoStance?: () => boolean;
    },
  ) {}

  /** Aiming by hand (a finger on the field): auto-aim yields. */
  manualAim(): boolean {
    if (this.opts.twin) return this.manual;
    return this.controls.tap !== null;
  }

  /** (#79) Scope mode is on (the battle scene draws the scope's cone). */
  get scope(): boolean {
    return this.scoped;
  }

  /** (#79) Dragging a throw: the camera zooms out round the soldier to show the throw range. */
  cameraHint(): CameraHint | null {
    // A mounted mortar's reticle, far off, would end up under the FIRE button.
    const live = this.liveSoldier();
    if (this.scoped && this.reticle && live?.mountedGun && live.lob) {
      return { centre: { on: this.reticle, near: live.lob.min } };
    }
    if (this.throwKind) return { fitRange: this.throwRange * TWIN.throwViewShare };
    return null;
  }

  /** A throw is being dragged somewhere. */
  aimingThrow(): 'grenade' | 'molotov' | null {
    return this.throwAim ? this.throwKind : null;
  }

  cancelThrow(): void {
    this.controls.cancelThrow();
    this.throwAim = this.throwKind = null;
  }

  /** A quick tap on the move stick, if there's a stance to take or leave. */
  private tappedStance(): boolean {
    const tapped = this.controls.stanceTapLatch.consume();
    const lo = this.liveSoldier()?.loadout;
    return tapped && !!lo?.canStance && lo.stanceEnabled;
  }

  read(soldierPos: Vec2): SoldierInput {
    if (this.opts.twin) return this.readTwin(soldierPos);
    const c = this.controls;
    const move = this.walk();
    this.lastPos = soldierPos;
    const a = c.aim;
    const aLen = a ? Math.hypot(a.x, a.y) : 0;
    // Aiming by finger: the reticle is wherever the finger is, like a mouse
    // cursor. The camera pans and zooms toward the aim, so holding near the edge looks further.
    const under = c.tap ? (this.opts.toWorld?.(c.tap.x, c.tap.y) ?? null) : null;
    // Letting go: the reticle comes back to its walking distance (same direction), so
    // the camera comes back to you.
    if (this.aiming && !c.tap) this.aimDistance = DEFAULT_AIM_DISTANCE;
    this.aiming = c.tap !== null;
    if (under) {
      this.aim = Math.atan2(under.y - soldierPos.y, under.x - soldierPos.x);
      this.aimDistance = Math.max(30, Math.hypot(under.x - soldierPos.x, under.y - soldierPos.y));
    } else if (aLen > 0.2 && a) {
      this.aim = Math.atan2(a.y, a.x);
      this.aimDistance = Math.max(60, aLen * this.opts.tuning.grenade.maxRange);
    } else if (Math.hypot(move.x, move.y) > 0.3) {
      this.aim = Math.atan2(move.y, move.x);
      this.aimDistance = DEFAULT_AIM_DISTANCE;
    }
    this.keepLob(soldierPos, this.liveSoldier());
    return {
      move,
      aim: this.aim,
      aimDistance: this.aimDistance,
      fire: c.fireHeld || aLen >= AIM_FIRE,
      interact: false,
      ...(c.sprintHeld ? { sprint: true } : {}),
      ...(this.tappedStance() ? { stance: true } : {}),
    };
  }

  /** A mortar's aim stays where its shells can land. */
  private keepLob(me: Vec2, live: ReturnType<TouchInput['liveSoldier']>): void {
    if (!live?.lob) return;
    const at = lobReticle(live, {
      x: me.x + Math.cos(this.aim) * this.aimDistance,
      y: me.y + Math.sin(this.aim) * this.aimDistance,
    });
    this.aim = Math.atan2(at.y - me.y, at.x - me.x);
    this.aimDistance = Math.hypot(at.x - me.x, at.y - me.y);
  }

  /** (#79) The twin-stick scheme. */
  private readTwin(me: Vec2): SoldierInput {
    const c = this.controls;
    this.lastPos = me;
    const live = this.liveSoldier();
    let stance = this.tappedStance();
    // The scope toggle: settle (prone / set up) on the way in; stand on the
    // way out so the normal controls work again.
    if (c.scopeLatch.consume() && live) {
      const lo = live.loadout;
      this.scoped = !this.scoped;
      if (this.scoped) {
        if (lo?.stance === 'standing' || lo?.stance === 'sprinting') stance = true;
        this.raiseScope(live);
      } else if (
        lo &&
        !live.mountedGun &&
        (lo.stance === 'prone' || lo.stance === 'deployed' || lo.stance === 'braced')
      ) {
        stance = true;
      }
      c.setScopeMode(this.scoped);
    }
    let fire: boolean;
    let gear: 'frag' | 'molotov' | undefined;
    let aimingThrow = false;
    let move = this.walk();
    let sprint = c.sprintHeld;
    this.manual = false;
    if (this.scoped) {
      // Drag the field: the reticle moves; the FIRE button fires at it. No walking.
      this.manual = true;
      move = { x: 0, y: 0 };
      sprint = false;
      const d = c.consumeScopeDrag();
      const r = this.reticle ?? { x: me.x, y: me.y - 220 };
      const grip = gripScope(r, this.opts.watch?.marks() ?? []);
      const k = this.pxToWorld() * scopeDragGain(Math.hypot(d.x, d.y)) * (grip?.gain ?? 1);
      const by = { x: d.x * k + (grip?.drift.x ?? 0), y: d.y * k + (grip?.drift.y ?? 0) };
      this.reticle = lobReticle(live, dragReticle(r, me, by, this.scopeRange()));
      this.aim = Math.atan2(this.reticle.y - me.y, this.reticle.x - me.x);
      this.aimDistance = Math.max(30, Math.hypot(this.reticle.x - me.x, this.reticle.y - me.y));
      const tapped = c.scopeTapLatch.consume() && TWIN.scopeTapFires;
      fire = c.scopeFire() || tapped;
    } else {
      const a = c.aim;
      const len = a ? Math.hypot(a.x, a.y) : 0;
      const ring = aimRing(len);
      const reach = live ? this.stickReach(live) : 520;
      if (a && ring !== 'none') {
        this.aim = Math.atan2(a.y, a.x);
        const lob = live?.lob;
        this.aimDistance = lob
          ? lob.min + len * (lob.max - lob.min)
          : Math.max(60, len * reach * TWIN.aimReachShare);
      } else if (!a && Math.hypot(move.x, move.y) > 0.3) {
        this.aim = Math.atan2(move.y, move.x);
        this.aimDistance = DEFAULT_AIM_DISTANCE;
      }
      this.keepLob(me, live);
      // Only a push past the dead centre aims by hand: a tap keeps auto-aim's target.
      if (a && ring !== 'none') this.manual = true;
      fire = ring === 'outer';
      c.setAimFiring(fire);
      // A tap on the aim stick: one shot (automatic guns: a burst), auto-aim picks the target.
      // Another tap mid-burst adds a burst, so quick taps keep the gun going.
      if (c.aimTapLatch.consume()) this.burstLeft += this.tapBurstTicks(live?.gun);
      if (this.burstLeft > 0) {
        this.burstLeft--;
        if (!a || ring === 'none') {
          fire = true;
          this.manual = false;
        }
      }
      const thrown = this.throwing(me, live?.roleId);
      aimingThrow = !!thrown && !thrown.fire;
      if (thrown) {
        if (thrown.def.gear) gear = thrown.fire ? thrown.def.gear : undefined;
        else fire = fire || thrown.fire;
        if (thrown.offset) {
          this.manual = true;
          this.aim = Math.atan2(thrown.offset.y, thrown.offset.x);
          this.aimDistance = Math.max(30, Math.hypot(thrown.offset.x, thrown.offset.y));
        }
      }
    }
    // Sprinting and firing: the most recent wins.
    const sf = this.order.resolve(sprint, fire);
    return {
      move,
      aim: this.aim,
      aimDistance: this.aimDistance,
      fire: sf.fire,
      interact: false,
      ...(sf.sprint ? { sprint: true } : {}),
      ...(stance ? { stance: true } : {}),
      ...(gear ? { [gear]: true } : {}),
      ...(aimingThrow ? { aimingThrow } : {}),
    };
  }

  /**
   * (#79) The throw buttons this tick: a drag aims (shown, not thrown), a release or tap throws.
   * Returns the aim offset to use (drag/throw) and whether to fire.
   */
  private throwing(
    me: Vec2,
    roleId: RoleId | undefined,
  ): { def: ThrowableDef; offset: Vec2 | null; fire: boolean } | null {
    const c = this.controls;
    const next = c.throws.shift();
    const id = next?.id ?? c.throwDrag?.id;
    const def = throwablesOf(roleId).find((t) => t.id === id);
    this.throwRange = def ? this.opts.tuning[def.weapon].maxRange : 0;
    this.throwKind = null;
    if (!def) {
      this.throwAim = null;
      return null;
    }
    const max = this.throwRange;
    if (next) {
      this.throwAim = null;
      const off =
        next.drag !== null
          ? throwOffset(next.drag, max)
          : tapThrowOffset(
              me,
              this.opts.autoTarget?.() ?? null,
              this.lastThrow,
              max,
              this.liveSoldier()?.facing,
              TWIN.throwFacingShare,
            );
      if (!off) return null; // no target and nothing thrown before: nowhere to throw
      this.lastThrow = off;
      return { def, offset: off, fire: true };
    }
    if (c.throwDrag) {
      // Back where it started: nothing to show, letting go calls it off.
      this.throwAim = dragCancels(c.throwDrag.drag) ? null : throwOffset(c.throwDrag.drag, max);
      this.throwKind = def.weapon;
      return { def, offset: this.throwAim, fire: false };
    }
    this.throwAim = null;
    return null;
  }

  /** How long one tap holds the trigger for the gun in hand. */
  private tapBurstTicks(gun: string | undefined): number {
    const shots = (gun && TAP_BURST[gun as keyof typeof TAP_BURST]) || 1;
    const seconds = isGun(gun)
      ? gunStats(this.opts.tuning, gun, this.liveSoldier()?.roleId).cooldownSeconds
      : 0;
    return burstTicks(shots, seconds);
  }

  /** World units per client px at the camera's current zoom. */
  private pxToWorld(): number {
    const a = this.opts.toWorld?.(0, 0);
    const b = this.opts.toWorld?.(100, 0);
    return a && b ? Math.max(0.01, Math.hypot(b.x - a.x, b.y - a.y) / 100) : 1;
  }

  /** How far the aim stick reaches: the gun's range, but close by for a scoped rifle. */
  private stickReach(live: NonNullable<ReturnType<TouchInput['liveSoldier']>>): number {
    const range = this.gunReach(live);
    return this.hasScope(live) && !live.mountedGun ? Math.min(range, TWIN.unscopedReach) : range;
  }

  /** The Sniper's rifle (the pistol aims with the stick), an 88, and the Mortar's lob. */
  private hasScope(live: NonNullable<ReturnType<TouchInput['liveSoldier']>>): boolean {
    if (live.mountedGun) return live.mountedGun.kind !== 'hmg';
    const role = baseRole(live.roleId ?? 'rifleman');
    return (
      PRECISION_ROLES.includes(role) && (role !== 'sniper' || live.loadout?.weapon === 'sniper')
    );
  }

  /** How far the gun reaches from where the soldier is: high ground and stance count. */
  private gunReach(live: NonNullable<ReturnType<TouchInput['liveSoldier']>>): number {
    return live.maxDamageRange ?? autoAimRange(this.opts.tuning, live.roleId, live.gun);
  }

  /** How far the scope's reticle may go: the Mortar's lob, else the gun's reach (and a bit). */
  private scopeRange(): number {
    const live = this.liveSoldier();
    const t = this.opts.tuning;
    if (live?.mountedGun) return live.mountedGun.max;
    if (baseRole(live?.roleId) === 'mortar') return t.mortar.maxRange;
    return live ? this.gunReach(live) * 1.2 : 600;
  }

  /** The reticle sits along the aim, at the aim distance. */
  pointerWorld(): Vec2 | null {
    if (this.scoped && this.reticle) return this.reticle;
    if (this.throwAim && this.lastPos) {
      return { x: this.lastPos.x + this.throwAim.x, y: this.lastPos.y + this.throwAim.y };
    }
    if (!this.lastPos) return null;
    return {
      x: this.lastPos.x + Math.cos(this.aim) * this.aimDistance,
      y: this.lastPos.y + Math.sin(this.aim) * this.aimDistance,
    };
  }

  observe(view: WorldView): void {
    this.view = view;
    const live = this.liveSoldier();
    const lo = live?.loadout;
    this.controls.setStanceCue(
      !lo?.stanceEnabled || !lo.canStance
        ? null
        : this.onCover() || lo.stance === 'prone'
          ? 'steady'
          : lo.coverNear
            ? 'cover'
            : null,
    );
    if (this.opts.twin) {
      this.observeTwin(live);
      return;
    }
    // Just braced on cover: the reticle swings across it, where you'd be shooting.
    const steady = !!live?.steady;
    if (steady && !this.wasSteady && live?.braceAim !== undefined) {
      this.aim = live.braceAim;
      this.aimDistance = DEFAULT_AIM_DISTANCE;
    }
    this.wasSteady = steady;
  }

  /** (#79) Show the class's throw buttons and scope toggle; cooldowns on the buttons. */
  private observeTwin(live: ReturnType<TouchInput['liveSoldier']>): void {
    const c = this.controls;
    const role = live?.alive ? (live.roleId ?? 'rifleman') : undefined;
    // Both hands on the gun: nothing to throw, and FIRE goes to its corner.
    c.setFireHome(!!live?.mountedGun);
    const throwables = role && !live?.mountedGun ? throwablesOf(role) : [];
    c.setThrowables(throwables.map((t) => ({ id: t.id, icon: t.icon, label: str(t.labelKey) })));
    for (const t of throwables) {
      const lo = live?.loadout;
      const left = t.gear ? lo?.[t.gear] : lo?.weapon === t.weapon ? lo.cooldown : undefined;
      c.setThrowCooldown(t.id, left ? throwCooldown(left) : 0);
    }
    const precise = !!live?.alive && this.hasScope(live);
    this.scopeWithStance(live, precise);
    c.setScopeAvailable(precise);
    if (!precise && this.scoped) {
      this.scoped = false;
      c.setScopeMode(false);
    }
  }

  /** Settling (braced, prone, mortar set up) raises the scope; losing the stance lowers it. */
  private scopeWithStance(live: ReturnType<TouchInput['liveSoldier']>, precise: boolean): void {
    const st = live?.loadout?.stance;
    // An 88 is aimed without its scope until you ask for it.
    const steady =
      precise &&
      live?.mountedGun?.kind !== 'at' &&
      (st === 'braced' || st === 'prone' || st === 'deployed');
    if (steady === this.scopeSteady) return;
    this.scopeSteady = steady;
    if (steady === this.scoped || (steady && this.opts.autoStance?.())) return;
    this.scoped = steady;
    if (steady && live) this.raiseScope(live);
    this.controls.setScopeMode(steady);
  }

  /** The scope starts where you were aiming; braced and facing elsewhere, across the cover. */
  private raiseScope(live: NonNullable<ReturnType<TouchInput['liveSoldier']>>): void {
    if (live.mountedGun) {
      // Auto-aim may have turned the gun since you last aimed it yourself.
      const target = this.opts.autoTarget?.();
      const { x, y, max } = live.mountedGun;
      const d = target ? Math.hypot(target.x - x, target.y - y) : max * TWIN.scopeStartShare;
      // Still climbing on, he may face anywhere: then it's straight ahead.
      const { center, half } = live.arc ?? { center: live.facing, half: Math.PI };
      const aim = Math.cos(live.facing - center) < Math.cos(half) ? center : live.facing;
      const at = { x: x + Math.cos(aim) * d, y: y + Math.sin(aim) * d };
      this.reticle = lobReticle(live, at);
      return;
    }
    const across = live.braceAim;
    const off = across === undefined ? 0 : Math.cos(this.aim - across);
    if (across !== undefined && off <= 0) {
      this.aim = across;
      this.aimDistance = DEFAULT_AIM_DISTANCE;
    }
    this.reticle = null; // `pointerWorld` would give the last scope's
    this.reticle = this.pointerWorld();
  }

  /**
   * The move stick, as walking. Braced or deployed, only a real push counts (it lets go of the
   * cover); a slight tilt neither walks nor turns the soldier, which would drop the brace too.
   */
  private walk(): Vec2 {
    const { x, y } = this.controls.move;
    const holds = this.onCover() && Math.hypot(x, y) < TWIN.walkOffTilt;
    return holds ? { x: 0, y: 0 } : { x, y };
  }

  /** Braced on cover or deployed (settling too). */
  private onCover(): boolean {
    const st = this.liveSoldier()?.loadout?.stance;
    return st === 'braced' || st === 'deployed';
  }

  private liveSoldier() {
    return this.view?.soldiers.find((s) => s.role === 'live');
  }

  destroy(): void {
    this.controls.setStanceCue(null);
    if (this.opts.twin) this.controls.resetGestures();
  }
}
