import { describe, expect, it } from 'vitest';
import { DEFAULT_TUNING, CAMPAIGN_AUTOPILOT, withTuning } from '../content/tuning';
import { meters } from '../content/units';
import { registerMap } from '../content/maps';
import type { LaneEnd, LaneTruth, SpawnOption } from '../contracts/mission';
import { arena } from '../sim/__tests__/helpers';
import { IDLE_INPUT } from '../sim/entities/soldier';
import { createWorld, getView, spawnSoldier } from '../sim/sim';
import { Tape, tapeFrame } from '../sim/tape/tape';
import type { WorldView } from '../sim/view';
import { bestResume, canSave, casualtiesOf, fitAtEnd, fitToResume } from './autopilot-teamwork';
import { CampaignAutopilot } from './campaign-autopilot';
import { createHarness } from './test-harness';

const lane = (soldierId: string, end: LaneEnd): LaneTruth => ({
  soldierId,
  recordedFrom: 0,
  recordedTo: 9999,
  spans: [],
  markers: [],
  end,
});
const resume = (soldierId: string, seconds: number): SpawnOption => ({
  kind: 'resume',
  soldierId,
  resumeTick: seconds * 60,
  leadInFromTick: 0,
});

describe('which echo to resume ([D299])', () => {
  const options = [resume('S1', 100), resume('S2', 26), resume('S3', 90)];
  const lanes = options.map((o) =>
    lane(o.kind === 'resume' ? o.soldierId : '', { kind: 'open', tick: 0, hp: 1 }),
  );

  it('prefers the latest, not the newest soldier', () => {
    expect(bestResume(options, lanes, () => true)).toEqual(options[0]);
    expect(bestResume(options, lanes, (o) => o.soldierId !== 'S1')).toEqual(options[2]);
    expect(bestResume(options, lanes, () => false)).toBeUndefined();
  });

  it('goes back a little to save a friend, but not across the whole battle', () => {
    expect(
      bestResume(
        options,
        lanes,
        () => true,
        (o) => o.soldierId === 'S3',
      ),
    ).toEqual(options[2]);
    expect(
      bestResume(
        options,
        lanes,
        () => true,
        (o) => o.soldierId === 'S2',
      ),
    ).toEqual(options[0]);
  });
});

describe('health against danger ([D299])', () => {
  const world = createWorld(arena(), DEFAULT_TUNING);
  const id = spawnSoldier(world, 'a');
  const view = getView(world);
  const me = view.soldiers[0]!;
  const with_ = (role: 'enemy' | 'echo', n: number): WorldView['soldiers'] =>
    Array.from({ length: n }, (_, i) => ({ ...me, id: `${role}${i}`, role, x: me.x + 60 + i }));
  const fit = (hp: number, foes: number, friends = 0) =>
    fitToResume(
      { ...view, soldiers: [me, ...with_('enemy', foes), ...with_('echo', friends)] },
      id,
      hp,
    );

  it('wants the nearly dead left alone unless nothing is near', () => {
    expect(fit(0.2, 0)).toBe(true);
    expect(fit(0.2, 1)).toBe(false);
    expect(fit(0.2, 1, 6)).toBe(false);
  });

  it('asks for more health the more foes there are, less with friends around', () => {
    expect(fit(0.35, 1)).toBe(true);
    expect(fit(0.35, 3)).toBe(false);
    expect(fit(0.35, 3, 4)).toBe(true);
    expect(fit(1, 12)).toBe(true);
  });

  it('counts recent hits', () => {
    const tape = new Tape([
      tapeFrame({ ...view, tick: 0 }, []),
      tapeFrame({ ...view, tick: 60 }, [{ kind: 'damaged', target: id, amount: 5, tick: 60 }]),
      tapeFrame({ ...view, tick: 240 }, []),
    ]);
    expect(fitAtEnd(tape, id, 0, 0.15)).toBe(true);
    expect(fitAtEnd(tape, id, 60, 0.15)).toBe(false);
    expect(fitAtEnd(tape, id, 240, 0.15)).toBe(true);
    expect(fitAtEnd(tape, id, 241, 0.15)).toBe(false);
  });

  it('knows who died where, by whom, and whether there is time to help', () => {
    const killer = { ...me, id: 'E1', role: 'enemy' as const, x: me.x + 200 };
    const tape = new Tape([
      tapeFrame({ ...view, tick: 599, soldiers: [me, killer] }, []),
      tapeFrame({ ...view, tick: 600, soldiers: [{ ...me, alive: false }, killer] }, [
        { kind: 'soldierDied', tick: 600, id, cause: 'rifle', by: 'E1' },
      ]),
      tapeFrame({ ...view, tick: 601, soldiers: [{ ...me, alive: false }, killer] }, []),
    ]);
    const [c] = casualtiesOf(tape, [lane(id, { kind: 'death', tick: 600 })]);
    expect(c).toMatchObject({ id, tick: 600, killer: { x: killer.x } });
    const speed = DEFAULT_TUNING.soldier.speed;
    expect(canSave(c!, me, 300, speed)).toBe(true);
    expect(canSave(c!, me, 599, speed)).toBe(false);
    expect(canSave(c!, { x: me.x + meters(60), y: me.y }, 300, speed)).toBe(false);
  });
});

