import { expect, it } from 'vitest';
import { IDLE_INPUT } from '../../sim/entities/soldier';
import { getSoldier } from '../../sim/sim';
import { SharedBattle } from './battle';

it('applies a teammate’s action to both views without granting control of the host soldier', () => {
  const battle = new SharedBattle();
  expect(battle.deploy('host', 'west')).toBe(true);
  expect(battle.step()).toBe(false);
  expect(battle.deploy('guest', 'forward')).toBe(false);
  expect(battle.deploy('guest', 'east')).toBe(true);
  const [host, guest] = battle.frame('host').lives;
  const hostSoldier = getSoldier(battle.world, host!.id)!;
  const guestSoldier = getSoldier(battle.world, guest!.id)!;
  const hostX = hostSoldier.x;
  const lever = battle.world.map.levers!.find((item) => item.id === 'm3-lever-gate-s')!;
  Object.assign(guestSoldier, lever.position);
  battle.input('guest', hostSoldier.id, { ...IDLE_INPUT, move: { x: 1, y: 0 } });
  battle.input('guest', guestSoldier.id, { ...IDLE_INPUT, interact: true });
  expect(battle.step()).toBe(true);
  expect(hostSoldier.x).toBe(hostX);
  for (const seat of ['host', 'guest'] as const) {
    const { view } = battle.frame(seat);
    expect(view.gates[0]?.open).toBe(true);
    expect(view.events).toContainEqual(
      expect.objectContaining({ kind: 'interacted', by: guestSoldier.id, targetId: lever.id }),
    );
  }
});
