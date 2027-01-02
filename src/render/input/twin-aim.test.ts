import { describe, expect, it } from 'vitest';
import type { SoldierView } from '../../sim/view';
import { DEFAULT_TUNING } from '../../content/tuning';
import { TWIN } from '../../content/touch';
import { PressLatch } from './input-math';
import type { TouchControls } from '../../ui/touch/touch-controls';
import type { WorldView } from '../../sim/view';
import { TouchInput } from './touch-input';
import {
  aimRing,
  burstTicks,
  dragCancels,
  dragReticle,
  lobReticle,
  isTap,
  scopeCone,
  scopeConeAngle,
  scopeDragGain,
  scopeDimQuads,
  SprintFireOrder,
  stickRest,
  tapThrowOffset,
  throwArc,
  throwOffset,
  throwRelease,
} from './twin-aim';

describe('twin-stick rules (#79)', () => {
  it('inner ring aims, outer ring fires', () => {
    expect(aimRing(0.05)).toBe('none');
    expect(aimRing(0.5)).toBe('inner');
    expect(aimRing(TWIN.fireRing)).toBe('outer');
  });

  it('taps are quick and short', () => {
    expect(isTap(0, 100, 3)).toBe(true);
    expect(isTap(0, 600, 3)).toBe(false);
    expect(isTap(0, 100, 60)).toBe(false);
  });

  it('a stick rests where it was left, its home until then, always on screen', () => {
    const phone = { w: 750, h: 342 };
    expect(stickRest('right', null, phone)).toEqual({
      x: 750 - TWIN.home.landscape.aim.x,
      y: 342 - TWIN.home.landscape.aim.y,
    });
    expect(stickRest('left', null, phone).x).toBe(TWIN.home.landscape.move.x);
    expect(stickRest('left', { x: 200, y: 90 }, phone)).toEqual({ x: 200, y: 90 });
    const edge = stickRest('right', { x: 749, y: 341 }, phone);
    expect(edge).toEqual({ x: 750 - TWIN.stickEdgePx, y: 342 - TWIN.stickEdgePx });
  });

  it('throw buttons: left of the stick, apart, with room for a full drag every way', () => {
    for (const screen of [
      { w: 750, h: 342 },
      { w: 390, h: 664 },
      { w: 320, h: 568 },
    ]) {
      for (const at of [
        stickRest('right', null, screen),
        { x: screen.w - 34, y: screen.h - 34 },
        { x: screen.w - 34, y: 34 },
        { x: screen.w / 2, y: screen.h / 2 },
      ]) {
        const arc = throwArc(at, 2, screen);
        for (const p of arc) {
          expect(p.x).toBeGreaterThanOrEqual(TWIN.throwDragPx - 0.01);
          expect(p.x).toBeLessThanOrEqual(screen.w - TWIN.throwDragPx + 0.01);
          expect(p.y).toBeGreaterThanOrEqual(TWIN.throwDragPx - 0.01);
          expect(p.y).toBeLessThanOrEqual(screen.h - TWIN.throwDragPx + 0.01);
        }
        const [a, b] = arc;
        expect(Math.hypot(a!.x - b!.x, a!.y - b!.y)).toBeGreaterThan(58); // a button's width
      }
    }
    const home = stickRest('right', null, { w: 750, h: 342 });
    expect(throwArc(home, 1, { w: 750, h: 342 })[0]!.x).toBeLessThan(home.x - 60);
  });

  it('letting go of a throw: quick tap, throw, or back at the start to cancel', () => {
    expect(throwRelease(0, 100, 3, { x: 2, y: 2 })).toBe('tap');
    expect(throwRelease(0, 900, 60, { x: 0, y: -60 })).toBe('throw');
    expect(throwRelease(0, 100, 60, { x: 0, y: -60 })).toBe('throw'); // a flick
    expect(throwRelease(0, 900, 60, { x: 3, y: 3 })).toBe('cancel'); // out and back
    expect(throwRelease(0, 900, 0, { x: 0, y: 0 })).toBe('cancel'); // held, never aimed
    expect(dragCancels({ x: TWIN.throwCancelPx, y: 0 })).toBe(false);
  });

  it('a burst holds the trigger for one shot now and one per cooldown', () => {
    expect(burstTicks(1, 0.1)).toBe(1);
    expect(burstTicks(3, 0.1)).toBe(13);
    expect(burstTicks(5, 0.07)).toBe(Math.ceil(4 * 0.07 * 60) + 1);
  });

  it('sprint and fire: the most recent wins, in both orders', () => {
    const o = new SprintFireOrder();
    expect(o.resolve(true, false)).toEqual({ sprint: true, fire: false });
    expect(o.resolve(true, true)).toEqual({ sprint: false, fire: true }); // fire after sprint
    o.reset();
    expect(o.resolve(false, true)).toEqual({ sprint: false, fire: true });
    expect(o.resolve(true, true)).toEqual({ sprint: true, fire: false }); // sprint after fire
    expect(o.resolve(true, false)).toEqual({ sprint: true, fire: false });
  });

  it("a thumb's length of drag is the whole range, and no further", () => {
    expect(throwOffset({ x: 1000, y: 0 }, 300)).toEqual({ x: 300, y: 0 });
    expect(throwOffset({ x: TWIN.throwDragPx, y: 0 }, 300)).toEqual({ x: 300, y: 0 });
    expect(throwOffset({ x: TWIN.throwDragPx / 2, y: 0 }, 300)).toEqual({ x: 150, y: 0 });
  });

  it('tap-to-throw: the target in range, else the last throw, else nothing', () => {
    const me = { x: 0, y: 0 };
    expect(tapThrowOffset(me, { x: 100, y: 0 }, null, 300)).toEqual({ x: 100, y: 0 });
    // Out of range or hidden: again along the last throw.
    expect(tapThrowOffset(me, { x: 900, y: 0 }, { x: 0, y: -200 }, 300)).toEqual({
      x: 0,
      y: -200,
    });
    expect(tapThrowOffset(me, null, { x: 0, y: -200 }, 300)).toEqual({ x: 0, y: -200 });
    expect(tapThrowOffset(me, null, null, 300)).toBeNull();
    // Nothing at all: ahead, the way the soldier faces.
    const ahead = tapThrowOffset(me, null, null, 300, Math.PI / 2, 0.5)!;
    expect(ahead.x).toBeCloseTo(0);
    expect(ahead.y).toBeCloseTo(150);
  });

  it('scope drag moves the reticle and stays in range', () => {
    const me = { x: 0, y: 0 };
    expect(dragReticle({ x: 0, y: -100 }, me, { x: 10, y: -10 }, 500)).toEqual({ x: 10, y: -110 });
    const far = dragReticle({ x: 0, y: -490 }, me, { x: 0, y: -100 }, 500);
    expect(Math.hypot(far.x, far.y)).toBeCloseTo(500);
  });

  it('the scope cone narrows with distance and runs on past the circle', () => {
    const r = 120;
    expect(scopeConeAngle(1000, r)).toBeLessThan(scopeConeAngle(300, r));
    const me = { x: 0, y: 0 };
    for (const d of [300, 1000]) {
      const pts = scopeCone(me, { x: d, y: 0 }, r, 3000);
      expect(pts[0]).toEqual(me);
      // The far edge is past the circle, out to the reach, and as wide as the circle allows.
      expect(Math.max(...pts.map((p) => p.x))).toBeGreaterThan(d + r);
      const half = Math.max(...pts.map((p) => Math.abs(Math.atan2(p.y, p.x))));
      expect(half).toBeCloseTo(Math.asin(r / d));
    }
    // A wider scope sees more.
    expect(scopeConeAngle(600, 200)).toBeGreaterThan(scopeConeAngle(600, 100));
  });

  it('the dim layer: one quad per cone edge, reaching far out', () => {
    const cone = scopeCone({ x: 0, y: 0 }, { x: 300, y: 0 }, 50, 1000);
    const quads = scopeDimQuads(cone, 5000);
    expect(quads.length).toBe(cone.length);
    for (const q of quads) expect(Math.hypot(q[2]!.x, q[2]!.y)).toBeGreaterThan(4000);
  });
});

