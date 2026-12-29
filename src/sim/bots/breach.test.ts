import { describe, expect, it } from 'vitest';
import type { CoverDef } from '../world/map';
import { DEFAULT_TUNING } from '../../content/tuning';
import { arena } from '../__tests__/helpers';
import { createWorld, getSoldier, spawnSoldier, step } from '../sim';
import { findPath } from '../world/nav';
import { accessRoute } from './access-route';
import { breachInput, breachPending } from './breach';

const RIFLE = 'kit:infantry/rifle/-/medium/bandolier+boots' as const;
const GRENADES = 'kit:infantry/rifle/-/medium/frag+bandolier' as const;
const START = { x: 500, y: 800 };
const GOAL = { x: 500, y: 200 };

/** Wire right across at y = 500 (in pieces), less a gap from `gap` on. */
const wire = (gap = Infinity): CoverDef[] =>
  Array.from({ length: 10 }, (_, i) => ({
    id: `wire-${i}`,
    material: 'fence' as const,
    rect: { x: i * 100, y: 500, w: 100, h: 24 },
  })).filter((c) => c.rect.x < gap);

function setup(cover: CoverDef[], roleId: typeof RIFLE | typeof GRENADES = GRENADES) {
  const map = arena({ cover });
  const world = createWorld(map, DEFAULT_TUNING);
  const id = spawnSoldier(world, 'a', { position: START, roleId });
  return { world, id, me: getSoldier(world, id)! };
}

describe('ways through what can be broken', () => {
  it('plans to blow a hole when wire shuts the only way, then walks through it', () => {
    const { world, id, me } = setup(wire());
    expect(findPath(world, me, GOAL)).toBeNull();
    expect(accessRoute(world, me, GOAL).path).toBeNull();
    const route = accessRoute(world, me, GOAL, undefined, true);
    expect(route.breach).toMatchObject({ means: 'frag' });
    // It stops on this side, out of its own blast.
    expect(route.destination.y).toBeGreaterThan(524 + DEFAULT_TUNING.grenade.blastRadius);
    Object.assign(me, route.destination);
    const aim = -Math.PI / 2;
    for (let k = 0; k < 60 * 40 && breachPending(world, route.breach!); k++) {
      const work = breachInput(world, me, route.breach!);
      const input = { move: { x: 0, y: 0 }, aim, fire: false, interact: false, ...work };
      step(world, new Map([[id, input]]));
    }
    expect(breachPending(world, route.breach!)).toBe(false);
    expect(findPath(world, me, GOAL)).not.toBeNull();
  });

  it('goes round when that is quicker than breaking through', () => {
    const { world, me } = setup(wire(600));
    const route = accessRoute(world, me, GOAL, undefined, true);
    expect(route.path).not.toBeNull();
    expect(route.breach).toBeUndefined();
  });

  it('a charge under the wire is the way for someone whose bullets go through it', () => {
    const charge: CoverDef = {
      id: 'charge',
      material: 'drum',
      rect: { x: 230, y: 530, w: 24, h: 24 },
      charge: true,
    };
    const { world, me } = setup([...wire(), charge], RIFLE);
    const route = accessRoute(world, me, GOAL, undefined, true);
    expect(route.breach).toMatchObject({ target: 'charge', means: 'gun' });
  });

  it('gets as near as it can when nothing opens', () => {
    const { world, me } = setup([
      { id: 'slab', material: 'window', rect: { x: 0, y: 500, w: 1000, h: 24 } },
    ]);
    const route = accessRoute(world, me, GOAL, undefined, true);
    expect(route.partial).toBe(true);
    expect(route.breach).toBeUndefined();
    expect(route.destination.y).toBeLessThan(600);
  });

  it('waits while a friend stands by what it would blow up', () => {
    const { world, me } = setup(wire());
    const { breach, destination } = accessRoute(world, me, GOAL, undefined, true);
    Object.assign(me, destination);
    expect(breachInput(world, me, breach!)).not.toBeNull();
    spawnSoldier(world, 'a', { position: { x: breach!.at.x, y: breach!.at.y + 50 } });
    expect(breachInput(world, me, breach!)).toBeNull();
  });
});
