import { expect, it } from 'vitest';
import { DEFAULT_TUNING, withTuning } from '../../content/tuning';
import { damageSoldier } from '../../sim/combat/damage';
import { IDLE_INPUT } from '../../sim/entities/soldier';
import { arena } from '../../sim/__tests__/helpers';
import { createHarness } from '../test-harness';
import { LocalAutopilotSquad } from './local-squad';

it('records local teammates in one world, steps them out with the primary and resumes nearby survivors', async () => {
  const map = arena({
    roles: ['rifleman'],
    capturePoints: [
      {
        id: 'exit',
        nameKey: 'capture.gallery.name',
        position: { x: 900, y: 500 },
        objective: true,
      },
    ],
  });
  const errors: string[] = [];
  const squad = new LocalAutopilotSquad(map, 1, (_index, message) => errors.push(message));
  const h = createHarness({
    map,
    tuning: withTuning(DEFAULT_TUNING, { ai: { enabled: false } }),
    localCompanions: (game, live) => squad.plan(game, live),
    battle: () => ({ start() {}, stop() {} }),
  });
  await h.game.newMission({ deploy: false });
  await h.game.deploy(h.game.options()[0]!);
  const run = h.game.run!;
  for (let i = 0; i < 240; i++) run.step(IDLE_INPUT);
  const teammate = run.view().soldiers.find((soldier) => soldier.teammate)!;
  expect(teammate.id).toBe('S2');
  expect(teammate.x).toBeGreaterThan(100);
  expect(run.attempt.localLives).toHaveLength(1);
  expect(run.stepOut()).toBe(true);
  const tick = run.tick;
  expect(h.game.mission.soldiers.map((soldier) => soldier.id)).toEqual(['S1', 'S2']);
  expect(h.game.mission.lanes.map((lane) => lane.end.kind)).toEqual(['open', 'open']);
  expect(h.game.mission.soldiers[1]!.segments[0]!.endReason).toBe('stepOut');
  expect(h.game.mission.soldiers[1]!.segments[0]!.endTick).toBe(tick);
  await h.settle();
  const primary = h.game
    .options()
    .find((option) => option.kind === 'resume' && option.soldierId === 'S1')!;
  await h.game.deploy(primary);
  const resumed = h.game.run!;
  for (let i = 0; i < 240; i++) resumed.step(IDLE_INPUT);
  expect(resumed.view().soldiers.find((soldier) => soldier.teammate)?.id).toBe('S2');
  resumed.requestKill();
  resumed.step(IDLE_INPUT);
  expect(resumed.ended).toBe(true);
  expect(h.game.mission.soldiers[1]!.segments).toHaveLength(2);
  expect(h.game.mission.soldiers[1]!.segments[1]!.startTick).toBe(tick + 1);
  expect(h.game.mission.soldiers[1]!.segments[1]!.endReason).toBe('stepOut');
  expect(h.game.mission.soldiers[1]!.segments[1]!.endTick).toBe(resumed.tick);
  expect(h.game.mission.lanes.find((lane) => lane.soldierId === 'S2')?.end.kind).toBe('open');
  expect(errors).toEqual([]);
});

it('budgets all four simultaneous soldiers from the same balance', async () => {
  const map = arena({
    roles: ['rifleman', 'gunner'],
    economy: { startMoney: 50, baseIncomePerSecond: 0 },
  });
  const squad = new LocalAutopilotSquad(map, 3, () => {});
  const h = createHarness({
    map,
    localCompanions: (game, live) => squad.plan(game, live),
    battle: () => ({ start() {}, stop() {} }),
  });
  await h.game.newMission({ deploy: false });
  h.game.roleId = 'gunner';
  await h.game.deploy(h.game.options()[0]!);
  const run = h.game.run!;
  expect(run.previewRoleId).toBe('gunner');
  expect(run.attempt.localLives.map((life) => life.mode === 'new' && life.roleId)).toEqual([
    'rifleman',
    'rifleman',
    'rifleman',
  ]);
  expect(run.money?.()?.balance).toBe(0);
});

it('replaces a fallen secondary without ending the primary run', async () => {
  const map = arena({
    roles: ['rifleman'],
    capturePoints: [
      {
        id: 'exit',
        nameKey: 'capture.gallery.name',
        position: { x: 900, y: 500 },
        objective: true,
      },
    ],
  });
  const squad = new LocalAutopilotSquad(map, 1, () => {});
  const h = createHarness({
    map,
    tuning: withTuning(DEFAULT_TUNING, { ai: { enabled: false } }),
    localCompanions: (game, live) => squad.plan(game, live),
    battle: () => ({ start() {}, stop() {} }),
  });
  await h.game.newMission({ deploy: false });
  await h.game.deploy(h.game.options()[0]!);
  const run = h.game.run!;
  for (let i = 0; i < 240; i++) run.step(IDLE_INPUT);
  const teammate = run.attempt.world.state.soldiers.find((soldier) => soldier.id === 'S2')!;
  damageSoldier(run.attempt.world, teammate, teammate.hp + 1, undefined, 'test');
  for (
    let i = 0;
    i < 400 && !run.view().soldiers.some((soldier) => soldier.id === 'S3' && soldier.teammate);
    i++
  )
    run.step(IDLE_INPUT);
  expect(h.game.run).toBe(run);
  expect(run.ended).toBe(false);
  expect(run.view().soldiers.some((soldier) => soldier.id === 'S3' && soldier.teammate)).toBe(true);
  expect(run.stepOut()).toBe(true);
  expect(h.game.mission.soldiers.map((soldier) => soldier.id)).toEqual(['S1', 'S2', 'S3']);
  expect(h.game.mission.soldiers[1]!.segments[0]!.endReason).toBe('death');
});
