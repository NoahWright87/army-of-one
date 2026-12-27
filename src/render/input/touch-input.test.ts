import { describe, expect, it } from 'vitest';
import { TWIN } from '../../content/touch';
import { DEFAULT_TUNING } from '../../content/tuning';
import type { TouchControls } from '../../ui/touch/touch-controls';
import type { WorldView } from '../../sim/view';
import { PressLatch } from './input-math';
import { TouchInput } from './touch-input';

function fakeControls() {
  return {
    move: { x: 0, y: 0 },
    aim: null,
    tap: null as { x: number; y: number } | null,
    fireHeld: false,
    sprintHeld: false,
    stanceTapLatch: new PressLatch(),
    scopeLatch: new PressLatch(),
    scopeTapLatch: new PressLatch(),
    consumeScopeDrag: () => ({ x: 0, y: 0 }),
    setScopeAvailable: (_on: boolean) => {},
    setScopeMode: (_on: boolean) => {},
    setStanceCue: () => {},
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
  const walk = (twin: boolean, tilt = 1) => {
    const c = {
      ...fakeControls(),
      move: { x: tilt, y: 0 },
      throws: [],
      throwDrag: null,
      scopeLatch: { consume: () => false },
      aimTapLatch: { consume: () => false },
      setAimFiring: () => {},
      setThrowables: () => {},
      setThrowCooldown: () => {},
      setScopeAvailable: () => {},
    };
    const input = new TouchInput(c as unknown as TouchControls, {
      tuning: DEFAULT_TUNING,
      twin,
    });
    input.observe(braced);
    return input.read({ x: 0, y: 0 });
  };

  it.each([true, false])('a real push walks off it (twin sticks: %s)', (twin) => {
    expect(walk(twin).move).toEqual({ x: 1, y: 0 });
  });

  it.each([true, false])('a slight tilt neither walks nor turns you (twin sticks: %s)', (twin) => {
    const input = walk(twin, TWIN.walkOffTilt - 0.05);
    expect(input.move).toEqual({ x: 0, y: 0 });
    expect(input.aim).toBeCloseTo(-Math.PI / 2); // where it was
  });
});

describe('a tap on the move stick ([D260])', () => {
  const tap = (loadout: Record<string, unknown>) => {
    const cues: unknown[] = [];
    const c = { ...fakeControls(), setStanceCue: (cue: unknown) => cues.push(cue) };
    const input = new TouchInput(c as unknown as TouchControls, { tuning: DEFAULT_TUNING });
    input.observe({
      soldiers: [{ id: 's', role: 'live', alive: true, loadout }],
      levers: [],
    } as unknown as WorldView);
    c.stanceTapLatch.press();
    const first = !!input.read({ x: 0, y: 0 }).stance;
    return { first, again: !!input.read({ x: 0, y: 0 }).stance, cue: cues[0] };
  };
  const ready = { stance: 'standing', stanceEnabled: true };

  it('takes the cover in reach (the knob says so), once', () => {
    expect(tap({ ...ready, canStance: true, coverNear: true })).toEqual({
      first: true,
      again: false,
      cue: 'cover',
    });
  });

  it('stands back up', () => {
    expect(tap({ ...ready, stance: 'braced', canStance: true, coverNear: true })).toMatchObject({
      first: true,
      cue: 'steady',
    });
  });

  it('does nothing when there is nothing to do', () => {
    expect(tap({ ...ready, canStance: false, coverNear: false })).toMatchObject({
      first: false,
      cue: null,
    });
  });
});

it.each([true, false])(
  'scope drags the cursor, stops movement and tap fires (twin: %s)',
  (twin) => {
    const me = { x: 0, y: 0 };
    const c = {
      ...fakeControls(),
      move: { x: 1, y: 0 },
      throws: [],
      setThrowables: () => {},
      setThrowCooldown: () => {},
    };
    const input = new TouchInput(c as unknown as TouchControls, { tuning: DEFAULT_TUNING, twin });
    input.observe({
      soldiers: [
        {
          id: 's',
          role: 'live',
          alive: true,
          roleId: 'sniper',
          gun: 'sniper',
          loadout: { stance: 'standing', weapon: 'sniper' },
        },
      ],
    } as unknown as WorldView);
    c.scopeLatch.press();
    expect(input.read(me)).toMatchObject({ move: me, stance: true, fire: false });
    const before = input.pointerWorld()!;
    c.consumeScopeDrag = () => ({ x: 15, y: 0 });
    c.scopeTapLatch.press();
    expect(input.read(me)).toMatchObject({ move: me, fire: true });
    expect(input.pointerWorld()!.x - before.x).toBeCloseTo(15);
    expect(input.read(me).fire).toBe(false);
  },
);
