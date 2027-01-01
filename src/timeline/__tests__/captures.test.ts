import { describe, expect, it } from 'vitest';
import { MISSION_03 } from '../../content/maps/mission-03';
import type {
  AttemptObservation,
  CaptureObservation,
  CaptureTruth,
  SoldierRecord,
} from '../../contracts/mission';
import { applyCaptureObservation, captureChanges } from '../captures';
import { deriveSpawnOptions, spawnPointOpenTick } from '../spawn-options';

const RULES = { spawnIntervalTicks: 120, leadInTicks: 300 };

const obs = (
  attempt: number,
  fromTick: number,
  toTick: number,
  captures: CaptureObservation[],
): AttemptObservation => ({
  kind: 'attempt',
  attempt,
  fromTick,
  toTick,
  lanes: {},
  markers: [],
  endReason: 'death',
  captures,
});
const ours = (tick: number, by = ['S1']): CaptureObservation => ({
  pointId: 'cp-forward',
  stage: 'ours',
  tick,
  by,
});
const neutral = (tick: number, by = ['S1']): CaptureObservation => ({
  pointId: 'cp-forward',
  stage: 'neutral',
  tick,
  by,
});
const rec = (id: string, spawnPointId: string, spawnTick: number): SoldierRecord => ({
  id,
  ordinal: Number(id.slice(1)),
  spawnPointId,
  spawnTick,
  segments: [
    {
      startTick: spawnTick,
      endTick: spawnTick + 600,
      waypoints: [
        { t: spawnTick, x: 0, y: 0, facing: 0 },
        { t: spawnTick + 600, x: 0, y: 0, facing: 0 },
      ],
      actions: [],
      endReason: 'death',
    },
  ],
});

describe('capture truth fold', () => {
  it('adds observed captures and reports the new point', () => {
    const r = applyCaptureObservation([], obs(1, 0, 3000, [neutral(2400), ours(2700)]));
    expect(r.captures.map((c) => [c.stage, c.tick, c.observedInAttempt])).toEqual([
      ['neutral', 2400, 1],
      ['ours', 2700, 1],
    ]);
    expect(r.changes).toEqual([{ pointId: 'cp-forward', before: null, after: 2700 }]);
  });

  it('a capture inside an observed window that is not re-observed is removed ("Point lost")', () => {
    const truth = applyCaptureObservation(
      [],
      obs(1, 0, 3000, [neutral(2400), ours(2700)]),
    ).captures;
    const r = applyCaptureObservation(truth, obs(2, 0, 2800, []));
    expect(r.captures).toEqual([]);
    expect(r.changes).toEqual([{ pointId: 'cp-forward', before: 2700, after: null }]);
  });

  it('captures outside the window are kept (only simulated time changes)', () => {
    const truth = applyCaptureObservation(
      [],
      obs(1, 0, 3000, [neutral(2400), ours(2700)]),
    ).captures;
    const r = applyCaptureObservation(truth, obs(2, 0, 1800, []));
    expect(r.captures).toEqual(truth);
    expect(r.changes).toEqual([]);
  });

  it('a stage is reached once: an earlier re-capture replaces the later stale one', () => {
    const truth = applyCaptureObservation(
      [],
      obs(1, 0, 3000, [neutral(2400), ours(2700)]),
    ).captures;
    // Attempt 2 simulated only up to 2200 but saw both stages earlier.
    const r = applyCaptureObservation(
      truth,
      obs(2, 0, 2200, [neutral(1800, ['S4']), ours(2100, ['S4'])]),
    );
    expect(r.captures.map((c) => [c.stage, c.tick, c.by])).toEqual([
      ['neutral', 1800, ['S4']],
      ['ours', 2100, ['S4']],
    ]);
    expect(r.changes).toEqual([{ pointId: 'cp-forward', before: 2700, after: 2100 }]);
  });

  it('missing captures on an observation count as none observed', () => {
    const truth = applyCaptureObservation([], obs(1, 0, 3000, [ours(2700)])).captures;
    const { captures: _c, ...noCaptures } = obs(2, 0, 3000, []);
    expect(applyCaptureObservation(truth, noCaptures).captures).toEqual([]);
  });

  it('captureChanges diffs ours ticks per point', () => {
    const t = (tick: number): CaptureTruth => ({ ...ours(tick), observedInAttempt: 1 });
    expect(captureChanges([t(10)], [t(10)])).toEqual([]);
    expect(captureChanges([t(10)], [t(12)])).toEqual([
      { pointId: 'cp-forward', before: 10, after: 12 },
    ]);
  });
});

describe('spawn options with forward points', () => {
  const truth: CaptureTruth[] = [{ ...ours(2700), observedInAttempt: 1 }];

  it('a forward point is offered only while ours, opening at its capture tick', () => {
    expect(deriveSpawnOptions(MISSION_03, [], [], RULES)).toEqual([
      { kind: 'new', spawnPointId: 'west', entryTick: 0 },
      { kind: 'new', spawnPointId: 'centre', entryTick: 0 },
      { kind: 'new', spawnPointId: 'east', entryTick: 0 },
    ]);
    const opts = deriveSpawnOptions(MISSION_03, [rec('S1', 'west', 0)], [], RULES, truth);
    expect(opts).toEqual([
      { kind: 'new', spawnPointId: 'west', entryTick: 120 },
      { kind: 'new', spawnPointId: 'centre', entryTick: 0 },
      { kind: 'new', spawnPointId: 'east', entryTick: 0 },
      { kind: 'new', spawnPointId: 'forward', entryTick: 2700 },
    ]);
    expect(spawnPointOpenTick(MISSION_03, 'forward', [])).toBeNull();
  });

  it('each forward point has its own slot clock', () => {
    const soldiers = [rec('S1', 'west', 0), rec('S2', 'forward', 2700), rec('S3', 'forward', 2820)];
    const o = deriveSpawnOptions(MISSION_03, soldiers, [], RULES, truth);
    expect(o.find((x) => x.kind === 'new' && x.spawnPointId === 'forward')).toEqual({
      kind: 'new',
      spawnPointId: 'forward',
      entryTick: 2940,
    });
    expect(o.find((x) => x.kind === 'new' && x.spawnPointId === 'west')).toMatchObject({
      entryTick: 120,
    });
  });

  it('slots never collide when the capture tick moves', () => {
    const next = (tick: number) =>
      deriveSpawnOptions(MISSION_03, [rec('S2', 'forward', 2700)], [], RULES, [
        { ...ours(tick), observedInAttempt: 1 },
      ]).find((o) => o.kind === 'new' && o.spawnPointId === 'forward');
    // Captured later than before: the soldier at 2700 doesn't count (never spawns now).
    expect(next(2800)).toMatchObject({ entryTick: 2800 });
    // Captured earlier: too close to them to fit in before, so right after.
    expect(next(2650)).toMatchObject({ entryTick: 2820 });
    // Much earlier: there's room before them.
    expect(next(2000)).toMatchObject({ entryTick: 2000 });
  });
});
