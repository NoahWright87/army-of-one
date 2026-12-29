import { expect, it } from 'vitest';
import type { SoldierRecord } from '../contracts/mission';
import { CAMPAIGN_AUTOPILOT, DEFAULT_TUNING } from '../content/tuning';
import { arena } from '../sim/__tests__/helpers';
import { bestSpot, enablePilotField, spoilOpportunity } from '../sim/ai/field';
import { clearLane } from '../sim/ai/brain';
import { accessRoute } from '../sim/bots/access-route';
import { distance } from '../sim/core/vec';
import { createWorld, getSoldier, spawnSoldier } from '../sim/sim';
import { AllyPlans } from './ally-plans';

/** A friend who walks straight along y = 500, and one of ours standing with them. */
const together = () => {
  const world = createWorld(arena(), DEFAULT_TUNING);
  const friend = spawnSoldier(world, 'a', { position: { x: 100, y: 500 } });
  const me = spawnSoldier(world, 'a', { position: { x: 100, y: 520 } });
  const record = {
    id: friend,
    ordinal: 1,
    spawnPointId: 'a',
    spawnTick: 0,
    segments: [
      {
        startTick: 0,
        endTick: 600,
        waypoints: [
          { t: 0, x: 100, y: 500, facing: 0 },
          { t: 600, x: 900, y: 500, facing: 0 },
        ],
        actions: [],
        endReason: 'death',
      },
    ],
  } as unknown as SoldierRecord;
  const plans = new AllyPlans([record], []);
  return { world, friend, me, plans };
};

it('walks beside the way a friend is about to take', () => {
  const { world, me, plans } = together();
  const crowd = plans.crowding(world, me, 1200, CAMPAIGN_AUTOPILOT.crowdRadius)!;
  expect(crowd({ x: 500, y: 500 })).toBeGreaterThan(0.8);
  expect(crowd({ x: 500, y: 500 + CAMPAIGN_AUTOPILOT.crowdRadius * 1.1 })).toBe(0);
  const s = getSoldier(world, me)!;
  const goal = { x: 900, y: 520 };
  const closest = (path: { x: number; y: number }[]) => {
    // The middle of the way: both ends are shared.
    let gap = Infinity;
    for (let i = 1; i < path.length; i++)
      for (let k = 0; k <= 1; k += 0.05) {
        const x = path[i - 1]!.x + (path[i]!.x - path[i - 1]!.x) * k;
        const y = path[i - 1]!.y + (path[i]!.y - path[i - 1]!.y) * k;
        if (x > 350 && x < 650) gap = Math.min(gap, Math.abs(y - 500));
      }
    return gap;
  };
  const straight = accessRoute(world, s, goal).path!;
  const aside = accessRoute(
    world,
    s,
    goal,
    plans.routeCost(world, me, s, goal, CAMPAIGN_AUTOPILOT),
  );
  expect(closest(straight)).toBeLessThan(30);
  expect(closest(aside.path!)).toBeGreaterThan(CAMPAIGN_AUTOPILOT.crowdRadius * 0.6);
});

it('ignores its own plans, and friends who stay where they are', () => {
  const { world, friend, me, plans } = together();
  expect(plans.crowding(world, friend, 1200, 100)).toBeNull();
  expect(new AllyPlans([], []).crowding(world, me, 1200, 100)).toBeNull();
});

it('finds less opportunity where a friend is about to be', () => {
  const { world, me } = together();
  enablePilotField(world);
  const s = getSoldier(world, me)!;
  world.state.heat!.teams.player!.shared.v.fill(1);
  const before = bestSpot(world, s, 'fight', 1, 0)!;
  spoilOpportunity(world, me, (p) => (distance(p, before.at) < 60 ? 0.6 : 0));
  const after = bestSpot(world, s, 'fight', 1, 0)!;
  spoilOpportunity(world, me, () => 0.6);
  const everywhere = bestSpot(world, s, 'fight', 1, 0)!;
  expect(everywhere.opp).toBeCloseTo(before.opp * 0.4);
  expect(distance(after.at, before.at) >= 60 || after.opp < before.opp).toBe(true);
});

it('knows when cover is in the way of a rocket', () => {
  const cover = [
    { id: 'c', rect: { x: 300, y: 460, w: 20, h: 80 }, material: 'sandbags' as const },
  ];
  const from = { x: 100, y: 500 };
  const to = { x: 700, y: 500 };
  expect(clearLane(createWorld(arena(), DEFAULT_TUNING), from, to, 'rocket')).toBe(true);
  expect(clearLane(createWorld(arena({ cover }), DEFAULT_TUNING), from, to, 'rocket')).toBe(false);
});
