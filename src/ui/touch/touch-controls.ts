/**
 * (07-b) On-screen touch controls ([D41]): a floating movement stick on the left half, a floating
 * aim stick on the right half (when auto-aim is off), an interact button (only near a lever), and
 * a settings button. (PHASE18, [D158]) Tap mode, the default: touching on or near the reticle
 * grabs it (drag to aim); a touch anywhere else is the move stick; another finger fires while
 * held. No fire button. DOM only; `TouchInput` (src/render/input) turns its state into
 * a `SoldierInput` per tick.
 */
import { str } from '../../content/strings';
import type { Vec2 } from '../../sim/core/vec';
import { PressLatch } from '../../render/input/input-math';
import type { GearIcon } from '../../content/gear-icons';
import { el, injectStyle } from '../dom';
import { gearIcon } from '../gear-icon';
import { knobOffset, sprintRingReached, stickVector, type StickConfig } from './stick-math';
import { TWIN } from '../../content/touch';
import { aimStickOrigin, isTap } from '../../render/input/twin-aim';

/** (#79) A throw button's drag in progress: offset (px) from where the finger came down. */
export interface ThrowDrag {
  id: string;
  drag: Vec2;
}

const STICK: StickConfig = { radius: 56, deadZone: 0.15 };
/** (PHASE17) Pushing the move stick past this × its radius sprints ([D144]). */
const SPRINT_RING = 1.45;
/** ([D244]) The aim stick is as big as the move stick with its sprint ring, for finer aiming. */
const AIM: StickConfig = { radius: Math.round(STICK.radius * SPRINT_RING), deadZone: 0.15 };
/** Where on it firing starts (px from the middle), to draw the ring where it really is. */
const FIRE_RADIUS = Math.round(AIM.radius * (AIM.deadZone + (1 - AIM.deadZone) * TWIN.fireRing));
/** (PHASE18) A touch this close to the reticle (client px) grabs it. */
const GRAB_RADIUS = 64; // TUNE

