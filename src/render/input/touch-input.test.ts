import { describe, expect, it } from 'vitest';
import { DEFAULT_TUNING } from '../../content/tuning';
import type { WorldView } from '../../sim/view';
import type { TouchControls } from '../../ui/touch/touch-controls';
import { AIM_FIRE, TouchInput } from './touch-input';

function fakeControls(lift = 0) {
  return {
    move: { x: 0, y: 0 },
    aim: null as { x: number; y: number } | null,
    tap: null as { x: number; y: number } | null,
    dragAim: false,
    // The reticle sits `lift` px above the finger (input.touchAimOffset).
    get tapAim() {
      return this.tap ? { x: this.tap.x, y: this.tap.y - lift } : null;
    },
    fireHeld: false,
    sprintHeld: false,
    interactLatch: { consume: () => false },
    setInteractVisible: () => {},
    setAimOnly: () => {},
  };
}

// A 400 × 800 phone: the giant stick is centred at (200, 400), radius 200 px.
const viewport = () => ({ x: 200, y: 400, r: 200 });
const REACH = 1000;

function make(c: ReturnType<typeof fakeControls>) {
  return new TouchInput(c as unknown as TouchControls, {
    tuning: DEFAULT_TUNING,
    viewport,
    aimReach: () => REACH,
  });
}

function withGun(input: TouchInput, gun: string | undefined, roleId = 'rifleman') {
  input.observe({
    soldiers: [{ id: 's1', role: 'live', roleId, gun, x: 0, y: 0, alive: true }],
    levers: [],
  } as unknown as WorldView);
}

describe('touch aiming: the whole screen is a giant aim stick', () => {
  it('aims along the finger, as far out as the finger is on the circle', () => {
    const c = fakeControls();
    const input = make(c);
    c.tap = { x: 300, y: 400 }; // halfway to the right edge
    input.read({ x: 10, y: 20 });
    const r = input.pointerWorld()!;
    expect(r.x).toBeCloseTo(10 + REACH / 2);
    expect(r.y).toBeCloseTo(20);
    c.tap = { x: 200, y: 100 }; // past the circle, straight up: clamped to the edge
    input.read({ x: 0, y: 0 });
    const p = input.pointerWorld()!;
    expect(p.x).toBeCloseTo(0);
    expect(p.y).toBeCloseTo(-REACH);
  });

  it('a still finger is a still aim, whatever the camera does', () => {
    const c = fakeControls();
    const input = make(c);
    c.tap = { x: 330, y: 250 };
    const first = input.read({ x: 0, y: 0 });
    for (let i = 0; i < 30; i++) {
      const r = input.read({ x: 0, y: 0 });
      expect(r.aim).toBeCloseTo(first.aim);
      expect(r.aimDistance).toBeCloseTo(first.aimDistance!);
    }
  });

  it('the reticle sits the offset above the finger', () => {
    const c = fakeControls(50);
    const input = make(c);
    c.tap = { x: 200, y: 450 }; // 50 px below the centre, lifted to the centre
    input.read({ x: 0, y: 0 });
    expect(input.read({ x: 0, y: 0 }).aimDistance).toBeLessThan(31);
  });

  it('letting go brings the reticle back to its walking distance, same direction', () => {
    const c = fakeControls();
    const input = make(c);
    c.tap = { x: 400, y: 400 }; // far east
    input.read({ x: 0, y: 0 });
    expect(input.pointerWorld()!.x).toBeCloseTo(REACH);
    c.tap = null;
    const r = input.read({ x: 0, y: 0 });
    expect(r.aim).toBeCloseTo(0);
    const p = input.pointerWorld()!;
    expect(p.x).toBeLessThan(REACH);
    expect(p.x).toBeGreaterThan(0);
  });
});

describe('aim stick firing by weapon', () => {
  const past = { x: AIM_FIRE + 0.1, y: 0 };
  const inside = { x: AIM_FIRE - 0.2, y: 0 };

  it('push weapons (rifle, shotgun, pistol) fire as soon as the stick passes the ring', () => {
    for (const gun of ['rifle', 'shotgun', 'pistol', 'mg']) {
      const c = fakeControls();
      const input = make(c);
      withGun(input, gun);
      c.aim = inside;
      expect(input.read({ x: 0, y: 0 }).fire).toBe(false);
      c.aim = past;
      expect(input.read({ x: 0, y: 0 }).fire).toBe(true);
      c.aim = null;
      expect(input.read({ x: 0, y: 0 }).fire).toBe(false);
    }
  });

  it('release weapons (sniper rifle) line up past the ring and fire on letting go, aim kept', () => {
    const c = fakeControls();
    const input = make(c);
    withGun(input, 'sniper', 'sniper');
    c.aim = { x: 0, y: -(AIM_FIRE + 0.1) };
    for (let i = 0; i < 10; i++) expect(input.read({ x: 0, y: 0 }).fire).toBe(false);
    c.aim = null;
    const shot = input.read({ x: 0, y: 0 });
    expect(shot.fire).toBe(true);
    expect(shot.aim).toBeCloseTo(-Math.PI / 2);
    let fired = 1;
    for (let i = 0; i < 20; i++) if (input.read({ x: 0, y: 0 }).fire) fired++;
    expect(fired).toBeLessThan(10); // one brief pull, not a held trigger
  });

  it('coming back inside the ring before letting go cancels the shot', () => {
    const c = fakeControls();
    const input = make(c);
    withGun(input, 'sniper', 'sniper');
    c.aim = past;
    input.read({ x: 0, y: 0 });
    c.aim = inside;
    input.read({ x: 0, y: 0 });
    c.aim = null;
    expect(input.read({ x: 0, y: 0 }).fire).toBe(false);
  });

  it('the Grenadier throws on release', () => {
    const c = fakeControls();
    const input = make(c);
    withGun(input, undefined, 'grenadier');
    c.aim = past;
    expect(input.read({ x: 0, y: 0 }).fire).toBe(false);
    c.aim = null;
    expect(input.read({ x: 0, y: 0 }).fire).toBe(true);
  });
});

describe('the aim stick looks as far as the soldier can', () => {
  it('full tilt aims at the look reach (a Sniper sees far); a grenade at its throw range', () => {
    const c = fakeControls();
    const input = make(c);
    withGun(input, 'sniper', 'sniper');
    c.aim = { x: 0, y: -1 };
    expect(input.read({ x: 0, y: 0 }).aimDistance).toBeCloseTo(REACH);
    expect(input.aimStick()).toEqual({ x: 0, y: -1 });
    withGun(input, undefined, 'grenadier');
    expect(input.read({ x: 0, y: 0 }).aimDistance).toBeCloseTo(DEFAULT_TUNING.grenade.maxRange);
  });
});
