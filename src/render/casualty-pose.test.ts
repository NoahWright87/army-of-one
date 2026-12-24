import { expect, it } from 'vitest';
import { damageSoldier } from '../sim/combat/damage';
import { getSoldier, getView } from '../sim/sim';
import { arena, soldierAt, world } from '../sim/__tests__/helpers';
import { blastPartPose, casualtyPose } from './casualty-pose';

it('preserves explosive overkill for graduated airborne casualties', () => {
  const hit = (damage: number, direct = true, away = 10) => {
    const sim = world(arena());
    const id = soldierAt(sim, { x: 200, y: 200 });
    const soldier = getSoldier(sim, id)!;
    soldier.hp = 50;
    damageSoldier(
      sim,
      soldier,
      damage,
      'tank',
      'shell',
      { x: 200 - away, y: 200 },
      'shell',
      direct,
    );
    return getView(sim).soldiers[0]!;
  };
  const damaged = hit(60, false, 70);
  expect(hit(60, false, 90).blastRemains?.severity).toBe(1);
  // Right on top of him, whatever its strength.
  expect(hit(60, false, 40).blastRemains?.severity).toBe(3);
  const fragmented = hit(500);
  expect(hit(60).blastRemains?.severity).toBe(3);
  const pieces = [0, 1, 2].map((i) => blastPartPose(fragmented, 200, 200, 12, i));
  expect(new Set(pieces.map((p) => p.height)).size).toBe(3);
  expect(new Set(pieces.map((p) => p.x)).size).toBe(3);
  expect(damaged.blastRemains?.severity).toBe(2);
  expect(fragmented.blastRemains?.severity).toBe(3);
  expect(casualtyPose(fragmented, 200, 200, 16, 12).height).toBeGreaterThan(
    casualtyPose(damaged, 200, 200, 16, 12).height,
  );
  expect(casualtyPose(fragmented, 200, 200, 16, 60)).toMatchObject({
    height: expect.closeTo(0),
    progress: 1,
  });
});