const CSS = `
.aoo-touch { position: fixed; inset: 0; z-index: 20; pointer-events: none; user-select: none;
  -webkit-user-select: none; -webkit-touch-callout: none; }
.aoo-touch[hidden] { display: none; }
.aoo-touch .zone { position: absolute; top: 0; bottom: 0; pointer-events: auto; touch-action: none; }
.aoo-touch .zone.left { left: 0; width: 50%; }
.aoo-touch .zone.right { right: 0; width: 50%; }
.aoo-touch .stick { position: absolute; width: ${STICK.radius * 2}px; height: ${STICK.radius * 2}px;
  margin: -${STICK.radius}px 0 0 -${STICK.radius}px; border-radius: 50%;
  border: 2px solid rgba(255,255,255,0.35); background: rgba(0,0,0,0.18); pointer-events: none; }
.aoo-touch .knob { position: absolute; left: 50%; top: 50%; width: 46px; height: 46px;
  margin: -23px 0 0 -23px; border-radius: 50%; background: rgba(255,255,255,0.45); }
.aoo-touch .stick.aim { width: ${AIM.radius * 2}px; height: ${AIM.radius * 2}px;
  margin: -${AIM.radius}px 0 0 -${AIM.radius}px; border-color: rgba(255,211,77,0.55); }
.aoo-touch .stick.aim .knob { background: rgba(255,211,77,0.6); }
/* (PHASE17) Tap-to-aim ([D144]): the first finger anywhere is the move stick; a second finger
   aims there (hold to fire). Pushing the stick out to its outer ring sprints. */
.aoo-touch.tap .zone.left { left: 0; width: 100%; z-index: 1; }
.aoo-touch.tap .zone.right { display: none; }
.aoo-touch.tap .sprint { display: none; }
.aoo-touch .ring { position: absolute; left: 50%; top: 50%;
  width: ${Math.round(STICK.radius * 2 * SPRINT_RING)}px; height: ${Math.round(STICK.radius * 2 * SPRINT_RING)}px;
  margin: -${Math.round(STICK.radius * SPRINT_RING)}px 0 0 -${Math.round(STICK.radius * SPRINT_RING)}px;
  border-radius: 50%; border: 2px dashed rgba(120,190,255,0.45); pointer-events: none; }
.aoo-touch .stick.sprinting .ring { border-style: solid; border-color: rgba(120,190,255,0.95);
  background: rgba(120,190,255,0.12); }
.aoo-touch .tapmark { position: absolute; width: 44px; height: 44px; margin: -22px 0 0 -22px;
  border-radius: 50%; border: 3px solid rgba(255,211,77,0.85); pointer-events: none; }
.aoo-touch .firemark { position: absolute; width: 56px; height: 56px; margin: -28px 0 0 -28px;
  border-radius: 50%; background: rgba(255,90,60,0.35); border: 2px solid rgba(255,120,90,0.9);
  pointer-events: none; }
.aoo-touch button { position: absolute; z-index: 2; pointer-events: auto; touch-action: none; border: 0;
  border-radius: 50%; font: 700 15px system-ui, sans-serif; color: #111; }
.aoo-touch .interact { right: 32px; bottom: 44px; width: 64px; height: 64px; background: rgba(120,220,140,0.85); }
/* Touch mode: the minimap moves up out of the buttons' way, and (PHASE18) shrinks and fades:
   on a phone it sits right where you aim to the side. */
body.aoo-touch-mode .aoo-minimap { bottom: auto; top: 64px; transform: scale(0.55);
  transform-origin: top right; opacity: 0.7; }
.aoo-touch .sprint { right: 32px; bottom: 124px; width: 64px; height: 64px; background: rgba(120,190,255,0.8); }
.aoo-touch .sprint.held { background: rgba(170,215,255,0.95); }
.aoo-touch.twin .sprint { display: none; }
/* (#79) Twin sticks: the aim stick's home, throw buttons above it, and the scope toggle (👁️) by
   the weapon icon. ([D244]) The home always shows, faintly, so you know where to tap; it gives way
   to the real stick, centred on the thumb. */
.aoo-touch .stick.aimhome { display: none; opacity: 0.45; }
.aoo-touch.twin:not(.scoped):not(.aiming) .stick.aimhome { display: block; }
.aoo-touch .stick.aim .firering { position: absolute; left: 50%; top: 50%;
  width: ${FIRE_RADIUS * 2}px; height: ${FIRE_RADIUS * 2}px;
  margin: -${FIRE_RADIUS}px 0 0 -${FIRE_RADIUS}px; box-sizing: border-box;
  border-radius: 50%; border: 1px solid rgba(255,211,77,0.5); pointer-events: none; }
.aoo-touch .stick.aim.firing { border-color: rgba(255,110,80,0.95); background: rgba(255,90,60,0.18); }
.aoo-touch .throw { width: 58px; height: 58px; font-size: 26px; color: #fff;
  background: rgba(0,0,0,0.35); border: 2px solid rgba(255,255,255,0.6); }
.aoo-touch .throw.cooling { opacity: 0.75; }
.aoo-touch .throw.dragging { border-color: rgba(255,211,77,0.95); }
.aoo-touch .scope { right: 70px; bottom: 14px; width: 48px; height: 48px; font-size: 24px;
  background: rgba(0,0,0,0.35); border: 2px solid rgba(255,255,255,0.6); }
.aoo-touch .scope.on { background: rgba(120,220,255,0.85); border-color: #fff; }
.aoo-touch .scope[hidden], .aoo-touch .throw[hidden] { display: none; }
.aoo-touch .gear { left: 10px; top: 64px; width: 40px; height: 40px; background: rgba(255,255,255,0.25);
  color: #fff; font-size: 20px; }
`;

interface Active {
  pointerId: number;
  origin: Vec2;
  thumb: Vec2;
  el: HTMLDivElement;
}

