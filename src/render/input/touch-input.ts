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
/** (aim test) Drag aim goes no further than this (world units; the camera caps the view). */
const MAX_DRAG_AIM_DISTANCE = 3000;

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
      /** How far the giant stick's edge aims (world units; the scene's `aimReach`). */
      aimReach?: () => number | null;
      /** (aim test) World units per client px right now (drag aim). */
      pxToWorld?: () => number;
    },
  ) {}

  /** The aim stick, or (tap mode) the finger, lifted by the offset, on the giant aim stick; length ≤ 1. */
  aimStick(): Vec2 | null {
    const c = this.controls;
    // Stick mode: the aim stick itself (full tilt looks as far as the soldier can).
    const a = c.aim;
    if (a) return Math.hypot(a.x, a.y) > 0.2 ? { x: a.x, y: a.y } : null;
    const at = c.tapAim;
    if (!at || c.dragAim) return null;
    const vp = this.opts.viewport?.();
    if (!vp || vp.r <= 0) return null;
    const v = { x: (at.x - vp.x) / vp.r, y: (at.y - vp.y) / vp.r };
    const len = Math.hypot(v.x, v.y);
    return len > 1 ? { x: v.x / len, y: v.y / len } : v;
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
    // (PHASE18) Aiming by finger ([D158]): the whole screen is one giant aim stick. The aim is
    // the soldier + the finger's stick vector × the reach (never read through the camera), and
    // the camera settles so the reticle sits where you point (a little above the finger,
    // `input.touchAimOffset`). Holding near the edge looks further.
    // (aim test) Drag aim: the reticle moves by the finger's movement, never sits under it.
    const dragging = c.dragAim && c.tap !== null;
    const stick = this.aimStick();
    // (PHASE18) Letting go: the reticle comes back to its walking distance (same direction), so
    // the camera comes back to you. (Drag aim keeps it where you left it.)
    if (this.aiming && !c.tap && !c.dragAim) this.aimDistance = DEFAULT_AIM_DISTANCE;
    this.aiming = c.tap !== null;
    if (dragging) {
      // Start from wherever the reticle was drawn (auto-aim's, if it had one).
      if (c.dragStart) {
        const w = c.dragStart;
        this.aim = Math.atan2(w.y - soldierPos.y, w.x - soldierPos.x);
        this.aimDistance = Math.max(30, Math.hypot(w.x - soldierPos.x, w.y - soldierPos.y));
        c.dragStart = null;
      }
      const d = c.takeDrag();
      const k = this.opts.pxToWorld?.() ?? 1;
      const ax = Math.cos(this.aim) * this.aimDistance + d.x * k;
      const ay = Math.sin(this.aim) * this.aimDistance + d.y * k;
      const len = Math.hypot(ax, ay);
      if (len > 1e-6) this.aim = Math.atan2(ay, ax);
      this.aimDistance = Math.min(MAX_DRAG_AIM_DISTANCE, Math.max(30, len));
    } else if (stick) {
      // The giant stick (tap mode) or the aim stick: full tilt is the soldier's whole look
      // reach (a Sniper sees far); a Grenadier's aim stick, the throw range.
      const len = Math.hypot(stick.x, stick.y);
      if (len > 1e-6) this.aim = Math.atan2(stick.y, stick.x);
      const reach =
        a && this.weaponKind() === 'grenade'
          ? this.opts.tuning.grenade.maxRange
          : (this.opts.aimReach?.() ?? CAMERA.minReach);
      this.aimDistance = Math.max(a ? 60 : 30, len * reach);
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