// ---- TouchInput in twin mode, with fake controls ----

function fakeControls() {
  return {
    move: { x: 0, y: 0 },
    aim: null as { x: number; y: number } | null,
    tap: null,
    fireHeld: false,
    sprintHeld: false,
    stanceTapLatch: new PressLatch(),
    aimTapLatch: new PressLatch(),
    scopeLatch: new PressLatch(),
    scopeTapLatch: new PressLatch(),
    fireDown: false,
    scopeFire() {
      return this.fireDown;
    },
    throws: [] as { id: string; drag: { x: number; y: number } | null }[],
    throwDrag: null as { id: string; drag: { x: number; y: number } } | null,
    scopeMode: false,
    scopeDrag: { x: 0, y: 0 },
    consumeScopeDrag() {
      const d = this.scopeDrag;
      this.scopeDrag = { x: 0, y: 0 };
      return d;
    },
    setScopeMode(on: boolean) {
      this.scopeMode = on;
    },
    setAimFiring: () => {},
    setStanceCue: () => {},
    setFireHome: (_on: boolean) => {},
    setThrowables: () => {},
    setThrowCooldown: () => {},
    scopeAvailable: false,
    setScopeAvailable(on: boolean) {
      this.scopeAvailable = on;
    },
    resetGestures: () => {},
  };
}