export class TouchControls {
  readonly root = el('div', 'aoo-touch');
  /** Movement stick output (each axis −1..1). */
  move: Vec2 = { x: 0, y: 0 };
  /** Aim stick output while touched, else null. */
  aim: Vec2 | null = null;
  /**
   * (PHASE18) Tap mode: the aiming finger (client px) while it's down, else null. The reticle
   * goes right under it.
   */
  tap: Vec2 | null = null;
  /** (PHASE18) Where the reticle is on screen (client px), for grabbing it. Set by the app. */
  reticle: (() => Vec2 | null) | null = null;
  private tapEl: HTMLDivElement | null = null;
  private tapPointer: number | null = null;
  private tapAimOn = false;
  /** (PHASE18) Fingers that fire while held (tap mode). */
  private readonly firing = new Map<number, HTMLDivElement>();
  /** The aiming finger also fires (it came down while moving, like the old tap-to-aim). */
  private tapFires = false;
  get fireHeld(): boolean {
    return this.firing.size > 0 || (this.tap !== null && this.tapFires);
  }
  /**
   * (PHASE20) Braced or deployed ([D160]): the soldier can't move, so the first finger is the
   * reticle (aiming, and firing while held) instead of the move stick.
   */
  private aimOnly = false;
  /** (07-e) Sprint button held ([D49]). */
  private sprintBtnHeld = false;
  /** (PHASE17) The move stick pushed out to its outer ring ([D144]). */
  private ringSprint = false;
  /** Sprinting: the button held, or the stick out at its ring. */
  get sprintHeld(): boolean {
    return this.sprintBtnHeld || this.ringSprint;
  }
  readonly interactLatch = new PressLatch();
  private left: Active | null = null;
  private right: Active | null = null;
  private readonly interactBtn = el('button', 'interact', str('touch.interact'));
  private readonly sprintBtn = el('button', 'sprint', str('touch.sprint'));
  private aimStickOn = true;
  /** (#79) Twin sticks: a floating aim stick bottom right, throw buttons, the scope toggle. */
  private twinOn = false;
  /** (#79) Tapped the aim stick: fire at the auto-aim target. */
  readonly aimTapLatch = new PressLatch();
  private aimDown: { ms: number; travel: number } | null = null;
  /** (#79) The aim stick sits in the outer ring (fires). Set by the input, drawn here. */
  private readonly aimHome = el('div', 'stick aim aimhome');
  private readonly throwBtns = new Map<string, HTMLButtonElement>();
  /** (#79) A throw button being dragged, else null. */
  throwDrag: ThrowDrag | null = null;
  /** Throws to make this tick: released drags (with their offset) and taps (null offset). */
  readonly throws: { id: string; drag: Vec2 | null }[] = [];
  private throwPointer: { id: number; origin: Vec2; ms: number; travel: number } | null = null;
  /** (#79) The scope toggle and scope mode (drag the field to move the reticle, tap to fire). */
  private readonly scopeBtn = el('button', 'scope', '👁️');
  readonly scopeLatch = new PressLatch();
  private scopeOn = false;
  /** Scope mode: drag since last read (client px), and taps on the field. */
  scopeDrag: Vec2 = { x: 0, y: 0 };
  readonly scopeTapLatch = new PressLatch();
  private scopePointer: { id: number; last: Vec2; ms: number; travel: number } | null = null;

