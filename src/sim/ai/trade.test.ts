import { describe, expect, it } from 'vitest';
import type { MapDef } from '../world/map';
import { DEFAULT_TUNING } from '../../content/tuning';
import { arena } from '../__tests__/helpers';
import { createWorld, getSoldier, spawnSoldier } from '../sim';
import { bestTrade, passShare } from './trade';

/** A foe at (500, 370) behind a slit in a wall across the middle, looking down at us. */
function setup(material: 'bunkerWindow' | null, me = { x: 500, y: 640 }) {
  const extra: Partial<MapDef> = {
    walls: [
      { x: 0, y: 400, w: 440, h: 28 },
      { x: 560, y: 400, w: 440, h: 28 },
    ],
    cover: material ? [{ id: 'slit', material, rect: { x: 440, y: 400, w: 120, h: 28 } }] : [],
    squads: [
      {
        id: 'q',
        order: { kind: 'guard' },
        members: [{ position: { x: 500, y: 374 }, facing: Math.PI / 2 }],
      },
    ],
  };
  const world = createWorld(arena(extra), DEFAULT_TUNING);
  const id = spawnSoldier(world, 'a', { position: me });
  const foe = world.state.soldiers.find((s) => s.team === 'enemy')!;
  return { world, me: getSoldier(world, id)!, foe, known: [{ soldier: foe, at: foe }] };
}

describe('good trades', () => {
  it('knows a slit stops nothing from right up against it', () => {
    const { world, foe } = setup('bunkerWindow');
    expect(passShare(world, { x: 500, y: 640 }, foe)).toBeCloseTo(0.1);
    expect(passShare(world, { x: 500, y: 445 }, foe)).toBe(1);
    // It always shoots out of it.
    expect(passShare(world, foe, { x: 500, y: 640 })).toBe(1);
  });

  it('goes up to the slit while the foe behind it reloads', () => {
    const { world, me, foe, known } = setup('bunkerWindow');
    foe.reload = { gun: 'rifle', until: 60 * 6 } as NonNullable<typeof foe.reload>;
    const trade = bestTrade(world, me, known)!;
    expect(trade).not.toBeNull();
    expect(passShare(world, trade.at, foe)).toBe(1);
    expect(trade.at.y).toBeLessThan(470);
  });

  it('stays and shoots with a clear shot, or with nobody about', () => {
    const { world, me, known } = setup(null);
    expect(bestTrade(world, me, known)).toBeNull();
    expect(bestTrade(world, me, [])).toBeNull();
  });
});