describe('waiting for friends ([D299])', () => {
  const exit = {
    id: 'exit',
    nameKey: 'capture.gallery.name' as const,
    position: { x: 900, y: 500 },
    objective: true,
  };
  /** Foes well past the first rally stop, with their backs turned or (`facing` π) looking our way. */
  const play = async (foes: number, lives: number, facing = 0, tune = {}) => {
    const map = arena({
      roles: ['rifleman'],
      capturePoints: [exit],
      squads: [
        {
          id: 'guards',
          order: { kind: 'guard' },
          members: Array.from({ length: foes }, (_, i) => ({
            position: { x: 880, y: 300 + i * 40 },
            facing,
          })),
        },
      ],
    });
    registerMap(map);
    const errors: string[] = [];
    const bot = new CampaignAutopilot(map, (e) => errors.push(e));
    const h = createHarness({
      map,
      tuning: withTuning(DEFAULT_TUNING, {
        senses: { enabled: false },
        autopilot: { ...CAMPAIGN_AUTOPILOT, ...tune },
      }),
      battle: () => ({ start: (run) => bot.attach(run), stop: () => {} }),
    });
    await h.game.newMission();
    const outs: { id: string; steppedOut: boolean; tick: number; shotAt: boolean }[] = [];
    for (let i = 0; i < lives && h.game.flow.kind === 'respawn'; i++) {
      await bot.deploy(h.game);
      const { run } = h.runs[i]!;
      let shotAt = false;
      while (!run.ended) {
        run.step(IDLE_INPUT);
        shotAt ||= run.attempt.world.state.events.some(
          (e) => (e.kind === 'damaged' || e.kind === 'nearMiss') && e.target === run.liveId,
        );
      }
      await h.settle();
      outs.push({ id: run.liveId, steppedOut: run.steppedOut, tick: run.tick, shotAt });
    }
    expect(errors).toEqual([]);
    return outs;
  };

  it('steps out unnoticed before a far stronger group, and brings somebody else', async () => {
    const outs = await play(6, 3);
    expect(outs[0]!.steppedOut).toBe(true);
    expect(outs[0]!.tick).toBeLessThan(CAMPAIGN_AUTOPILOT.stalledSeconds * 60);
    expect(outs[1]!.id).not.toBe(outs[0]!.id);
    expect(new Set(outs.map((o) => o.id)).size).toBe(3);
  });

  it('gets out of a hopeless fight that has already started, but stays in a merely bad one', async () => {
    // Never on sight alone: only the rule for a fight in progress is left.
    const underFire = { musterRatio: 1000 };
    const [hopeless] = await play(10, 1, Math.PI, underFire);
    expect(hopeless).toMatchObject({ steppedOut: true, shotAt: true });
    const [bad] = await play(3, 1, Math.PI, underFire);
    expect(bad).toMatchObject({ steppedOut: false, shotAt: true });
  });

  it('fights an even match', async () => {
    const [first] = await play(1, 1);
    expect(first!.steppedOut).toBe(false);
  });
});

it('defends what it took for as long as it lives, and never gives up on a won position', async () => {
  const map = arena({
    roles: ['rifleman'],
    capturePoints: [
      {
        id: 'bridge',
        nameKey: 'capture.gallery.name' as const,
        position: { x: 400, y: 500 },
        objective: true,
      },
    ],
    // Has to die to win, and never comes: the battle stays open.
    squads: [
      {
        id: 'far',
        order: { kind: 'guard' },
        objective: true,
        members: [{ position: { x: 950, y: 950 }, facing: 0 }],
      },
    ],
    walls: [
      { x: 850, y: 850, w: 150, h: 20 },
      { x: 850, y: 850, w: 20, h: 150 },
    ],
  });
  registerMap(map);
  const errors: string[] = [];
  const bot = new CampaignAutopilot(map, (e) => errors.push(e));
  const h = createHarness({
    map,
    tuning: DEFAULT_TUNING,
    battle: () => ({ start: (run) => bot.attach(run), stop: () => {} }),
  });
  await h.game.newMission();
  await bot.deploy(h.game);
  const { run } = h.runs[0]!;
  while (!run.ended && run.tick < 60 * 170) run.step(IDLE_INPUT);
  expect(errors).toEqual([]);
  expect(run.ended).toBe(false);
  expect(run.attempt.world.state.capturePoints[0]!.stage).toBe('ours');
  const s = run.attempt.liveSoldier()!;
  expect(Math.hypot(s.x - 400, s.y - 500)).toBeLessThan(CAMPAIGN_AUTOPILOT.guardRadius);
});
