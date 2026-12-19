import { describe, expect, it } from 'vitest';
import type { SoldierRecord } from '../contracts/mission';
import { recordedArrivals } from './recorded-arrivals';

const rec = (id: string, spawnTick: number, extra: Partial<SoldierRecord> = {}): SoldierRecord => ({
  id,
  ordinal: 1,
  spawnPointId: 'beach',
  spawnTick,
  segments: [
    {
      startTick: spawnTick,
      endTick: spawnTick + 10,
      waypoints: [{ t: spawnTick, x: 10, y: 20, facing: 0 } as never],
      actions: [],
      endReason: 'death',
    } as never,
  ],
  ...extra,
});

describe('recordedArrivals', () => {
  it('lists every soldier and one ride per boat, with drive-in vehicles their own ride', () => {
    const { pending, rides } = recordedArrivals([
      rec('a', 120, { arrival: { spot: 0, ride: 0, rideTick: 120, seat: 0 } }),
      rec('b', 150, { arrival: { spot: 1, ride: 0, rideTick: 120, seat: 1 } }),
      rec('c', 240, { roleId: 'truck', arrival: { spot: 0, ride: 1, rideTick: 240 } }),
      rec('d', 300),
    ]);
    expect(pending.map((p) => p.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(pending[0]!.position).toEqual({ x: 10, y: 20 });
    expect(pending[3]!.arrival).toBeUndefined();
    expect(rides).toEqual([
      { spawnPointId: 'beach', ride: 0, rideTick: 120 },
      { spawnPointId: 'beach', ride: 1, rideTick: 240, vehicleRoleId: 'truck' },
    ]);
  });
});
