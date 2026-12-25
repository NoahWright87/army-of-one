import { describe, expect, it } from 'vitest';
import type { LaneEnd, LaneTruth, SoldierRecord } from '../contracts/mission';
import { dashes, Forecast, nearest } from './forecast';

/** Walks right at 1 unit per tick from (0, 0), ticks 0..600. */
const record = {
  id: 'S1',
  ordinal: 1,
  spawnPointId: 'a',
  spawnTick: 0,
  segments: [
    {
      startTick: 0,
      endTick: 600,
      waypoints: [
        { t: 0, x: 0, y: 0, facing: 0 },
        { t: 600, x: 600, y: 0, facing: 0 },
      ],
      actions: [],
      endReason: 'death',
    },
  ],
} as unknown as SoldierRecord;
const lane = (end: LaneEnd) =>
  ({ soldierId: 'S1', recordedFrom: 0, recordedTo: 600, spans: [], markers: [], end }) as LaneTruth;
const at = (x: number) => ({ x, y: 0 });

describe('forecast', () => {
  const f = new Forecast([record], [lane({ kind: 'death', tick: 600 })]);

  it('reaches as far as they get in that time', () => {
    const p = f.path('S1', 100, at(100), 120)!;
    expect(p.points[0]).toEqual(at(100));
    expect(p.points.at(-1)).toEqual(at(220));
    expect(p.end).toBeNull();
    expect(p.walked).toBeCloseTo(100);
  });

  it('starts from where they really are, off their route too', () => {
    const p = f.path('S1', 100, { x: 100, y: 40 }, 60)!;
    expect(p.points[0]).toEqual({ x: 100, y: 40 });
    expect(p.points.at(-1)).toEqual(at(160));
  });

  it('says how the lane ends, only once that is in reach', () => {
    expect(f.path('S1', 500, at(500), 60)!.end).toBeNull();
    expect(f.path('S1', 500, at(500), 300)).toMatchObject({ end: 'dead' });
    const open = new Forecast([record], [lane({ kind: 'open', tick: 600 })]);
    expect(open.path('S1', 500, at(500), 300)!.end).toBe('open');
  });

  it('stops where the truth cut the recording short; saved from that, it goes on', () => {
    const cut = new Forecast([record], [lane({ kind: 'death', tick: 300 })]);
    const p = cut.path('S1', 250, at(250), 300)!;
    expect(p.points.at(-1)).toEqual(at(300));
    expect(p.end).toBe('dead');
    const saved = cut.path('S1', 310, at(310), 600)!;
    expect(saved.points.at(-1)).toEqual(at(600));
    expect(saved.end).toBeNull();
  });

  it('nothing when off, over, or unknown', () => {
    expect(f.path('S1', 100, at(100), 0)).toBeNull();
    expect(f.path('S1', 600, at(600), 60)).toBeNull();
    expect(f.path('E1', 100, at(100), 60)).toBeNull();
  });

  it('dashes stay put while they walk along them', () => {
    // Where dashes begin: every 10 units of road, wherever the soldier is on it.
    for (const x of [100, 103, 107]) {
      const starts = dashes(f.path('S1', x, at(x), 200)!, 4, 6).filter((_, i) => i % 4 === 0);
      for (const road of [110, 150, 250]) {
        expect(starts.some((s) => Math.abs(s - road) < 1e-6)).toBe(true);
      }
    }
  });

  it('keeps the nearest few', () => {
    expect(nearest([at(50), at(10), at(30)], at(0), 2)).toEqual([at(10), at(30)]);
    expect(nearest([at(50), at(10)], null, 1)).toHaveLength(2);
  });
});
