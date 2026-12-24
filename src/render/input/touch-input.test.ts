import { describe, expect, it } from 'vitest';
import { TWIN } from '../../content/touch';
import { DEFAULT_TUNING } from '../../content/tuning';
import type { TouchControls } from '../../ui/touch/touch-controls';
import type { WorldView } from '../../sim/view';
import { TouchInput } from './touch-input';

function fakeControls() {
  return {
    move: { x: 0, y: 0 },
    aim: null,
    tap: null as { x: number; y: number } | null,
    fireHeld: false,
    sprintHeld: false,
    interactLatch: { consume: () => false },
    setInteractVisible: () => {},
  };
}

describe('touch aiming (PHASE18, [D158])', () => {
  it('the reticle is right under the finger, at any angle and distance', () => {
    const c = fakeControls();
    // Camera: 2 world units per px, the soldier at the screen centre (200, 400).
    const input = new TouchInput(c as unknown as TouchControls, {
      tuning: DEFAULT_TUNING,
      toWorld: (x, y) => ({ x: (x - 200) * 2, y: (y - 400) * 2 }),
    });
    for (const [fx, fy] of [
      [380, 120],
      [20, 390],
      [260, 760],
    ] as const) {
      c.tap = { x: fx, y: fy };
      input.read({ x: 0, y: 0 });
      const r = input.pointerWorld()!;
      expect(r.x).toBeCloseTo((fx - 200) * 2);
      expect(r.y).toBeCloseTo((fy - 400) * 2);
    }
  });

  it('letting go brings the reticle back to its walking distance, same direction', () => {
    const c = fakeControls();
    const input = new TouchInput(c as unknown as TouchControls, {
      tuning: DEFAULT_TUNING,
      toWorld: (x, y) => ({ x: (x - 200) * 2, y: (y - 400) * 2 }),
    });
    c.tap = { x: 380, y: 400 }; // far east
    input.read({ x: 0, y: 0 });
    expect(input.pointerWorld()!.x).toBeCloseTo(360);
    c.tap = null;
    const r = input.read({ x: 0, y: 0 });
    expect(r.aim).toBeCloseTo(0);
    const p = input.pointerWorld()!;
    expect(p.x).toBeLessThan(360);
    expect(p.x).toBeGreaterThan(0);
  });
});

describe('walking while braced on touch ([D160])', () => {
  const braced = {
    soldiers: [{ id: 's', role: 'live', alive: true, loadout: { stance: 'braced' } }],
    levers: [],
  } as unknown as WorldView;
  const walk = (twin: boolean, walksOff: boolean, tilt = 1) => {
    const c = {
      ...fakeControls(),
      move: { x: tilt, y: 0 },
      throws: [],
      throwDrag: null,
      scopeLatch: { consume: () => false },
      aimTapLatch: { consume: () => false },
      setAimOnly: () => {},
      setAimFiring: () => {},
      setThrowables: () => {},
      setThrowCooldown: () => {},
      setScopeAvailable: () => {},
    };
    const input = new TouchInput(c as unknown as TouchControls, {
      tuning: DEFAULT_TUNING,
      twin,
      walksOff: () => walksOff,
    });
    input.observe(braced);
    return input.read({ x: 0, y: 0 });
  };

  it.each([true, false])(
    'auto stance and the HQ: the stick walks off (twin sticks: %s)',
    (twin) => {
      expect(walk(twin, true).move).toEqual({ x: 1, y: 0 });
    },
  );

  it('twin sticks: a real push walks off a chosen stance too', () => {
    expect(walk(true, false).move).toEqual({ x: 1, y: 0 });
  });

  it.each([true, false])('a slight tilt neither walks nor turns you (auto or HQ: %s)', (off) => {
    const input = walk(true, off, TWIN.walkOffTilt - 0.05);
    expect(input.move).toEqual({ x: 0, y: 0 });
    expect(input.aim).toBeCloseTo(-Math.PI / 2); // where it was
  });

  it('one-finger aiming: a chosen stance holds until its icon is pressed', () => {
    expect(walk(false, false).move).toEqual({ x: 0, y: 0 });
  });
});
