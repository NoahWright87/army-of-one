/**
 * (Prototype) Squad tactics (`tuning.ai.tactics`), played in the dev arena: off it changes
 * nothing; on, the behaviours the owner asked for show up.
 */
import { describe, expect, it } from 'vitest';
import { distance } from '../../sim/core/vec';
import { soldierMaxHp } from '../../sim/entities/soldier';
import {
  arenaMaxTicks,
  arenaStep,
  createArenaWorld,
  emptyArenaStats,
  runArena,
  runArenaBatch,
  type ArenaConfig,
} from '../arena';

const fight = (left: ArenaConfig['left'], right: ArenaConfig['right'], more = {}): ArenaConfig => ({
  left,
  right,
  barriers: {},
  ...more,
});

describe('squad tactics (prototype)', () => {
  it('switched off, its knobs change nothing', () => {
    const base = fight(
      { preset: 'normal', units: { rifleman: 3, shotgun: 2, medic: 1 }, tactics: false },
      { preset: 'normal', units: { rifleman: 4, grenadier: 1 }, tactics: false },
      { terrain: 'rubble' },
    );
    const odd = {
      ...base,
      left: { ...base.left, tacticsTuning: { spacing: 9, flank: 1, hunker: false } },
    };
    expect(runArena(odd, 4)).toEqual(runArena(base, 4));
  }, 60_000);

  it('is deterministic', () => {
    const cfg = fight(
      { preset: 'hard', units: { shotgun: 3, rifleman: 2 }, tactics: true },
      { preset: 'normal', units: { rifleman: 5 }, tactics: true },
      { terrain: 'town' },
    );
    expect(runArena(cfg, 7)).toEqual(runArena(cfg, 7));
  }, 60_000);

  it('a Tank alone no longer flees from riflemen (numbers by threat)', () => {
    const cfg = (tactics: boolean) =>
      fight(
        { preset: 'normal', units: { tank: 1 }, tactics },
        { preset: 'normal', units: { rifleman: 6 } },
      );
    const off = emptyArenaStats();
    const on = emptyArenaStats();
    for (const seed of [1, 2, 3]) {
      runArena(cfg(false), seed, arenaMaxTicks({}), off);
      runArena(cfg(true), seed, arenaMaxTicks({}), on);
    }
    const share = (s: typeof on.left) => {
      const total = Object.values(s.behavior).reduce((a, b) => a + (b ?? 0), 0) || 1;
      return (s.behavior.retreat ?? 0) / total;
    };
    expect(share(on.left)).toBeLessThan(share(off.left) / 2);
  }, 60_000);

  it('a Medic stays close behind a hurt squadmate', () => {
    const w = createArenaWorld(
      fight(
        { preset: 'normal', units: { rifleman: 3, medic: 1 }, tactics: true },
        { preset: 'normal', units: { rifleman: 2 } },
      ),
      2,
    );
    const medic = w.state.soldiers.find((s) => s.roleId === 'medic')!;
    let tended = 0;
    let near = 0;
    for (let i = 0; i < 60 * 40 && medic.alive; i++) {
      arenaStep(w);
      if (medic.ai?.behavior !== 'tend') continue;
      tended++;
      const hurt = w.state.soldiers.filter(
        (s) =>
          s !== medic &&
          s.alive &&
          s.team === medic.team &&
          s.hp < soldierMaxHp(w.tuning, s.roleId, s.team),
      );
      if (hurt.some((s) => distance(s, medic) <= w.tuning.medic.auraRadius * 1.5)) near++;
    }
    expect(tended).toBeGreaterThan(60);
    expect(near).toBeGreaterThan(0);
  }, 60_000);

  // ([D221]) They rush in before riflemen have turned round, so they win without tactics too.
  it('Shotgunners with tactics win indoors', () => {
    const cfg = () =>
      fight(
        { preset: 'normal', units: { shotgun: 4 }, tactics: true },
        // Riflemen on the old AI.
        { preset: 'normal', units: { rifleman: 4 }, tactics: false },
        { terrain: 'indoors' },
      );
    const { left, right } = runArenaBatch(cfg(), 40, 1); // 16 is too few: they win about 70 %
    expect(left).toBeGreaterThan(right);
  }, 120_000);
});
