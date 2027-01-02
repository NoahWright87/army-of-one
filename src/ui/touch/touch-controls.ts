/**
 * On-screen touch controls: the movement stick (left half) and the aim stick (right
 * half), throw buttons and the scope toggle. Each stick floats to the thumb and stays
 * where it was left; its big rings only show while it's in use. A quick tap on the move stick is
 * the stance button. Tap mode: touching on or near the reticle grabs it (drag to
 * aim); a touch anywhere else is the move stick; another finger fires while held. DOM only;
 * `TouchInput` (src/render/input) turns its state into a `SoldierInput` per tick.
 */
import { str } from '../../content/strings';
import type { Vec2 } from '../../sim/core/vec';
import { PressLatch } from '../../render/input/input-math';
import type { GearIcon } from '../../content/gear-icons';
import { el, injectStyle } from '../dom';
import { gearIcon } from '../gear-icon';
import { knobOffset, sprintRingReached, stickVector, type StickConfig } from './stick-math';
import { TWIN } from '../../content/touch';
import { dragCancels, isTap, stickRest, throwArc, throwRelease } from '../../render/input/twin-aim';

/** (#79) A throw button's drag in progress: offset (px) from where the finger came down. */
export interface ThrowDrag {
  id: string;
  drag: Vec2;
}

const STICK: StickConfig = { radius: 56, deadZone: 0.15 };
/** Pushing the move stick past this × its radius sprints. */
const SPRINT_RING = 1.45;
/** The aim stick is as big as the move stick with its sprint ring, for finer aiming. */
const AIM: StickConfig = { radius: Math.round(STICK.radius * SPRINT_RING), deadZone: 0.15 };
/** Where on it firing starts (px from the middle), to draw the ring where it really is. */
const FIRE_RADIUS = Math.round(AIM.radius * (AIM.deadZone + (1 - AIM.deadZone) * TWIN.fireRing));
/** A touch this close to the reticle (client px) grabs it. */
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
  pointer-events: none; }
/* The rings show while the stick is in use, then fade; the knob in the middle stays. */
.aoo-touch .stick > .rings { position: absolute; inset: 0; border-radius: 50%; box-sizing: border-box;
  border: 2px solid rgba(255,255,255,0.35); background: rgba(0,0,0,0.18); opacity: 0; transition: opacity .35s ease-out; }