  constructor(parent: HTMLElement, onSettings: () => void) {
    injectStyle('aoo-touch-css', CSS);
    const leftZone = el('div', 'zone left');
    const rightZone = el('div', 'zone right');
    const gear = el('button', 'gear', '⚙');
    gear.setAttribute('aria-label', str('touch.settings'));
    gear.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      onSettings();
    });
    this.interactBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.interactLatch.press();
    });
    this.interactBtn.hidden = true;
    this.sprintBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.sprintBtnHeld = true;
      this.sprintBtn.classList.add('held');
      this.sprintBtn.setPointerCapture?.(e.pointerId);
    });
    const stopSprint = () => {
      this.sprintBtnHeld = false;
      this.sprintBtn.classList.remove('held');
    };
    this.sprintBtn.addEventListener('pointerup', stopSprint);
    this.sprintBtn.addEventListener('pointercancel', stopSprint);
    this.bindStick(leftZone, 'left');
    this.bindStick(rightZone, 'right');
    this.scopeBtn.setAttribute('aria-label', str('touch.scope'));
    this.scopeBtn.hidden = true;
    this.scopeBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.scopeLatch.press();
    });
    this.aimHome.append(el('div', 'firering'), el('div', 'knob'));
    this.root.append(leftZone, rightZone, this.aimHome, this.interactBtn, this.sprintBtn);
    this.root.append(this.scopeBtn, gear);
    this.placeAimHome();
    window.addEventListener('resize', () => this.placeAimHome());
    this.root.hidden = true;
    // No scrolling, pinch-zoom or pull-to-refresh while the controls are up.
    this.root.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
    parent.append(this.root);
  }

  private requestedVisible = false;
  private gamepadActive = false;

  setGamepadActive(active: boolean): void {
    this.gamepadActive = active;
    this.setVisible(this.requestedVisible);
  }

  setVisible(on: boolean): void {
    this.requestedVisible = on;
    on = on && !this.gamepadActive;
    this.root.hidden = !on;
    document.body.classList.toggle('aoo-touch-mode', on);
    if (!on) this.reset();
  }

  get visible(): boolean {
    return !this.root.hidden;
  }

  /** (PHASE12-d, PHASE18) Tap mode (grab the reticle) instead of the aim stick. */
  setTapAim(on: boolean): void {
    this.tapAimOn = on;
    this.root.classList.toggle('tap', on);
    if (!on) this.endTap();
  }

  private endTap(): void {
    this.tapEl?.remove();
    this.tapEl = null;
    this.tap = null;
    this.tapPointer = null;
    this.tapFires = false;
  }

  /** (#79) Twin sticks (the default touch scheme). */
  setTwin(on: boolean): void {
    this.twinOn = on;
    this.root.classList.toggle('twin', on);
    this.resetGestures();
  }

  /** (#79) Ends every gesture and mode (a new soldier, or death). */
  resetGestures(): void {
    this.endStick('right');
    this.endScopeTouch();
    this.endThrowDrag();
    this.throws.length = 0;
    this.aimTapLatch.consume();
    this.scopeTapLatch.consume();
    this.scopeLatch.consume();
    this.setScopeMode(false);
    this.setThrowables([]);
    this.setScopeAvailable(false);
  }

  /** (#79) The aim stick's home: bottom right, clear of the weapon icon. */
  aimHomePoint(): Vec2 {
    return {
      x: window.innerWidth - TWIN.aimHomeRight,
      y: window.innerHeight - TWIN.aimHomeBottom,
    };
  }

  private placeAimHome(): void {
    const h = this.aimHomePoint();
    this.aimHome.style.left = `${h.x}px`;
    this.aimHome.style.top = `${h.y}px`;
    let i = 0;
    for (const b of this.throwBtns.values()) {
      // Stacked up the right edge above the aim stick's home.
      b.style.left = `${h.x + STICK.radius - 29 - i * 66}px`;
      b.style.top = `${h.y - AIM.radius - 63}px`;
      i++;
    }
  }

  /** (#79) One button per throwable the soldier carries (icon by id). */
  setThrowables(list: readonly { id: string; icon: GearIcon; label: string }[]): void {
    const same = list.length === this.throwBtns.size && list.every((t) => this.throwBtns.has(t.id));
    if (same) return;
    for (const b of this.throwBtns.values()) b.remove();
    this.throwBtns.clear();
    for (const t of list) {
      const b = el('button', 'throw');
      b.append(gearIcon(t.icon, 42));
      b.setAttribute('aria-label', t.label);
      this.bindThrow(b, t.id);
      this.throwBtns.set(t.id, b);
      this.root.append(b);
    }
    this.placeAimHome();
  }

  /** (#79) A throw button's cooldown, 0 (ready) … 1 (just thrown): a dial over the button. */
  setThrowCooldown(id: string, frac: number): void {
    const b = this.throwBtns.get(id);
    if (!b) return;
    b.classList.toggle('cooling', frac > 0);
    b.style.backgroundImage =
      frac > 0 ? `conic-gradient(rgba(0,0,0,0.7) ${Math.round(frac * 360)}deg, transparent 0)` : '';
  }

  private bindThrow(b: HTMLButtonElement, id: string): void {
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (this.throwPointer) return;
      b.setPointerCapture?.(e.pointerId);
      this.throwPointer = {
        id: e.pointerId,
        origin: { x: e.clientX, y: e.clientY },
        ms: performance.now(),
        travel: 0,
      };
      b.classList.add('dragging');
      this.throwDrag = { id, drag: { x: 0, y: 0 } };
    });
    b.addEventListener('pointermove', (e) => {
      const p = this.throwPointer;
      if (!p || p.id !== e.pointerId || !this.throwDrag) return;
      const drag = { x: e.clientX - p.origin.x, y: e.clientY - p.origin.y };
      p.travel = Math.max(p.travel, Math.hypot(drag.x, drag.y));
      this.throwDrag = { id, drag };
    });
    const end = (e: PointerEvent, cancel: boolean) => {
      const p = this.throwPointer;
      if (!p || p.id !== e.pointerId) return;
      const drag = this.throwDrag?.drag ?? null;
      if (!cancel) {
        const tap = isTap(p.ms, performance.now(), p.travel);
        this.throws.push({ id, drag: tap ? null : drag });
      }
      this.endThrowDrag();
    };
    b.addEventListener('pointerup', (e) => end(e, false));
    b.addEventListener('pointercancel', (e) => end(e, true));
  }

  private endThrowDrag(): void {
    for (const b of this.throwBtns.values()) b.classList.remove('dragging');
    this.throwPointer = null;
    this.throwDrag = null;
  }

  /** (#79) Show the scope toggle (Sniper, Mortar). */
  setScopeAvailable(on: boolean): void {
    if (this.scopeBtn.hidden === on) this.scopeBtn.hidden = !on;
    if (!on) this.setScopeMode(false);
  }

  /** (#79) Scope mode: no sticks; the field drags the reticle and a tap fires. */
  setScopeMode(on: boolean): void {
    if (this.scopeOn === on) return;
    this.scopeOn = on;
    this.root.classList.toggle('scoped', on);
    this.scopeBtn.classList.toggle('on', on);
    if (on) {
      this.endStick('left');
      this.endStick('right');
    } else this.endScopeTouch();
  }

  private endScopeTouch(): void {
    this.scopePointer = null;
    this.scopeDrag = { x: 0, y: 0 };
  }

  /** Scope mode: the drag since last asked (client px). */
  consumeScopeDrag(): Vec2 {
    const d = this.scopeDrag;
    this.scopeDrag = { x: 0, y: 0 };
    return d;
  }

  /** (#79) The aim stick is in its outer ring (firing): the stick turns red. */
  setAimFiring(on: boolean): void {
    this.right?.el.classList.toggle('firing', on);
  }

  /** The right-hand aim stick (off while auto-aim aims for you). */
  setAimStick(on: boolean): void {
    this.aimStickOn = on;
    if (!on && this.right) this.endStick('right');
  }

  /** (PHASE20) Braced or deployed: no move stick; the first finger aims and fires. */
  setAimOnly(on: boolean): void {
    if (this.aimOnly === on) return;
    this.aimOnly = on;
    if (on) this.endStick('left');
  }

  setInteractVisible(on: boolean): void {
    if (this.interactBtn.hidden === on) this.interactBtn.hidden = !on;
  }

  destroy(): void {
    this.root.remove();
  }

  private reset(): void {
    this.endStick('left');
    this.endStick('right');
    this.sprintBtnHeld = false;
    this.ringSprint = false;
    this.sprintBtn.classList.remove('held');
    this.endTap();
    for (const id of [...this.firing.keys()]) this.endFire(id);
  }

  private endFire(id: number): void {
    this.firing.get(id)?.remove();
    this.firing.delete(id);
  }

  /** (PHASE18) Is this touch on or near the reticle? */
  private nearReticle(x: number, y: number): Vec2 | null {
    const r = this.reticle?.() ?? null;
    if (!r) return null;
    return Math.hypot(x - r.x, y - r.y) <= GRAB_RADIUS ? r : null;
  }

  private bindStick(zone: HTMLDivElement, side: 'left' | 'right'): void {
    zone.addEventListener('pointerdown', (e) => {
      // (#79) Scope mode: any finger on the field drags the reticle; a tap fires.
      if (this.twinOn && this.scopeOn) {
        e.preventDefault();
        if (this.scopePointer) return;
        zone.setPointerCapture?.(e.pointerId);
        this.scopePointer = {
          id: e.pointerId,
          last: { x: e.clientX, y: e.clientY },
          ms: performance.now(),
          travel: 0,
        };
        return;
      }
      // (#79) Twin sticks: the right half near the corner floats the aim stick to the touch.
      if (this.twinOn && side === 'right') {
        if (this.right) return;
        const o = aimStickOrigin({ x: e.clientX, y: e.clientY }, this.aimHomePoint());
        if (!o) return;
        e.preventDefault();
        zone.setPointerCapture?.(e.pointerId);
        const stick = el('div', 'stick aim');
        stick.append(el('div', 'firering'), el('div', 'knob'));
        stick.style.left = `${o.x}px`;
        stick.style.top = `${o.y}px`;
        this.root.append(stick);
        this.right = { pointerId: e.pointerId, origin: o, thumb: o, el: stick };
        this.root.classList.add('aiming');
        this.aimDown = { ms: performance.now(), travel: 0 };
        this.update('right');
        return;
      }
      // (PHASE18) Tap mode, one zone ([D158]): on the reticle grabs it; elsewhere the first
      // finger is the move stick. While moving, a second finger aims there and fires while held
      // (on the reticle: drags it, firing); any other finger fires while held.
      if (this.tapAimOn) {
        e.preventDefault();
        zone.setPointerCapture?.(e.pointerId);
        const free = this.tapPointer === null;
        const r = free ? this.nearReticle(e.clientX, e.clientY) : null;
        const moving = this.left !== null;
        // (PHASE20) Braced: the first finger is the reticle and fires while held ([D160]).
        if (r || (free && (moving || this.aimOnly))) {
          this.tapPointer = e.pointerId;
          this.tapFires = moving || this.aimOnly;
          this.tap = { x: e.clientX, y: e.clientY };
          this.tapEl = el('div', 'tapmark');
          this.root.append(this.tapEl);
          this.placeTap();
          return;
        }
        if (this.left || this.tapPointer !== null) {
          const mark = el('div', 'firemark');
          mark.style.left = `${e.clientX}px`;
          mark.style.top = `${e.clientY}px`;
          this.root.append(mark);
          this.firing.set(e.pointerId, mark);
          return;
        }
      }
      if (side === 'right' && !this.aimStickOn && !this.twinOn) return;
      if (side === 'left' && this.aimOnly) return; // nowhere to walk
      if (this[side]) return;
      e.preventDefault();
      zone.setPointerCapture?.(e.pointerId);
      const stick = el('div', side === 'left' ? 'stick' : 'stick aim');
      if (side === 'left' && (this.tapAimOn || this.twinOn)) stick.append(el('div', 'ring'));
      stick.append(el('div', 'knob'));
      stick.style.left = `${e.clientX}px`;
      stick.style.top = `${e.clientY}px`;
      this.root.append(stick);
      const p = { x: e.clientX, y: e.clientY };
      this[side] = { pointerId: e.pointerId, origin: p, thumb: p, el: stick };
      this.update(side);
    });
    zone.addEventListener('pointermove', (e) => {
      const sp = this.scopePointer;
      if (sp && sp.id === e.pointerId) {
        const dx = e.clientX - sp.last.x;
        const dy = e.clientY - sp.last.y;
        sp.travel += Math.hypot(dx, dy);
        sp.last = { x: e.clientX, y: e.clientY };
        this.scopeDrag = { x: this.scopeDrag.x + dx, y: this.scopeDrag.y + dy };
        return;
      }
      if (this.tapPointer === e.pointerId) {
        this.tap = { x: e.clientX, y: e.clientY };
        this.placeTap();
        return;
      }
      const a = this[side];
      if (!a || a.pointerId !== e.pointerId) return;
      a.thumb = { x: e.clientX, y: e.clientY };
      if (side === 'right' && this.aimDown) {
        const t = Math.hypot(a.thumb.x - a.origin.x, a.thumb.y - a.origin.y);
        this.aimDown.travel = Math.max(this.aimDown.travel, t);
      }
      this.update(side);
    });
    const end = (e: PointerEvent) => {
      const sp = this.scopePointer;
      if (sp && sp.id === e.pointerId) {
        if (e.type === 'pointerup' && isTap(sp.ms, performance.now(), sp.travel)) {
          this.scopeTapLatch.press();
        }
        this.scopePointer = null;
        return;
      }
      if (this.tapPointer === e.pointerId) {
        this.endTap();
        return;
      }
      if (this.firing.has(e.pointerId)) {
        this.endFire(e.pointerId);
        return;
      }
      const a = this[side];
      if (a && a.pointerId === e.pointerId) {
        // (#79) A quick touch on the aim stick fires at the auto-aim target.
        if (side === 'right' && this.twinOn && this.aimDown && e.type === 'pointerup') {
          if (isTap(this.aimDown.ms, performance.now(), this.aimDown.travel)) {
            this.aimTapLatch.press();
          }
        }
        this.endStick(side);
      }
    };
    zone.addEventListener('pointerup', end);
    zone.addEventListener('pointercancel', end);
  }

  private placeTap(): void {
    if (!this.tapEl || !this.tap) return;
    this.tapEl.style.left = `${this.tap.x}px`;
    this.tapEl.style.top = `${this.tap.y}px`;
  }

  private update(side: 'left' | 'right'): void {
    const a = this[side];
    if (!a) return;
    const v = stickVector(a.origin, a.thumb, side === 'left' ? STICK : AIM);
    // (PHASE17) In tap mode the knob follows the thumb out to the sprint ring ([D144]).
    const ringOn = this.tapAimOn || this.twinOn;
    const reach =
      side === 'right' ? AIM.radius : ringOn ? STICK.radius * SPRINT_RING : STICK.radius;
    const k = knobOffset(a.origin, a.thumb, reach);
    (a.el.lastChild as HTMLElement).style.transform = `translate(${k.x}px, ${k.y}px)`;
    if (side === 'left') {
      this.move = v;
      this.ringSprint = ringOn && sprintRingReached(a.origin, a.thumb, STICK.radius * SPRINT_RING);
      a.el.classList.toggle('sprinting', this.ringSprint);
    } else this.aim = v;
  }

  private endStick(side: 'left' | 'right'): void {
    const a = this[side];
    if (a) a.el.remove();
    this[side] = null;
    if (side === 'left') {
      this.move = { x: 0, y: 0 };
      this.ringSprint = false;
    } else {
      this.aim = null;
      this.aimDown = null;
      this.root.classList.remove('aiming');
    }
  }
}
