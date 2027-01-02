/** Cooldowns in the game flow: you get what you pick once enough others were sent. */
import { expect, it } from 'vitest';
import { DEFAULT_TUNING, withTuning } from '../content/tuning';
import { IDLE_INPUT } from '../sim/entities/soldier';
import { createHarness } from './test-harness';

const tuning = withTuning(DEFAULT_TUNING, {
  ai: { enabled: false },
  cooldowns: { first: 1, spawns: { heavy: 2 } },
});

async function respawn() {
  const h = createHarness({ tuning });
  await h.game.newMission({ deploy: false });
  await h.settle(100);
  /** Deploys from the first spawn point, dies, and says who it was. */
  const live = async () => {
    const option = h.game.options().find((o) => o.kind === 'new')!;
    await h.game.deploy(option);
    const { run } = h.runs.at(-1)!;
    const role = run.previewRoleId;
    for (let i = 0; i < 600 && !run.willHonorInput; i++) run.step(IDLE_INPUT);
    run.step(IDLE_INPUT);
    run.requestKill();
    for (let i = 0; i < 600 && !run.ended; i++) run.step(IDLE_INPUT);
    await h.settle();
    return role;
  };
  return { h, live };
}

it('sends infantry until the picked class has cooled down, then it, then infantry again', async () => {
  const { h, live } = await respawn();
  h.game.roleId = 'gunner';
  const roles = [];
  for (let i = 0; i < 6; i++) roles.push(await live());
  expect(roles).toEqual(['rifleman', 'rifleman', 'gunner', 'rifleman', 'rifleman', 'gunner']);
});

it('looking at another time changes nothing: only sending someone does', async () => {
  const { h, live } = await respawn();
  const left = () => {
    const o = h.game.options().find((x) => x.kind === 'new')!;
    if (o.kind !== 'new') throw new Error('expected a new soldier');
    return [0, 600, 60_000].map(
      (entryTick) => h.game.roleStatus({ ...o, entryTick }, 'gunner').left,
    );
  };
  expect(left()).toEqual([2, 2, 2]);
  await live();
  expect(left()).toEqual([1, 1, 1]);
});

it('a class that can’t come here at all deploys as the free one', async () => {
  const { h, live } = await respawn();
  h.game.roleId = 'tank'; // by parachute
  expect(await live()).toBe('rifleman');
});
