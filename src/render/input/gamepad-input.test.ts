import { describe, expect, it } from 'vitest';
import { DEFAULT_TUNING } from '../../content/tuning';
import { IDLE_INPUT } from '../../sim/entities/soldier';
import type { WorldView } from '../../sim/view';
import { GamepadInput } from './gamepad-input';
import { PAD, stick, type GamepadControls } from './gamepad';
import { blockInputFire, type InputSource } from './input-source';

function setup() {
  const origin = { x: 0, y: 0 };
  let held: readonly number[] = [];
  let previous: readonly number[] = [];
  const pad = {
    active: true,
    move: origin,
    aim: origin,
    held: (button: number) => held.includes(button),
    pressed: (button: number) => held.includes(button) && !previous.includes(button),
    released: (button: number) => !held.includes(button) && previous.includes(button),
  };
  const fallback = { ...IDLE_INPUT, aim: Math.PI };
  const input = new GamepadInput(
    { read: () => fallback, pointerWorld: () => null, destroy() {} },
    pad as GamepadControls,
    DEFAULT_TUNING,
    'S1',
  );
  function frame(
    buttons: readonly number[],
    aim = origin,
    enabled = true,
    source: InputSource = input,
  ) {
    previous = held;
    held = buttons;
    pad.aim = aim;
    source.frame?.(enabled);
  }
  function soldier(roleId: string, weapon: string, stance = 'standing') {
    input.observe({
      soldiers: [{ id: 'S1', roleId, gun: weapon, facing: 0, loadout: { weapon, stance } }],
    } as WorldView);
  }
  return { input, pad, frame, soldier, read: () => input.read(origin), fallback };
}

describe('gamepad controls', () => {
  it('filters drift, preserves proportional movement and caps diagonal tilt', () => {
    expect(stick(0.07, -0.06)).toEqual({ x: 0, y: 0 });
    expect(stick(0.5).x).toBeGreaterThan(0);
    expect(Math.hypot(stick(1, 1).x, stick(1, 1).y)).toBeCloseTo(1);
  });

  it('latches short action presses until a tick and consumes them once', () => {
    const { frame, read, pad, fallback } = setup();
    frame([PAD.x, PAD.y, PAD.b, PAD.a, PAD.rt, PAD.up], { x: 0, y: 1 });
    frame([]);
    expect(read()).toMatchObject({
      reload: true,
      swap: true,
      stance: true,
      interact: true,
      fire: true,
      emote: 'countdown',
      aim: Math.PI / 2,
    });
    expect(read()).toMatchObject({ reload: false, fire: false, aim: Math.PI / 2 });
    expect(read().emote).toBeUndefined();
    frame([PAD.ls]);
    expect(read().sprint).toBe(true);
    pad.active = false;
    expect(read()).toBe(fallback);
  });

  it.each([
    ['grenadier', 'grenade', PAD.lb],
    ['molotov', 'molotov', PAD.rb],
  ])('aims %s while held and fires once on release', (role, weapon, button) => {
    const { input, soldier, frame, read } = setup();
    soldier(role, weapon);
    frame([button], { x: -0.75, y: 0 });
    expect(read()).toMatchObject({ fire: false, aim: Math.PI });
    expect(input.cameraHint()).not.toBeNull();
    expect(input.aimingThrow()).toBe(weapon);
    frame([]);
    expect(read()).toMatchObject({ fire: true, aim: Math.PI });
    expect(read().fire).toBe(false);
    frame([button]);
    frame([], undefined, false);
    frame([]);
    expect(read().fire).toBe(false);
  });

  it('scopes the equipped sniper rifle and exits the stance it entered', () => {
    const { input, soldier, frame, read } = setup();
    soldier('sniper', 'pistol');
    frame([PAD.rs]);
    expect(read().stance).toBe(false);
    expect(input.scope).toBe(false);
    soldier('sniper', 'sniper');
    frame([]);
    frame([PAD.rs]);
    expect(read().stance).toBe(true);
    expect(input.scope).toBe(true);
    soldier('sniper', 'sniper', 'prone');
    frame([]);
    frame([PAD.rs]);
    expect(read().stance).toBe(true);
    expect(input.scope).toBe(false);
  });
});

it('faces with movement until the right stick takes over', () => {
  const { frame, pad, read } = setup();
  pad.move = { x: -1, y: 0 };
  frame([]);
  expect(read().aim).toBeCloseTo(Math.PI);
  frame([], { x: 0, y: -1 });
  expect(read().aim).toBeCloseTo(-Math.PI / 2);
  frame([]);
  expect(read().aim).toBeCloseTo(Math.PI);
});

it('sprints after L3 is released and clears on near-neutral movement', () => {
  const { frame, pad, read } = setup();
  pad.move = { x: 1, y: 0 };
  frame([PAD.ls]);
  expect(read().sprint).toBe(true);
  frame([]);
  expect(read().sprint).toBe(true);
  pad.move = { x: 0.12, y: 0 };
  frame([]);
  expect(read().sprint).toBe(false);
  pad.move = { x: 1, y: 0 };
  frame([]);
  expect(read().sprint).toBe(false);
});

it('moves the scope cursor relative to its existing aim, and L2 moves it more slowly', () => {
  const { input, pad, soldier, frame, read } = setup();
  soldier('sniper', 'sniper');
  frame([], { x: 1, y: 0 });
  read();
  frame([PAD.rs]);
  read();
  pad.move = { x: 1, y: 0 };
  const before = input.pointerWorld()!;
  frame([], { x: 0, y: 1 });
  expect(read().move).toEqual({ x: 0, y: 0 });
  const after = input.pointerWorld()!;
  frame([PAD.lt], { x: 0, y: 1 });
  read();
  const fine = input.pointerWorld()!;
  expect(after.x).toBeGreaterThan(0);
  expect(after.y - before.y).toBeGreaterThan(fine.y - after.y);
  expect(fine.y).toBeGreaterThan(after.y);
});

it('keeps frame sampling and the throw preview through the HQ sign wrapper', () => {
  const { input, frame, soldier } = setup();
  const wrapped = blockInputFire(input, () => false);
  soldier('grenadier', 'grenade');
  frame([PAD.lb, PAD.x, PAD.b, PAD.up], { x: 1, y: 0 }, true, wrapped);
  expect(wrapped.aimingThrow?.()).toBe('grenade');
  expect(wrapped.read({ x: 0, y: 0 })).toMatchObject({
    reload: true,
    stance: true,
    emote: 'countdown',
    aim: 0,
  });
});
