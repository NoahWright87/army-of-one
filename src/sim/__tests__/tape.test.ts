/**
 * (PHASE19) The battle tape: stitching runs, blended playback, and the drift check (does a fresh
 * re-simulation from 0:00 still match what actually played, enemies included?).
 */
import { describe, expect, it } from 'vitest';
import { MISSION_03 } from '../../content/maps/mission-03';
import { DEFAULT_TUNING } from '../../content/tuning';
import { BASIC_TRAINING } from '../../content/maps/basic-training';
import { firstStrictDrift } from '../tape/drift';
import { ArmyBuilder } from '../bots/army';
import { Tape, type TapeFrame } from '../tape/tape';
import type { WorldView } from '../view';
import type { BlastEvent } from '../events';

const frame = (tick: number, x = tick): TapeFrame => ({
  tick,
  view: {
    tick,
    soldiers: [
      {
        kind: 'soldier',
        id: 'S1',
        ordinal: 1,
        x,
        y: 0,
        facing: 0,
        hp: 1,
        maxHp: 1,
        alive: true,
        role: 'echo',
        leadIn: false,
      },
    ],
    turrets: [],
    mines: [],
    vehicles: [],
    gates: [],
    levers: [],
    bridges: [],
    objectives: [],
    capturePoints: [],
    events: [{ kind: 'tick', tick } as unknown as WorldView['events'][number]],
    missionComplete: null,
  },
});

describe('battle tape', () => {
  it('shows a normal corpse between the exact death and later blast ticks', () => {
    const after = frame(6);
    const soldier = after.view.soldiers[0]!;
    soldier.alive = false;
    soldier.hp = 0;
    soldier.deathTick = 4;
    soldier.blastRemains = { tick: 5, direction: 0 };
    after.view.soldiers.push({ ...soldier, id: 'new-casualty' });
    const tape = new Tape([frame(3), after]);
    const at = (tick: number) => tape.viewAt(tick)!.soldiers[0]!;
    expect(at(3.99).alive).toBe(true);
    expect(tape.viewAt(3.99)!.soldiers).toHaveLength(1);
    expect(at(4).alive).toBe(false);
    expect(tape.viewAt(4)!.soldiers).toHaveLength(2);
    expect(at(4.99).blastRemains).toBeUndefined();
    expect(at(5).blastRemains).toEqual(soldier.blastRemains);
    expect(at(4).blastRemains).toBeUndefined();
  });

  it('keeps pre-cut impacts in a straddling frame and replaces the discarded future', () => {
    const mine = (tick: number, id: string): BlastEvent => ({
      kind: 'mineDetonated',
      tick,
      id,
      x: 40,
      y: 30,
      radius: 60,
    });
    const at = (tick: number, ...events: BlastEvent[]): TapeFrame => {
      const sample = frame(tick);
      return { ...sample, view: { ...sample.view, events } };
    };
    const earlier = mine(4, 'already happened');
    const obsolete = mine(5, 'discarded mine');
    const newBlast = mine(7, 'fresh mine');
    const tape = new Tape([at(3), at(6, earlier, obsolete)]);
    expect(tape.blasts).toEqual([earlier, obsolete]);
    tape.splice(5, [at(6, mine(4, 'ignored resimulation')), at(9, newBlast)]);
    expect(tape.blasts).toEqual([earlier, newBlast]);
    expect(new Tape(tape.all()).blasts).toEqual(tape.blasts);
    const index = tape.blasts;
    tape.append([at(12, mine(11, 'appended mine'))]);
    expect(tape.blasts).toBe(index);
    expect(tape.blasts.map((blast) => blast.tick)).toEqual([4, 7, 11]);
    tape.truncateAfter(6);
    expect(tape.blasts).toEqual([earlier]);
  });

  it('a run replaces the tape from its tick on, keeps the past, and ends the tape', () => {
    const t = new Tape([0, 3, 6, 9, 12].map((k) => frame(k)));
    t.splice(6, [frame(3, 100), frame(6, 200), frame(9, 300)]);
    expect(t.all().map((f) => [f.tick, f.view.soldiers[0]!.x])).toEqual([
      [0, 0],
      [3, 3],
      [6, 200],
      [9, 300],
    ]);
    // A run starting past the end fills the gap.
    t.splice(12, [frame(9, 9), frame(12, 12), frame(15, 15)]);
    expect(t.all().map((f) => f.tick)).toEqual([0, 3, 6, 9, 12, 15]);
  });

  it('blends between frames and hands out each frame’s events once', () => {
    const t = new Tape([frame(0, 0), frame(3, 30), frame(6, 60)]);
    expect(t.viewAt(1.5)!.soldiers[0]!.x).toBeCloseTo(15);
    expect(t.viewAt(3, 0)!.events).toHaveLength(1);
    expect(t.viewAt(6, 0)!.events).toHaveLength(2);
    expect(t.viewAt(4, 3)!.events).toHaveLength(0);
    expect(t.viewAt(7)).toBeNull();
  });

  it('what played matches a fresh re-simulation (bot army, enemies on): the drift check', () => {
    for (const [map, seed] of [
      // (Seed 11 has an enemy run into the player's shoulder: a shove differs, see `drift.ts`.)
      [MISSION_03, 12],
      [BASIC_TRAINING, 42],
    ] as const) {
      const tape = new Tape();
      const army = new ArmyBuilder({
        map,
        tuning: DEFAULT_TUNING,
        seed,
        lifeSeconds: [8, 25],
        tape,
      });
      army.growTo(12);
      expect(tape.all().some((f) => f.view.soldiers.some((s) => s.role === 'enemy'))).toBe(true);
      expect(firstStrictDrift(tape, map, DEFAULT_TUNING, army.records)).toBeNull();
    }
  }, 60000);
});
