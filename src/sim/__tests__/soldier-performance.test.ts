import { expect, it } from 'vitest';
import { DEFAULT_TUNING } from '../../content/tuning';
import { createWorld, getView, spawnSoldier } from '../sim';
import { soldierPerformance } from '../tape/soldier-performance';
import { tapeFrame } from '../tape/tape';
import { arena } from './helpers';

it('counts damage, resolved hits and distance across a timeline once per soldier', () => {
  const world = createWorld(arena(), DEFAULT_TUNING);
  const id = spawnSoldier(world, 'a');
  const view = getView(world);
  const s = view.soldiers[0]!;
  const target = { ...s, id: 'E1', role: 'enemy' as const };
  const rows = soldierPerformance([
    tapeFrame({ ...view, soldiers: [s, target] }, []),
    tapeFrame({ ...view, tick: 10, soldiers: [{ ...s, x: s.x + 44 }, target] }, [
      {
        kind: 'shotFired',
        tick: 1,
        by: id,
        fromX: 0,
        fromY: 0,
        hitX: 1,
        hitY: 0,
        angle: 0,
        flying: true,
      },
      {
        kind: 'shotFired',
        tick: 2,
        by: id,
        fromX: 0,
        fromY: 0,
        hitX: 1,
        hitY: 0,
        angle: 0,
        flying: true,
      },
      { kind: 'bulletStopped', tick: 4, by: id, x: 1, y: 0, accuracyHit: true },
      { kind: 'bulletStopped', tick: 5, by: id, x: 1, y: 0, accuracyHit: false },
      { kind: 'damaged', tick: 4, by: id, target: 'E1', amount: 25 },
      { kind: 'damaged', tick: 7, by: 'E1', target: id, amount: 10 },
    ]),
  ]);
  expect(rows[0]).toMatchObject({
    damageDone: 25,
    damageTaken: 10,
    shots: 2,
    hits: 1,
    resolvedShots: 2,
    distance: 44,
  });
  expect(rows[1]).toMatchObject({ damageDone: 10, damageTaken: 25 });
});
