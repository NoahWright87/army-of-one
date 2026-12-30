import { describe, expect, it } from 'vitest';
import { DEFAULT_TUNING } from '../../content/tuning';
import { overwhelmed } from '../ai/brain';
import { IDLE_INPUT, type SoldierInput } from '../entities/soldier';
import { createWorld, getSoldier, spawnSoldier, step } from '../sim';
import { arena } from './helpers';

/** Throws a grenade at a rifleman behind sandbags; `cover`: a friend has been shooting past him. */
function throwAt(cover: boolean) {
  const world = createWorld(
    arena({
      cover: [{ id: 'bags', material: 'sandbags', rect: { x: 400, y: 400, w: 200, h: 24 } }],
      squads: [
        {
          id: 'q',
          order: { kind: 'guard' },
          members: [{ position: { x: 500, y: 372 }, facing: Math.PI / 2 }],
        },
      ],
    }),
    DEFAULT_TUNING,
  );
  const foe = world.state.soldiers[0]!;
  const roleId = 'kit:infantry/rifle/-/medium/frag+bandolier' as const;
  const thrower = spawnSoldier(world, 'a', { roleId, position: { x: 500, y: 650 } });
  const friend = spawnSoldier(world, 'a', { roleId, position: { x: 340, y: 690 } });
  const at = (id: string, off = 0): SoldierInput => {
    const s = getSoldier(world, id)!;
    s.hp = 100;
    return {
      ...IDLE_INPUT,
      aim: Math.atan2(foe.y - s.y, foe.x - s.x) + off,
      aimDistance: Math.hypot(foe.y - s.y, foe.x - s.x),
    };
  };
  let level = 0;
  let landed = -1;
  let evaded = -1;
  let thrown = false;
  for (let t = 0; t < 240 && foe.alive; t++) {
    step(
      world,
      new Map([
        [thrower, { ...at(thrower), ...(t >= 100 && !thrown ? { frag: true } : {}) }],
        [friend, { ...at(friend, 0.07), fire: cover && t > 20 }],
      ]),
    );
    const g = world.state.grenades?.[0];
    if (g && !thrown) level = overwhelmed(world, foe);
    thrown ||= !!g;
    if (landed < 0 && g?.landedTick !== undefined) landed = g.landedTick;
    if (evaded < 0 && foe.ai?.behavior === 'evade') evaded = world.state.tick;
  }
  return { level, landed, wait: evaded < 0 ? Infinity : evaded - landed };
}

describe('noticing a grenade ([D302])', () => {
  it('only once it lands, and quickly when nothing else is going on', () => {
    const calm = throwAt(false);
    expect(calm.landed).toBeGreaterThan(0);
    expect(calm.level).toBeLessThan(0.2);
    expect(calm.wait).toBeGreaterThan(0);
    expect(calm.wait).toBeLessThan(45);
  });

  it('much later under covering fire', () => {
    const pinned = throwAt(true);
    expect(pinned.level).toBeGreaterThan(0.6);
    expect(pinned.wait).toBeGreaterThan(throwAt(false).wait + 20);
  });
});