function viewOf(roleId: string, loadout: Record<string, unknown> = {}): WorldView {
  return {
    soldiers: [
      {
        id: 'me',
        role: 'live',
        roleId,
        alive: true,
        x: 0,
        y: 0,
        facing: -Math.PI / 2,
        loadout: { stance: 'standing', weapon: 'rifle', canSwap: false, ...loadout },
      },
    ],
    levers: [],
  } as unknown as WorldView;
}

function twin(
  c: ReturnType<typeof fakeControls>,
  target: { x: number; y: number } | null = null,
  autoStance = false,
) {
  return new TouchInput(c as unknown as TouchControls, {
    tuning: DEFAULT_TUNING,
    toWorld: (x, y) => ({ x: x * 2, y: y * 2 }),
    twin: true,
    autoTarget: () => target,
    autoStance: () => autoStance,
  });
}

describe('TouchInput, twin sticks (#79)', () => {
  const me = { x: 0, y: 0 };

  it('inner ring aims without firing (manual aim); outer fires; letting go hands back to auto-aim', () => {
    const c = fakeControls();
    const t = twin(c);
    t.observe(viewOf('rifleman'));
    c.aim = { x: 0.5, y: 0 };
    let r = t.read(me);
    expect(r.fire).toBe(false);
    expect(r.aim).toBeCloseTo(0);
    expect(t.manualAim()).toBe(true);
    c.aim = { x: 0, y: 0.95 };
    r = t.read(me);
    expect(r.fire).toBe(true);
    expect(r.aim).toBeCloseTo(Math.PI / 2);
    c.aim = null;
    r = t.read(me);
    expect(r.fire).toBe(false);
    expect(t.manualAim()).toBe(false);
  });

  it('a tap on the aim stick fires once, leaving the aim to auto-aim', () => {
    const c = fakeControls();
    const t = twin(c);
    t.observe(viewOf('rifleman'));
    // The thumb down for the tap (dead centre) doesn't take the aim from auto-aim.
    c.aim = { x: 0.05, y: 0 };
    t.read(me);
    expect(t.manualAim()).toBe(false);
    c.aim = null;
    c.aimTapLatch.press();
    expect(t.read(me).fire).toBe(true);
    expect(t.manualAim()).toBe(false);
    expect(t.read(me).fire).toBe(false);
  });

  it('a tap with an automatic gun fires a burst (SMG 3, MG 5); quick taps add up', () => {
    const c = fakeControls();
    const t = twin(c);
    const v = viewOf('smg');
    (v.soldiers[0] as { gun?: string }).gun = 'smg';
    t.observe(v);
    const held = () => {
      let n = 0;
      for (let i = 0; i < 300; i++) if (t.read(me).fire) n++;
      return n;
    };
    c.aimTapLatch.press();
    const one = held();
    expect(one).toBe(burstTicks(3, DEFAULT_TUNING.smg.cooldownSeconds));
    expect(t.manualAim()).toBe(false);
    c.aimTapLatch.press();
    t.read(me);
    c.aimTapLatch.press(); // a second tap mid-burst
    expect(held() + 1).toBe(2 * one);
    // A rifle: one tick, one shot.
    const r = twin(c);
    r.observe(viewOf('rifleman'));
    c.aimTapLatch.press();
    expect(r.read(me).fire).toBe(true);
    expect(r.read(me).fire).toBe(false);
  });

  it('moving while firing from the outer ring: the newer of sprint and fire wins', () => {
    const c = fakeControls();
    const t = twin(c);
    t.observe(viewOf('rifleman'));
    c.move = { x: 1, y: 0 };
    c.sprintHeld = true;
    expect(t.read(me).sprint).toBe(true);
    c.aim = { x: 0.95, y: 0 };
    let r = t.read(me);
    expect(r.fire).toBe(true);
    expect(r.sprint).toBeUndefined();
    // Let go of both, then fire first and sprint after.
    c.aim = null;
    c.sprintHeld = false;
    t.read(me);
    c.aim = { x: 0.95, y: 0 };
    t.read(me);
    c.sprintHeld = true;
    r = t.read(me);
    expect(r.sprint).toBe(true);
    expect(r.fire).toBe(false);
  });

  it('throw drag aims and zooms out (no throw); release throws, clamped to range', () => {
    const c = fakeControls();
    const t = twin(c);
    t.observe(viewOf('grenadier', { weapon: 'grenade' }));
    const half = DEFAULT_TUNING.grenade.maxRange / 2;
    c.throwDrag = { id: 'grenade', drag: { x: 0, y: -TWIN.throwDragPx / 2 } };
    let r = t.read(me);
    expect(r.fire).toBe(false);
    expect(r.aimingThrow).toBe(true);
    expect(t.aimingThrow()).toBe('grenade');
    expect(r.aimDistance).toBeCloseTo(half);
    expect(t.cameraHint()).not.toBeNull();
    expect(t.pointerWorld()).toEqual({ x: 0, y: -half });
    c.throwDrag = null;
    c.throws.push({ id: 'grenade', drag: { x: 0, y: -5000 } });
    r = t.read(me);
    expect(r.fire).toBe(true);
    expect(r.aimingThrow).toBeUndefined();
    expect(r.aimDistance).toBeCloseTo(DEFAULT_TUNING.grenade.maxRange);
    expect(t.cameraHint()).toBeNull();
  });

  it('tap-to-throw: ahead at first, then at the target, then along the last throw once it is gone', () => {
    const c = fakeControls();
    let target: { x: number; y: number } | null = null;
    const t = new TouchInput(c as unknown as TouchControls, {
      tuning: DEFAULT_TUNING,
      toWorld: (x, y) => ({ x, y }),
      twin: true,
      autoTarget: () => target,
    });
    t.observe(viewOf('grenadier', { weapon: 'grenade' }));
    c.throws.push({ id: 'grenade', drag: null });
    const first = t.read(me); // no target, nothing thrown yet: straight ahead
    expect(first.fire).toBe(true);
    expect(first.aim).toBeCloseTo(-Math.PI / 2);
    target = { x: 200, y: 0 };
    c.throws.push({ id: 'grenade', drag: null });
    let r = t.read(me);
    expect(r.fire).toBe(true);
    expect(r.aim).toBeCloseTo(0);
    target = null;
    c.throws.push({ id: 'grenade', drag: null });
    r = t.read(me);
    expect(r.fire).toBe(true);
    expect(r.aimDistance).toBeCloseTo(200);
  });

  it('scope (rifle only): enter settles the soldier; no walking; drag moves, FIRE fires; exit stands', () => {
    const c = fakeControls();
    const t = twin(c);
    t.observe(viewOf('sniper', { weapon: 'pistol', canSwap: true }));
    expect(c.scopeAvailable).toBe(false); // the pistol has no scope
    t.observe(viewOf('sniper', { weapon: 'sniper', canSwap: true }));
    expect(c.scopeAvailable).toBe(true);
    c.scopeLatch.press();
    let r = t.read(me);
    expect(r.stance).toBe(true);
    expect(t.scope).toBe(true);
    expect(c.scopeMode).toBe(true);
    t.observe(viewOf('sniper', { weapon: 'sniper', stance: 'prone' }));
    c.move = { x: 1, y: 0 };
    const before = t.pointerWorld()!;
    c.scopeDrag = { x: 10, y: 0 }; // 20 world units at gain 1
    r = t.read(me);
    expect(r.move).toEqual({ x: 0, y: 0 });
    expect(r.fire).toBe(false);
    expect(t.pointerWorld()!.x).toBeCloseTo(before.x + 20 * scopeDragGain(10));
    // A tap on the field doesn't fire: lifting a finger mid-aim must not waste the shot.
    c.scopeTapLatch.press();
    expect(t.read(me).fire).toBe(false);
    // The FIRE button does, for as long as it's held, while another finger aims.
    c.fireDown = true;
    c.scopeDrag = { x: 0, y: -4 };
    const y = t.pointerWorld()!.y;
    expect(t.read(me).fire).toBe(true);
    expect(t.pointerWorld()!.y).toBeLessThan(y);
    c.fireDown = false;
    c.scopeLatch.press();
    r = t.read(me);
    expect(r.stance).toBe(true); // stand up
    expect(t.scope).toBe(false);
    expect(c.scopeMode).toBe(false);
  });

  it.each(['braced', 'prone'])(
    'settling the scoped rifle (%s) raises the scope: drags aim',
    (stance) => {
      const c = fakeControls();
      const t = twin(c);
      const standing = viewOf('sniper', { weapon: 'sniper' });
      const settled = viewOf('sniper', { weapon: 'sniper', stance });
      t.observe(standing);
      t.read(me);
      t.observe(settled);
      expect(t.scope).toBe(true);
      expect(c.scopeMode).toBe(true);
      c.move = { x: 1, y: 0 };
      c.scopeDrag = { x: 10, y: 0 };
      const before = t.pointerWorld()!;
      const r = t.read(me);
      expect(r.move).toEqual({ x: 0, y: 0 });
      expect(r.stance).toBeUndefined(); // in the stance already: don't press it off again
      expect(t.pointerWorld()!.x).toBeGreaterThan(before.x);
      // The eye stands you up, and the scope stays down until you settle again.
      c.scopeLatch.press();
      expect(t.read(me).stance).toBe(true);
      t.observe(settled);
      expect(t.scope).toBe(false);
      t.observe(standing);
      t.observe(settled);
      expect(t.scope).toBe(true);
      // The cover breaks, or he stands up: the sticks are back.
      t.observe(standing);
      expect(t.scope).toBe(false);
      expect(c.scopeMode).toBe(false);
    },
  );

  it('setting up the mortar opens its aiming mode, packing it up closes it', () => {
    const c = fakeControls();
    const t = twin(c);
    const packed = viewOf('mortar', { weapon: 'pistol' });
    t.observe(packed);
    t.read(me);
    expect(t.scope).toBe(false);
    t.observe(viewOf('mortar', { weapon: 'mortar', stance: 'deployed' }));
    expect(t.scope).toBe(true);
    expect(c.scopeMode).toBe(true);
    c.scopeLatch.press();
    expect(t.read(me).stance).toBe(true); // the eye packs up
    t.observe(packed);
    expect(t.scope).toBe(false);
  });

  it('no scope from bracing with the pistol, another class, or when stances are automatic', () => {
    const braced = (roleId: string, weapon: string, auto = false) => {
      const t = twin(fakeControls(), null, auto);
      t.observe(viewOf(roleId, { weapon }));
      t.observe(viewOf(roleId, { weapon, stance: 'braced' }));
      return t.scope;
    };
    expect(braced('sniper', 'sniper')).toBe(true);
    expect(braced('sniper', 'pistol')).toBe(false);
    expect(braced('rifleman', 'rifle')).toBe(false);
    expect(braced('sniper', 'sniper', true)).toBe(false);
  });

  it('braced facing away from the cover, the scope looks across it', () => {
    const t = twin(fakeControls());
    t.observe(viewOf('sniper', { weapon: 'sniper' }));
    t.read(me);
    const v = viewOf('sniper', { weapon: 'sniper', stance: 'braced' });
    Object.assign(v.soldiers[0]!, { braceAim: Math.PI / 2 });
    t.observe(v);
    expect(t.pointerWorld()!.y).toBeGreaterThan(50);
  });

  it('unscoped, a scoped rifle aims close by; its pistol and other guns are unchanged', () => {
    const out = (roleId: string, weapon: string) => {
      const c = fakeControls();
      const t = twin(c);
      t.observe(viewOf(roleId, { weapon }));
      c.aim = { x: 0, y: -1 };
      return t.read(me).aimDistance!;
    };
    expect(out('sniper', 'sniper')).toBeLessThanOrEqual(TWIN.unscopedReach);
    expect(out('rifleman', 'rifle')).toBeCloseTo(DEFAULT_TUNING.rifle.range);
  });

  it('a slow finger moves the scope finely, a quick one crosses the field', () => {
    const { slow, fast } = TWIN.scopeDragGain;
    expect(scopeDragGain(0.5)).toBe(slow);
    expect(scopeDragGain(40)).toBe(fast);
    expect(scopeDragGain(6)).toBeGreaterThan(slow);
    expect(scopeDragGain(6)).toBeLessThan(fast);
  });

  it('a mounted 88: aimed as usual at first; the eye looks down the barrel, with FIRE in its corner', () => {
    const c = fakeControls();
    const home: boolean[] = [];
    c.setFireHome = (on: boolean) => void home.push(on);
    const t = twin(c);
    const v = viewOf('rifleman', { stance: 'deployed', weapon: 'cannon' });
    Object.assign(v.soldiers[0]!, {
      facing: 0,
      mountedGun: { id: 'g', kind: 'at', x: 50, y: 0, min: 0, max: 2000 },
    });
    t.observe(v);
    t.read(me);
    expect(t.scope).toBe(false);
    expect(home.at(-1)).toBe(true);
    c.scopeLatch.press();
    const r = t.read(me);
    expect(t.scope).toBe(true);
    expect(r.aim).toBeCloseTo(0);
    expect(r.aimDistance).toBeGreaterThan(500);
    c.scopeLatch.press();
    const out = t.read(me);
    expect(t.scope).toBe(false);
    expect(out.stance).toBeUndefined();
  });

  it('the Mortar gets the scope toggle too; a new life starts without it', () => {
    const c = fakeControls();
    const t = twin(c);
    t.observe(viewOf('mortar', { weapon: 'pistol' }));
    c.scopeLatch.press();
    t.read(me);
    expect(t.scope).toBe(true);
    // Death/redeploy: a fresh input source, not scoped.
    expect(twin(c).scope).toBe(false);
  });
});

