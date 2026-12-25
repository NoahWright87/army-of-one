/** ([D257]) Gliders swoop in, slide to a stop and stay on the battlefield. */
import { describe, expect, it } from 'vitest';
import { MISSION_PEGASUS as MAP } from '../content/maps/pegasus';
import type { SoldierRecord } from '../contracts/mission';
import { ridesThatStay } from './recorded-arrivals';
import { ridePose } from './run-in';

const ride = { spawnPointId: 'canal', ride: 0, rideTick: 120 };

describe('gliders', () => {
  it('comes down, then stays where it stopped for good', () => {
    const sp = MAP.spawnPoints.find((s) => s.id === 'canal')!;
    expect(ridePose(sp, ride, 10, 120)!.altitude).toBeGreaterThan(0.5);
    const landed = ridePose(sp, ride, 120, 120)!;
    expect(landed.altitude).toBe(0);
    expect(ridePose(sp, ride, 60_000, 120)).toEqual(landed);
  });

  it('looking back at a run shows each glider once, and nothing for those who ran in', () => {
    const who = (id: string, spawnPointId: string, seat?: number): SoldierRecord => ({
      id,
      ordinal: 1,
      spawnPointId,
      spawnTick: 120,
      arrival: seat === undefined ? { spot: 0 } : { spot: 0, ride: 0, rideTick: 120, seat },
      segments: [],
    });
    const rides = ridesThatStay(MAP, [
      who('S1', 'canal', 0),
      who('S2', 'canal', 1),
      who('S3', 'bridge'),
    ]);
    expect(rides).toEqual([ride]);
  });
});