.aoo-touch .stick.active > .rings { opacity: 1; transition: none; }
.aoo-touch .stick > .knob { opacity: .55; }
.aoo-touch .stick.active > .knob { opacity: 1; }
.aoo-touch .stick[hidden], .aoo-touch.scoped .stick { display: none; }
/* Something to do with a tap: brace on the cover in reach (blue, pulsing); settled (cyan). */
.aoo-touch .stick.cue-cover > .knob { background: #4da3ff; opacity: 1; animation: aoo-cue .7s ease-in-out infinite alternate; }
.aoo-touch .stick.cue-steady > .knob { background: #35e0ff; opacity: .8; }
@keyframes aoo-cue { from { box-shadow: 0 0 0 0 rgba(77,163,255,.7); } to { box-shadow: 0 0 0 12px rgba(77,163,255,.15); } }
.aoo-touch .knob { position: absolute; left: 50%; top: 50%; width: 46px; height: 46px;
  margin: -23px 0 0 -23px; border-radius: 50%; background: rgba(255,255,255,0.45); }
.aoo-touch .stick.aim { width: ${AIM.radius * 2}px; height: ${AIM.radius * 2}px;
  margin: -${AIM.radius}px 0 0 -${AIM.radius}px; }
.aoo-touch .stick.aim > .rings { border-color: rgba(255,211,77,0.55); }
.aoo-touch .stick.aim .knob { background: rgba(255,211,77,0.6); }
/* Tap-to-aim: the first finger anywhere is the move stick; a second finger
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
.aoo-touch .sprint { right: 32px; bottom: 124px; width: 64px; height: 64px; background: rgba(120,190,255,0.8); }
.aoo-touch .sprint.held { background: rgba(170,215,255,0.95); }
.aoo-touch.twin .sprint { display: none; }
.aoo-touch .stick.aim .firering { position: absolute; left: 50%; top: 50%;
  width: ${FIRE_RADIUS * 2}px; height: ${FIRE_RADIUS * 2}px;
  margin: -${FIRE_RADIUS}px 0 0 -${FIRE_RADIUS}px; box-sizing: border-box;
  border-radius: 50%; border: 1px solid rgba(255,211,77,0.5); pointer-events: none; }
.aoo-touch .stick.aim.firing > .rings { border-color: rgba(255,110,80,0.95); background: rgba(255,90,60,0.18); }
/* Throw buttons, along the aim stick's left edge; out of the way while it's in use. */
.aoo-touch .throw { margin: -29px 0 0 -29px; transition: opacity .15s; width: 58px; height: 58px; font-size: 26px; color: #fff;
  background: rgba(0,0,0,0.35); border: 2px solid rgba(255,255,255,0.6); }
.aoo-touch .throw.cooling { opacity: 0.75; }
.aoo-touch .throw.dragging { border-color: rgba(255,211,77,0.95); overflow: visible; }
.aoo-touch .throw.dragging::before { content: ''; position: absolute; left: 50%; top: 50%;
  width: ${TWIN.throwDragPx * 2}px; height: ${TWIN.throwDragPx * 2}px; box-sizing: border-box;
  transform: translate(-50%, -50%); border-radius: 50%; border: 2px dashed rgba(255,211,77,0.5); }
.aoo-touch .throw .thumb { position: absolute; left: 50%; top: 50%; width: 34px; height: 34px;
  margin: -17px 0 0 -17px; border-radius: 50%; background: rgba(255,211,77,0.7); display: none; }
.aoo-touch .throw.dragging:not(.cancels) .thumb { display: block; }
.aoo-touch:not(.tap):not(.twin) .ring { display: none; }
/* Scoped: the aim stick is a FIRE button, right where it was. */
.aoo-touch .scopefire { width: 104px; height: 104px; margin: -52px 0 0 -52px; display: none; color: #fff;
  font-size: 20px; letter-spacing: .06em; background: rgba(255,90,60,0.55); border: 3px solid rgba(255,150,120,0.95); }
.aoo-touch.scoped .scopefire { display: block; }
.aoo-touch .scopefire.held { background: rgba(255,90,60,0.9); }
.aoo-touch.aiming .throw, .aoo-touch.scoped .throw,
.aoo-touch:has(.throw.dragging) .throw:not(.dragging) { opacity: 0; pointer-events: none; }
/* The scope toggle, in the row of weapons ('LoadoutHud.addTool'). */
.aoo-scope { position: relative; width: 48px; height: 48px; font-size: 24px; border-radius: 50%; padding: 0; color: #111;
  background: rgba(0,0,0,0.35); border: 2px solid rgba(255,255,255,0.6); touch-action: none; }
.aoo-scope.on { background: rgba(120,220,255,0.85); border-color: #fff; }
.aoo-scope[hidden] { display: none; }
`;

interface Active {
  pointerId: number;
  origin: Vec2;
  thumb: Vec2;
  /** When it came down, and how far it has been from there: a tap or not. */
  ms: number;
  travel: number;
}

type Side = 'left' | 'right';

export class TouchControls {
  readonly root = el('div', 'aoo-touch');
  /** Movement stick output (each axis −1..1). */
  move: Vec2 = { x: 0, y: 0 };
  /** Aim stick output while touched, else null. */
  aim: Vec2 | null = null;
  /**
   * Tap mode: the aiming finger (client px) while it's down, else null. The reticle
   * goes right under it.
   */
  tap: Vec2 | null = null;
  /** Where the reticle is on screen (client px), for grabbing it. Set by the app. */
  reticle: (() => Vec2 | null) | null = null;
  private tapEl: HTMLDivElement | null = null;
  private tapPointer: number | null = null;
  private tapAimOn = false;
  /** Fingers that fire while held (tap mode). */
  private readonly firing = new Map<number, HTMLDivElement>();
  /** The aiming finger also fires (it came down while moving, like the old tap-to-aim). */
  private tapFires = false;
  get fireHeld(): boolean {
    return this.firing.size > 0 || (this.tap !== null && this.tapFires);
  }
  /** Sprint button held. */
  private sprintBtnHeld = false;
  /** The move stick pushed out to its outer ring. */
  private ringSprint = false;
  /** Sprinting: the button held, or the stick out at its ring. */
  get sprintHeld(): boolean {
    return this.sprintBtnHeld || this.ringSprint;
  }
  /** Tapped the move stick: brace, go prone, set up or stand up, whatever's on offer. */
  readonly stanceTapLatch = new PressLatch();
  private left: Active | null = null;
  private right: Active | null = null;
  private readonly sprintBtn = el('button', 'sprint', str('touch.sprint'));
  private aimStickOn = true;
  /** (#79) Twin sticks: a floating aim stick bottom right, throw buttons, the scope toggle. */
  private twinOn = false;
  /** (#79) Tapped the aim stick: fire at the auto-aim target. */
  readonly aimTapLatch = new PressLatch();
  /** The sticks themselves, always there. */
  private readonly stickEl: Record<Side, HTMLDivElement> = {
    left: el('div', 'stick move'),
    right: el('div', 'stick aim'),
  };
  /** Where each was last left (null: its home); forgotten when the phone turns. */
  private readonly leftAt: Record<Side, Vec2 | null> = { left: null, right: null };
  private wide = window.innerWidth > window.innerHeight;
  private readonly throwBtns = new Map<string, HTMLButtonElement>();
  /** (#79) A throw button being dragged, else null. */
  throwDrag: ThrowDrag | null = null;
  /** Throws to make this tick: released drags (with their offset) and taps (null offset). */
  readonly throws: { id: string; drag: Vec2 | null }[] = [];
  private throwPointer: { id: number; origin: Vec2; ms: number; travel: number } | null = null;
  /** (#79) The scope toggle and scope mode (drag the field to move the reticle). */
  readonly scopeBtn = el('button', 'aoo-scope', '👁️');
  readonly scopeLatch = new PressLatch();
  private scopeOn = false;
  private fireHome = false;
  /** Scope mode: drag since last read (client px), and taps on the field. */
  scopeDrag: Vec2 = { x: 0, y: 0 };
  readonly scopeTapLatch = new PressLatch();
  /** The FIRE button in scope mode, where the aim stick rests; the finger on it. */
  private readonly fireBtn = el('button', 'scopefire', str('touch.fire'));
  private firePointer: number | null = null;
  private readonly fireLatch = new PressLatch();
  private scopePointer: { id: number; last: Vec2; ms: number; travel: number } | null = null;

  constructor(parent: HTMLElement) {
    injectStyle('aoo-touch-css', CSS);
    const leftZone = el('div', 'zone left');
    const rightZone = el('div', 'zone right');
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
    this.scopeBtn.append(el('span', 'key', 'Z'));
    this.scopeBtn.hidden = true;
    this.scopeBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.scopeLatch.press();
    });
    for (const side of ['left', 'right'] as const) {
      const rings = el('div', 'rings');
      rings.append(el('div', side === 'left' ? 'ring' : 'firering'));
      this.stickEl[side].append(rings, el('div', 'knob'));
    }
    this.bindFire();
    this.root.append(
      leftZone,
      rightZone,
      this.stickEl.left,
      this.stickEl.right,
      this.sprintBtn,
      this.fireBtn,
    );
    this.place();
    window.addEventListener('resize', () => {
      const wide = window.innerWidth > window.innerHeight;
      if (wide !== this.wide) this.leftAt.left = this.leftAt.right = null;
      this.wide = wide;
      this.place();
    });
    this.root.hidden = true;
    // No scrolling, pinch-zoom or pull-to-refresh while the controls are up.
    this.root.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
    parent.append(this.root);
  }

  setVisible(on: boolean): void {
    this.root.hidden = !on;
    document.body.classList.toggle('aoo-touch-mode', on);
    if (on) this.place();
    else this.reset();
  }

  get visible(): boolean {
    return !this.root.hidden;
  }

  /** Tap mode (grab the reticle) instead of the aim stick. */
  setTapAim(on: boolean): void {
    this.tapAimOn = on;
    this.root.classList.toggle('tap', on);
    if (!on) this.endTap();
    this.place();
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
    this.place();
  }

  /** (#79) Ends every gesture and mode (a new soldier, or death). */
  resetGestures(): void {
    this.endStick('right');
    this.endScopeTouch();
    this.cancelThrow();
    this.aimTapLatch.consume();
    this.stanceTapLatch.consume();
    this.setStanceCue(null);
    this.scopeTapLatch.consume();
    this.scopeLatch.consume();
    this.setScopeMode(false);
    this.setThrowables([]);
    this.setScopeAvailable(false);
  }

  /** Puts the resting sticks and the throw buttons where they belong. */
  private place(): void {
    const screen = { w: window.innerWidth, h: window.innerHeight };
    this.stickEl.right.hidden = this.tapAimOn || !(this.twinOn || this.aimStickOn);
    for (const side of ['left', 'right'] as const) {
      const at = this[side]?.origin ?? stickRest(side, this.leftAt[side], screen);
      this.stickEl[side].style.left = `${at.x}px`;
      this.stickEl[side].style.top = `${at.y}px`;
    }
    const aim = stickRest('right', this.leftAt.right, screen);
    const fire = this.fireHome ? stickRest('right', null, screen) : aim;
    this.fireBtn.style.left = `${fire.x}px`;
    this.fireBtn.style.top = `${fire.y}px`;
    const arc = throwArc(aim, this.throwBtns.size, screen);
    [...this.throwBtns.values()].forEach((b, i) => {
      b.style.left = `${arc[i]!.x}px`;
      b.style.top = `${arc[i]!.y}px`;
    });
  }

  /** FIRE in its own corner (a mounted gun), not where the aim stick was last let go. */
  setFireHome(on: boolean): void {
    if (this.fireHome === on) return;
    this.fireHome = on;
    this.place();
  }

  /** What a tap on the move stick would do now, shown on its knob. */
  setStanceCue(cue: 'cover' | 'steady' | null): void {
    const c = this.stickEl.left.classList;
    c.toggle('cue-cover', cue === 'cover');
    c.toggle('cue-steady', cue === 'steady');
  }

  /** (#79) One button per throwable the soldier carries (icon by id). */
  setThrowables(list: readonly { id: string; icon: GearIcon; label: string }[]): void {
    const same = list.length === this.throwBtns.size && list.every((t) => this.throwBtns.has(t.id));
    if (same) return;
    for (const b of this.throwBtns.values()) b.remove();
    this.throwBtns.clear();
    for (const t of list) {
      const b = el('button', 'throw');
      b.append(gearIcon(t.icon, 42), el('div', 'thumb'));
      b.setAttribute('aria-label', t.label);
      this.bindThrow(b, t.id);
      this.throwBtns.set(t.id, b);
      this.root.append(b);
    }
    this.place();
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
      if (this.throwPointer || b.classList.contains('cooling')) return;
      b.setPointerCapture?.(e.pointerId);
      this.throwPointer = {
        id: e.pointerId,
        origin: { x: e.clientX, y: e.clientY },
        ms: e.timeStamp,
        travel: 0,
      };
      b.classList.add('dragging', 'cancels');
      this.throwDrag = { id, drag: { x: 0, y: 0 } };
    });
    b.addEventListener('pointermove', (e) => {
      const p = this.throwPointer;
      if (!p || p.id !== e.pointerId || !this.throwDrag) return;
      const drag = { x: e.clientX - p.origin.x, y: e.clientY - p.origin.y };
      p.travel = Math.max(p.travel, Math.hypot(drag.x, drag.y));
      this.throwDrag = { id, drag };
      b.classList.toggle('cancels', dragCancels(drag));
      const k = knobOffset({ x: 0, y: 0 }, drag, TWIN.throwDragPx);
      (b.querySelector('.thumb') as HTMLElement).style.transform = `translate(${k.x}px, ${k.y}px)`;
    });
    const end = (e: PointerEvent, cancel: boolean) => {
      const p = this.throwPointer;
      if (!p || p.id !== e.pointerId) return;
      const drag = this.throwDrag?.drag;
      if (!cancel && drag) {
        const what = throwRelease(p.ms, e.timeStamp, p.travel, drag);
        if (what !== 'cancel') this.throws.push({ id, drag: what === 'tap' ? null : drag });
      }
      this.endThrowDrag();
    };
    b.addEventListener('pointerup', (e) => end(e, false));
    b.addEventListener('pointercancel', (e) => end(e, true));
  }

  private endThrowDrag(): void {
    for (const b of this.throwBtns.values()) b.classList.remove('dragging', 'cancels');
    this.throwPointer = null;
    this.throwDrag = null;
  }

  /** Forgets a throw being aimed or about to be made (paused, a new soldier). */
  cancelThrow(): void {
    this.endThrowDrag();
    this.throws.length = 0;
  }

  /** (#79) Show the scope toggle (Sniper, Mortar, a mounted 88). */
  setScopeAvailable(on: boolean): void {
    if (this.scopeBtn.hidden === on) this.scopeBtn.hidden = !on;
    if (!on) this.setScopeMode(false);
  }

  /** Scope mode: no sticks; the field drags the reticle, the FIRE button fires. */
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

  private bindFire(): void {
    const b = this.fireBtn;
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (this.firePointer !== null) return;
      b.setPointerCapture?.(e.pointerId);
      this.firePointer = e.pointerId;
      this.fireLatch.press();
      b.classList.add('held');
    });
    const end = (e: PointerEvent) => {
      if (this.firePointer === e.pointerId) this.endScopeFire();
    };
    b.addEventListener('pointerup', end);
    b.addEventListener('pointercancel', end);
  }

  private endScopeFire(): void {
    this.firePointer = null;
    this.fireBtn.classList.remove('held');
  }

  /** The FIRE button is down, or was pressed since last asked. */
  scopeFire(): boolean {
    return this.fireLatch.consume() || this.firePointer !== null;
  }

  private endScopeTouch(): void {
    this.endScopeFire();
    this.fireLatch.consume();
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
    this.stickEl.right.classList.toggle('firing', on && this.right !== null);
  }

  /** The right-hand aim stick (off while auto-aim aims for you). */
  setAimStick(on: boolean): void {
    this.aimStickOn = on;
    if (!on && this.right) this.endStick('right');
    this.place();
  }

  destroy(): void {
    this.root.remove();
    this.scopeBtn.remove();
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

  /** Is this touch on or near the reticle? */
  private nearReticle(x: number, y: number): Vec2 | null {
    const r = this.reticle?.() ?? null;
    if (!r) return null;
    return Math.hypot(x - r.x, y - r.y) <= GRAB_RADIUS ? r : null;
  }

  private bindStick(zone: HTMLDivElement, side: Side): void {
    zone.addEventListener('pointerdown', (e) => {
      // (#79) Scope mode: any finger on the field drags the reticle.
      if (this.twinOn && this.scopeOn) {
        e.preventDefault();
        if (this.scopePointer) return;
        zone.setPointerCapture?.(e.pointerId);
        this.scopePointer = {
          id: e.pointerId,
          last: { x: e.clientX, y: e.clientY },
          ms: e.timeStamp,
          travel: 0,
        };
        return;
      }
      // Tap mode, one zone: on the reticle grabs it; elsewhere the first
      // finger is the move stick. While moving, a second finger aims there and fires while held
      // (on the reticle: drags it, firing); any other finger fires while held.
      if (this.tapAimOn) {
        e.preventDefault();
        zone.setPointerCapture?.(e.pointerId);
        const free = this.tapPointer === null;
        const r = free ? this.nearReticle(e.clientX, e.clientY) : null;
        const moving = this.left !== null;
        if (r || (free && moving)) {
          this.tapPointer = e.pointerId;
          this.tapFires = moving;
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
      if (this[side]) return;
      e.preventDefault();
      zone.setPointerCapture?.(e.pointerId);
      const p = { x: e.clientX, y: e.clientY };
      this[side] = {
        pointerId: e.pointerId,
        origin: p,
        thumb: p,
        ms: e.timeStamp,
        travel: 0,
      };
      // The stick comes to the thumb, and stays there.
      this.leftAt[side] = p;
      this.stickEl[side].classList.add('active');
      if (side === 'right') this.root.classList.add('aiming');
      this.place();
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
      a.travel = Math.max(a.travel, Math.hypot(a.thumb.x - a.origin.x, a.thumb.y - a.origin.y));
      this.update(side);
    });
    const end = (e: PointerEvent) => {
      const sp = this.scopePointer;
      if (sp && sp.id === e.pointerId) {
        if (e.type === 'pointerup' && isTap(sp.ms, e.timeStamp, sp.travel)) {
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
        // (#79) A quick tap on the aim stick fires at the auto-aim target; on the move
        // stick it's the stance button.
        if (e.type === 'pointerup' && isTap(a.ms, e.timeStamp, a.travel)) {
          if (side === 'left') this.stanceTapLatch.press();
          else if (this.twinOn) this.aimTapLatch.press();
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

  private update(side: Side): void {
    const a = this[side];
    if (!a) return;
    const v = stickVector(a.origin, a.thumb, side === 'left' ? STICK : AIM);
    // In tap mode the knob follows the thumb out to the sprint ring.
    const ringOn = this.tapAimOn || this.twinOn;
    const reach =
      side === 'right' ? AIM.radius : ringOn ? STICK.radius * SPRINT_RING : STICK.radius;
    const k = knobOffset(a.origin, a.thumb, reach);
    const stick = this.stickEl[side];
    (stick.lastChild as HTMLElement).style.transform = `translate(${k.x}px, ${k.y}px)`;
    if (side === 'left') {
      this.move = v;
      this.ringSprint = ringOn && sprintRingReached(a.origin, a.thumb, STICK.radius * SPRINT_RING);
      stick.classList.toggle('sprinting', this.ringSprint);
    } else this.aim = v;
  }

  private endStick(side: Side): void {
    const stick = this.stickEl[side];
    stick.classList.remove('active', 'sprinting', 'firing');
    (stick.lastChild as HTMLElement).style.transform = '';
    this[side] = null;
    if (side === 'left') {
      this.move = { x: 0, y: 0 };
      this.ringSprint = false;
    } else {
      this.aim = null;
      this.root.classList.remove('aiming');
    }
  }
}