describe('the reticle with a mortar up', () => {
  const live = {
    facing: Math.PI / 2,
    lob: { x: 0, y: 0, min: 400, max: 1000 },
  } as unknown as SoldierView;

  it('runs into the minimum range as into a wall, and slides along it', () => {
    let at = { x: 30, y: 600 };
    const seen: number[] = [];
    for (let i = 0; i < 40; i++) {
      at = lobReticle(live, { x: at.x + 5, y: at.y - 20 });
      seen.push(Math.hypot(at.x, at.y));
    }
    expect(Math.min(...seen)).toBeCloseTo(400);
    expect(at.x).toBeGreaterThan(250);
    const headOn = lobReticle(live, { x: 0, y: 350 });
    expect(headOn.x).toBeCloseTo(0);
    expect(headOn.y).toBeCloseTo(400);
  });

  it('stays within range, and within the arc of a mounted one', () => {
    expect(lobReticle(live, { x: 0, y: 3000 }).y).toBeCloseTo(1000);
    const mounted = { ...live, arc: { center: Math.PI / 2, half: Math.PI / 4 } } as SoldierView;
    const at = lobReticle(mounted, { x: 800, y: 0 });
    expect(Math.atan2(at.y, at.x)).toBeCloseTo(Math.PI / 4);
    expect(
      lobReticle({ ...live, lob: undefined } as unknown as SoldierView, { x: 1, y: 2 }),
    ).toEqual({ x: 1, y: 2 });
  });
});
