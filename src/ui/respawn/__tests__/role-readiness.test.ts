import { expect, it } from 'vitest';
import type { RoleId, SpawnOption } from '../../../contracts/mission';
import { arena } from '../../../sim/__tests__/helpers';
import type { RoleStatus } from '../../../timeline/cooldowns';
import { cantSend, cooldownText, roleReadiness, roleToSend } from '../respawn-model';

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
const props = (over: Partial<RoleStatus>) => ({
  map,
  statusOf: (_: unknown, roleId: RoleId): RoleStatus => ({
    option: o,
    left: 0,
    cooldown: 7,
    ...(roleId === 'rifleman' ? { cooldown: 0 } : over),
  }),
});

it('says NOW, how many to send first, or why never', () => {
  const now = roleReadiness(props({}), o, 'gunner');
  expect(now).toMatchObject({ label: 'NOW', waiting: 0, tick: 600, cooldown: '1 in 8' });
  expect(cantSend(now)).toBeNull();
  const later = roleReadiness(props({ left: 5 }), o, 'gunner');
  expect(later).toMatchObject({ blocked: null, label: '5' });
  expect(later.waiting).toBeCloseTo(5 / 7);
  expect(cantSend(later)).toBe('SEND 5 MORE FIRST');
  expect(roleReadiness(props({ option: null }), o, 'gunner').blocked).toBe('role.card.pointLost');
  const airdrop = { ...map, spawnPoints: [{ ...map.spawnPoints[0]!, arrival: undefined }] };
  expect(roleReadiness({ ...props({}), map: airdrop }, o, 'tank').blocked).toBe(
    'role.card.noAirdrop',
  );
  expect(roleReadiness({ ...props({}), roles: ['rifleman'] }, o, 'gunner').blocked).toBe(
    'role.card.locked',
  );
  expect(cooldownText(0)).toBe('Always ready');
});

it('opens on your last pick, or on infantry while that one is cooling down', () => {
  expect(roleToSend({ ...props({}), roleId: 'gunner' }, o)).toBe('gunner');
  expect(roleToSend({ ...props({ left: 1 }), roleId: 'gunner' }, o)).toBe('rifleman');
});
