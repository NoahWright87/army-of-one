/**
 * (PHASE25, [D211]–[D214]) Arrivals through the real attempt runner: two soldiers landing on
 * the river mouth's beach share a boat, get off one after the other at their own spots, and the
 * first one's recording replays where it landed.
 */
import { describe, expect, it } from 'vitest';
import { OFFICIAL_BLOCKS } from '../../content/blocks';
import { DEFAULT_TUNING } from '../../content/tuning';
import type { SoldierRecord } from '../../contracts/mission';
import { blockToPreviewMap } from '../../gen/preview';
import { planArrival } from '../../timeline/arrivals';
import { startAttempt, type LiveSpec } from '../attempt/attempt';
import { secondsToTicks } from '../core/time';
import { addSegment } from '../recording/records';
import { getSoldier } from '../sim';
import { arrivalSpot } from '../world/arrivals';

const block = OFFICIAL_BLOCKS.find((b) => b.id === 'starter-river-mouth')!;
const map = blockToPreviewMap(block, { id: 'beach', nameKey: 'beach', budget: 0 });
const beach = map.spawnPoints.find((sp) => sp.arrival?.kind === 'beach')!;
const interval = secondsToTicks(DEFAULT_TUNING.spawn.intervalSeconds);

/** Deploys a new soldier at the beach, stands still for a second, and records the life. */
function life(records: SoldierRecord[], id: string) {
  const plan = planArrival(beach, 0, records, interval)!;
  const live: LiveSpec = {
    mode: 'new',
    soldierId: id,
    spawnPointId: beach.id,
    entryTick: plan.entryTick,
    arrival: plan.arrival,
  };
  const run = startAttempt({
    map,
    tuning: DEFAULT_TUNING,
    soldiers: records,
    attempt: records.length + 1,
    from: { kind: 'start' },
    live,
  });
  run.runHeadless(plan.entryTick);
  const s = getSoldier(run.world, id)!;
  const landed = { x: s.x, y: s.y };
  const others = Object.fromEntries(
    records.map((r) => [r.id, getSoldier(run.world, r.id) && { ...getSoldier(run.world, r.id)! }]),
  );
  for (let i = 0; i < 60; i++) run.step();
  const seg = run.finish('suspended').liveSegment!;
  return { plan, landed, others, records: addSegment(records, live, seg) };
}

describe('arrivals in a battle ([D211])', () => {
  it('two soldiers share the first boat and land apart; echoes land where they did', () => {
    expect(beach).toBeDefined();
    const a = life([], 'S1');
    const b = life(a.records, 'S2');
    expect(a.plan.arrival).toMatchObject({ ride: 0, seat: 0 });
    expect(b.plan.arrival).toMatchObject({ ride: 0, seat: 1 });
    expect(b.plan.entryTick - a.plan.entryTick).toBe(secondsToTicks(0.5));
    // Each at (or right by, if that's against a wall) their own planned spot, apart.
    const spotA = arrivalSpot(beach, a.plan.arrival).pos;
    expect(Math.hypot(a.landed.x - spotA.x, a.landed.y - spotA.y)).toBeLessThan(80);
    expect(Math.hypot(a.landed.x - b.landed.x, a.landed.y - b.landed.y)).toBeGreaterThan(20);
    // The recording keeps the ticket and starts at the spot.
    const rec = b.records.find((r) => r.id === 'S1')!;
    expect(rec.arrival).toEqual(a.plan.arrival);
    expect(rec.segments[0]!.waypoints[0]).toMatchObject({ x: a.landed.x, y: a.landed.y });
  });

  it('a Tank can never land here; a Gun truck takes the next boat on its own', () => {
    const a = life([], 'S1');
    expect(planArrival(beach, 0, a.records, interval, 'tank')).toBeNull();
    const truck = planArrival(beach, 0, a.records, interval, 'truck')!;
    expect(truck.arrival).toEqual({ spot: 1, ride: 1, rideTick: secondsToTicks(2) });
  });
});
