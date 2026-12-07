/**
 * (07-b) Touch input source ([D41]): reads the on-screen sticks and buttons (`TouchControls`).
 * - Move: the left stick.
 * - Aim: the right stick's direction; pushed past `AIM_FIRE` it fires, at once or on release
 *   by weapon (`FIRE_MODES`), and its length sets the throw distance for the Grenadier. Without
 *   the aim stick, the soldier keeps the last aim, or faces the way it moves.
 * - (PHASE18) Tap mode: the finger on the reticle aims (auto-aim yields while it's held); the
 *   whole screen is one giant aim stick (`stickLookView`), so a still finger is a still aim.
 *   Another finger fires.
 * - Fire: another finger (tap mode), or the pushed aim stick. Interact: the interact button, shown only
 *   while a lever is in reach.
 * Usually wrapped in `AutoAimInput`, which overrides the aim when it has a target.
 */
import { CAMERA } from '../../content/camera';
import { FIRE_MODES, RELEASE_FIRE_TICKS, type WeaponKind } from '../../content/fire-modes';
import { roleDef } from '../../content/roles';
import type { Tuning } from '../../content/tuning';
import type { Vec2 } from '../../sim/core/vec';
import type { SoldierInput } from '../../sim/entities/soldier';
import type { WorldView } from '../../sim/view';
import type { TouchControls } from '../../ui/touch/touch-controls';
import type { InputSource } from './input-source';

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
  /** (PHASE20) Settled into a stance last view (so a new one turns the reticle across cover). */
  private wasSteady = false;
  /** The aim stick was past its fire ring last read (a release fires an aimed shot). */
  private armed = false;
  /** Ticks left of a fire-on-release shot. */
  private releaseTicks = 0;

  constructor(
    private readonly controls: TouchControls,
    private readonly opts: {
      tuning: Tuning;
      /**
       * The giant aim stick (client px): its centre (the view's) and radius (half the view's
       * shorter side).
       */
      viewport?: () => { x: number; y: number; r: number } | null;
      /** Tap aim: the world point a finger at `v` aims at (the scene's `fingerAimWorld`). */
      fingerAim?: (pos: Vec2, v: Vec2) => Vec2 | null;
      /** How far the giant stick's edge aims (world units; the scene's `aimReach`). */
      aimReach?: () => number | null;
    },
  ) {}

  /** Stick mode: the aim stick (full tilt looks as far as the soldier can); length ≤ 1. */
  aimStick(): Vec2 | null {
    const a = this.controls.aim;
    return a && Math.hypot(a.x, a.y) > 0.2 ? { x: a.x, y: a.y } : null;
  }

  /**
   * Tap aim: the finger, lifted by the offset, from the screen centre in short half-screens
   * (the giant aim stick; not clamped, so the camera can keep the reticle right there).
   */
  aimFinger(): Vec2 | null {
    const at = this.controls.tapAim;
    if (!at) return null;
    const vp = this.opts.viewport?.();
    if (!vp || vp.r <= 0) return null;
    return { x: (at.x - vp.x) / vp.r, y: (at.y - vp.y) / vp.r };
  }

  /** (PHASE12-d) Aiming by hand (a finger on the field): auto-aim yields. */
  manualAim(): boolean {
    // A finger on the reticle, or a thumb on the aim stick.
    return this.controls.tap !== null || this.controls.aim !== null;
  }

  read(soldierPos: Vec2): SoldierInput {
    const c = this.controls;
    this.lastPos = soldierPos;
    const a = c.aim;
    const aLen = a ? Math.hypot(a.x, a.y) : 0;
    // (PHASE18) Aiming by finger ([D158]): the whole screen is one giant aim stick. How far
    // out it aims is the finger's place on it × the reach (never read through the camera), and
    // the camera goes wherever keeps the reticle right above the finger
    // (`input.touchAimOffset`, `fingerLookView`). Holding near the edge looks further.
    const finger = this.aimFinger();
    const stick = finger ? null : this.aimStick();
    // (PHASE18) Letting go: the reticle comes back to its walking distance (same direction), so
    // the camera comes back to you.
    if (this.aiming && !c.tap) this.aimDistance = DEFAULT_AIM_DISTANCE;
    this.aiming = c.tap !== null;
    const at = finger ? this.opts.fingerAim?.(soldierPos, finger) : null;
    if (at) {
      this.aim = Math.atan2(at.y - soldierPos.y, at.x - soldierPos.x);
      this.aimDistance = Math.max(30, Math.hypot(at.x - soldierPos.x, at.y - soldierPos.y));
    } else if (finger) {
      // No scene to ask (tests, the first frame): the giant stick alone.
      const len = Math.hypot(finger.x, finger.y);
      if (len > 1e-6) this.aim = Math.atan2(finger.y, finger.x);
      const reach = this.opts.aimReach?.() ?? CAMERA.minReach;
      this.aimDistance = Math.max(30, Math.min(1, len) * reach);
    } else if (stick) {
      // The aim stick: full tilt is the soldier's whole look reach (a Sniper sees far); a
      // Grenadier's, the throw range.
      const len = Math.hypot(stick.x, stick.y);
      if (len > 1e-6) this.aim = Math.atan2(stick.y, stick.x);
      const reach =
        this.weaponKind() === 'grenade'
          ? this.opts.tuning.grenade.maxRange
          : (this.opts.aimReach?.() ?? CAMERA.minReach);
      this.aimDistance = Math.max(60, len * reach);
    } else if (Math.hypot(c.move.x, c.move.y) > 0.3) {
      this.aim = Math.atan2(c.move.y, c.move.x);
      this.aimDistance = DEFAULT_AIM_DISTANCE;
    }
    this.updateInteract(soldierPos);
    // (PHASE20) Braced or deployed, a soldier doesn't walk ([D160]).
    const still = this.holdsStill();
    return {
      move: still ? { x: 0, y: 0 } : { x: c.move.x, y: c.move.y },
      aim: this.aim,
      aimDistance: this.aimDistance,
      fire: c.fireHeld || this.stickFire(a !== null, aLen),
      interact: c.interactLatch.consume(),
      ...(c.sprintHeld ? { sprint: true } : {}),
    };
  }

  /**
   * The aim stick's trigger: 'push' weapons fire while it's past `AIM_FIRE`; 'release' weapons
   * fire when you let go past it (back inside the ring first cancels).
   */
  private stickFire(held: boolean, aLen: number): boolean {
    const past = held && aLen >= AIM_FIRE;
    if (FIRE_MODES[this.weaponKind()] === 'push') {
      this.armed = false;
      this.releaseTicks = 0;
      return past;
    }
    if (!held && this.armed) this.releaseTicks = RELEASE_FIRE_TICKS;
    this.armed = past;
    if (this.releaseTicks <= 0) return false;
    this.releaseTicks--;
    return true;
  }

  /** The live soldier's weapon right now (a Sniper's pistol or rifle). */
  private weaponKind(): WeaponKind {
    const me = this.liveSoldier();
    if (!me) return 'rifle';
    if (me.gun) return me.gun;
    return me.roleId && roleDef(me.roleId).weapon === 'grenade' ? 'grenade' : 'rifle';
  }

  /** The reticle sits along the aim, at the aim distance. */
  pointerWorld(): Vec2 | null {
    if (!this.lastPos) return null;
    return {
      x: this.lastPos.x + Math.cos(this.aim) * this.aimDistance,
      y: this.lastPos.y + Math.sin(this.aim) * this.aimDistance,
    };
  }

  observe(view: WorldView): void {
    this.view = view;
    const live = this.liveSoldier();
    this.controls.setAimOnly(this.holdsStill());
    // (PHASE20) Just braced on cover: the reticle swings across it, where you'd be shooting.
    const steady = !!live?.steady;
    if (steady && !this.wasSteady && live?.braceAim !== undefined) {
      this.aim = live.braceAim;
      this.aimDistance = DEFAULT_AIM_DISTANCE;
    }
    this.wasSteady = steady;
  }

  /** Braced on cover or deployed (settling too): no walking. */
  private holdsStill(): boolean {
    const st = this.liveSoldier()?.loadout?.stance;
    return st === 'braced' || st === 'deployed';
  }

  private liveSoldier() {
    return this.view?.soldiers.find((s) => s.role === 'live');
  }

  destroy(): void {
    this.controls.setInteractVisible(false);
  }

  private updateInteract(p: Vec2): void {
    const view = this.view;
    const reach = this.opts.tuning.interact.reach;
    const near = !!view?.levers.some((l) => Math.hypot(l.x - p.x, l.y - p.y) <= reach);
    this.controls.setInteractVisible(near);
  }
}
