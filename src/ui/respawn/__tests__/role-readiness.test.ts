import { expect, it } from 'vitest';
import type { RoleId, SpawnOption } from '../../../contracts/mission';
import { arena } from '../../../sim/__tests__/helpers';
import type { RoleTimer } from '../../../timeline/spawn-options';
import { roleReadiness, timerText } from '../respawn-model';

const o = { kind: 'new', spawnPointId: 'a', entryTick: 600 } as const satisfies SpawnOption;
const map = arena({
  spawnPoints: [
    {
      id: 'a',
      nameKey: 'a',
      position: { x: 1, y: 1 },
      facing: 0,
      kind: 'initial',
      arrival: { kind: 'run' },
    },
  ],
});
const timer = (over: Partial<RoleTimer>) => ({
  map,
  timerOf: (_: unknown, roleId: RoleId): RoleTimer => ({
    roleId,
    option: o,
    ready: true,
    waitTicks: 0,
    timerTicks: 900,
    ...over,
  }),
});

it('says NOW, how much longer, or why never', () => {
  expect(roleReadiness(timer({}), o, 'gunner')).toEqual({
    blocked: null,
    label: 'NOW',
    waiting: 0,
    tick: 600,
    timer: 'Every 0:15',
  });
  const later = timer({ ready: false, waitTicks: 290, option: { ...o, entryTick: 890 } });
  expect(roleReadiness(later, o, 'gunner')).toMatchObject({ label: '+00:05', tick: 890 });
  expect(roleReadiness(later, o, 'gunner').waiting).toBeCloseTo(290 / 900);
  expect(roleReadiness(timer({ option: null }), o, 'gunner')).toMatchObject({
    blocked: 'role.card.pointLost',
    label: '',
  });
  const airdrop = { ...map, spawnPoints: [{ ...map.spawnPoints[0]!, arrival: undefined }] };
  expect(roleReadiness({ ...timer({}), map: airdrop }, o, 'tank').blocked).toBe(
    'role.card.noAirdrop',
  );
  expect(roleReadiness({ ...timer({}), roles: ['rifleman'] }, o, 'gunner').blocked).toBe(
    'role.card.locked',
  );
  expect(timerText(0)).toBe('Always ready');
});
