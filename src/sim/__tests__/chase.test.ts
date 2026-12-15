/**
 * (2026-12, [D199]) Far from home with nothing to fight, a soldier takes up a nearby friendly
 * squad's rally points for a while, then heads back to its own.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_TUNING as T } from '../../content/tuning';
import { secondsToTicks } from '../core/time';
import { getSoldier } from '../sim';
import { borderWalls, type MapDef, type SquadDef } from '../world/map';
import { arena, run, world } from './helpers';

const squad = (id: string, x: number, rally: { x: number; y: number }[]): SquadDef => ({
  id,
  members: [{ position: { x, y: 500 } }],
  order: { kind: 'guard' },
  rally,
});

function setUp() {
  const map: MapDef = {
    ...arena(),
    width: 3000,
    walls: borderWalls(3000, 1000),
    squads: [squad('home', 2300, [{ x: 300, y: 500 }]), squad('next', 2700, [{ x: 2600, y: 500 }])],
  };
  const w = world(map, { ai: { tactics: { enabled: true } } });
  const s = w.state.soldiers.find((o) => o.ai?.squad === 'home')!;
  return { w, id: s.id };
}

describe('borrowed rally points ([D199])', () => {
  it('stays with the next squad for a while, then goes home', () => {
    const { w, id } = setUp();
    run(w, 60 * 5);
    const s = getSoldier(w, id)!;
    expect(s.ai!.borrow).toMatchObject({ squad: 'next' });
    expect(Math.abs(s.x - 2600)).toBeLessThan(250);
    run(w, secondsToTicks(T.ai.tactics.chase.borrowSeconds) + 60 * 5);
    const later = getSoldier(w, id)!;
    expect(later.ai!.borrow).toEqual({ home: true });
    expect(later.x).toBeLessThan(2300);
  });

  it('without tactics it just heads home', () => {
    const map: MapDef = {
      ...arena(),
      width: 3000,
      walls: borderWalls(3000, 1000),
      squads: [
        squad('home', 2300, [{ x: 300, y: 500 }]),
        squad('next', 2700, [{ x: 2600, y: 500 }]),
      ],
    };
    const w = world(map, { ai: { tactics: { enabled: false } } });
    const s = w.state.soldiers.find((o) => o.ai?.squad === 'home')!;
    run(w, 60 * 5);
    expect(getSoldier(w, s.id)!.ai!.borrow).toBeUndefined();
  });
});
