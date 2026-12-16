import { expect, it } from 'vitest';
import { damageSoldier } from '../sim/combat/damage';
import { getSoldier, getView } from '../sim/sim';
import { arena, soldierAt, world } from '../sim/__tests__/helpers';
import { casualtyPose } from './casualty-pose';

it('preserves explosive overkill for graduated airborne casualties', () => {
  const hit = (damage: number) => {
    const sim = world(arena());
    const id = soldierAt(sim, { x: 200, y: 200 });
    const soldier = getSoldier(sim, id)!;
    soldier.hp = 50;
    damageSoldier(sim, soldier, damage, 'tank', 'shell', { x: 190, y: 200 }, 'shell', true);
    return getView(sim).soldiers[0]!;
  };
  const damaged = hit(60);
  const fragmented = hit(500);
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
