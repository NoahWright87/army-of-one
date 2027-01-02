import { expect, it } from 'vitest';
import { MISSION_BRECOURT as MAP } from '../content/maps/brecourt';
import { BATTERY } from '../content/tuning';
import type { WorldView } from '../sim/view';
import { batteryCues } from './battery';

const view = (tick: number, wrecked: readonly number[] = []) =>
  ({
    tick,
    objectives: MAP.objectives!.map((o, i) => ({ id: o.id, destroyed: wrecked.includes(i) })),
  }) as unknown as WorldView;
const CYCLE = BATTERY.everySeconds * 60;
/** Booms over one full round of the battery, once it's under way. */
const booms = (wrecked: readonly number[] = []) =>
  Array.from({ length: CYCLE }, (_, i) => CYCLE * 2 + i).flatMap((t) =>
    batteryCues(MAP, view(t - 1, wrecked), view(t, wrecked)).filter((c) => c.type === 'sound'),
  );

it('each gun fires once a round, one at a time, until it is wrecked', () => {
  expect(booms()).toHaveLength(4);
  expect(new Set(booms().map((c) => `${c.x},${c.y}`)).size).toBe(4);
  expect(booms([0, 2])).toHaveLength(2);
  expect(booms([0, 1, 2, 3])).toHaveLength(0);
});

it('is silent when time stands still, runs back or jumps', () => {
  const at = Array.from({ length: CYCLE }, (_, i) => CYCLE * 2 + i).find(
    (t) => batteryCues(MAP, view(t - 1), view(t)).length,
  )!;
  expect(batteryCues(MAP, view(at), view(at))).toEqual([]);
  expect(batteryCues(MAP, view(at), view(at - 1))).toEqual([]);
  expect(batteryCues(MAP, view(at - CYCLE), view(at))).toEqual([]);
});
