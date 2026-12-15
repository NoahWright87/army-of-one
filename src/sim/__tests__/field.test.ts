/**
 * (2026-12, [D202]) The battlefield field: each side's danger and opportunity, built from what it
 * knows. Walls block danger, it is the same run after run, and wounded soldiers fall back to a
 * spot out of it.
 */
import { describe, expect, it } from 'vitest';
import { arenaStep, createArenaWorld, type ArenaConfig } from '../../gen/arena';
import { cellIndex, fieldOf, freezeIntel, noteFire, noteFoe } from '../ai/field';
import type { SquadDef } from '../world/map';
import { arena, soldierAt, world } from './helpers';

const squad: SquadDef = {
  id: 'red',
  members: [{ position: { x: 500, y: 800 } }],
  order: { kind: 'guard' },
};

describe('battlefield field ([D202])', () => {
  it('a known foe makes danger in its sight, none behind a wall', () => {
    const map = arena({ walls: [{ x: 380, y: 440, w: 240, h: 40 }], squads: [squad] });
    const w = world(map, { ai: { tactics: { enabled: true } } });
    const red = w.state.soldiers.find((s) => s.ai)!;
    const id = soldierAt(w, { x: 500, y: 250 });
    const foe = w.state.soldiers.find((s) => s.id === id)!;
    noteFoe(w, red, foe);
    freezeIntel(w);
    const f = fieldOf(w, 'enemy')!;
    expect(f).toBeTruthy();
    const behind = cellIndex(f, { x: 500, y: 600 });
    const open = cellIndex(f, { x: 220, y: 600 });
    expect(f.danger[behind]).toBe(0);
    expect(f.danger[open]!).toBeGreaterThan(0);
    // Where the foe can be hit from, so can it hit back: opportunity follows sight too.
    expect(f.opp[1][open]!).toBeGreaterThan(0);
    expect(f.opp[1][behind]).toBe(0);
    // The same knowledge gives the same grid (cached by the frozen copy).
    expect(fieldOf(w, 'enemy')).toBe(f);
  });

  it('bullets flying past make danger along their lane, more bullets more danger', () => {
    const w = world(arena({ squads: [squad] }), { ai: { tactics: { enabled: true } } });
    const lane = (n: number) => {
      for (let k = 0; k < n; k++) noteFire(w, 'enemy', { x: 500, y: 250 }, { x: 500, y: 760 });
      freezeIntel(w);
      const f = fieldOf(w, 'enemy')!;
      return {
        on: f.danger[cellIndex(f, { x: 500, y: 800 })]!,
        off: f.danger[cellIndex(f, { x: 300, y: 800 })]!,
      };
    };
    const one = lane(1);
    expect(one.on).toBeGreaterThan(0);
    expect(one.off).toBe(0);
    // Four more bullets down the same lane.
    expect(lane(4).on).toBeGreaterThan(one.on * 3);
  });

  it('plays the same fight the same way', () => {
    const cfg: ArenaConfig = {
      left: { preset: 'normal', units: { rifleman: 6 } },
      right: { preset: 'normal', units: { rifleman: 6 }, tactics: false },
      barriers: { sandbags: 'both' },
    };
    const play = () => {
      const w = createArenaWorld(cfg, 7);
      for (let i = 0; i < 60 * 20; i++) arenaStep(w);
      return JSON.stringify({
        soldiers: w.state.soldiers.map((s) => [s.id, s.alive, s.hp, s.x, s.y, s.ai?.spot]),
        intel: w.state.intel,
      });
    };
    expect(play()).toBe(play());
  });

  it('a wounded rifleman falls back to a spot out of known fire', () => {
    const cfg: ArenaConfig = {
      left: { preset: 'normal', units: { rifleman: 6 } },
      right: { preset: 'normal', units: { rifleman: 6 }, tactics: false },
      barriers: {},
    };
    let safe = 0;
    for (const seed of [1, 2, 3, 4]) {
      const w = createArenaWorld(cfg, seed);
      for (let i = 0; i < 60 * 40; i++) {
        arenaStep(w);
        for (const s of w.state.soldiers) {
          const sp = s.ai?.spot;
          // Picked this step, from the field as it stands now.
          if (!s.alive || s.team === 'enemy' || sp?.mode !== 'safe') continue;
          if (sp.tick !== w.state.tick - 1) continue;
          // (Unless the field was rebuilt since: new knowledge, new danger.)
          if ((w.state.intel?.player?.frozen?.at ?? 0) > sp.tick) continue;
          const f = fieldOf(w, 'player');
          if (f) expect(f.danger[cellIndex(f, sp)]).toBe(0);
          safe++;
        }
      }
    }
    expect(safe).toBeGreaterThan(0);
  });
});
