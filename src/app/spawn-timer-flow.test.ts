/** Spawn timers in the game flow: what you pick is what you get, when its timer lets it in. */
import { expect, it } from 'vitest';
import { createHarness } from './test-harness';

async function respawn() {
  const h = createHarness();
  await h.game.newMission({ deploy: false });
  await h.settle(100);
  return h;
}

it('deploys the picked class once its timer is up, and infantry fills in before it', async () => {
  const h = await respawn();
  const timer = h.game.tuning.spawnTimers.seconds.heavy * 60;
  const option = h.ui.current!.latest.options[0]!;
  if (option.kind !== 'new') throw new Error('expected a new soldier');
  expect(option.entryTick).toBe(0);
  expect(h.game.roleTimer(option, 'gunner')).toMatchObject({ ready: false, waitTicks: timer });
  h.game.roleId = 'gunner';
  await h.game.deploy(option);
  const run = h.runs[0]!.run;
  expect(run.attempt.live).toMatchObject({ mode: 'new', roleId: 'gunner', entryTick: timer });
  expect(run.previewRoleId).toBe('gunner');
  run.requestKill();
  await h.settle();
  const next = h.game
    .options()
    .find((o) => o.kind === 'new' && o.spawnPointId === option.spawnPointId);
  expect(next).toMatchObject({ entryTick: 0 });
});

it('a class that can’t come here at all deploys as the free one', async () => {
  const h = await respawn();
  h.game.roleId = 'tank'; // by parachute
  await h.game.deploy(h.ui.current!.latest.options[0]!);
  expect(h.runs[0]!.run.attempt.live).toMatchObject({ mode: 'new', entryTick: 0 });
  expect(h.runs[0]!.run.previewRoleId).toBe('rifleman');
});
