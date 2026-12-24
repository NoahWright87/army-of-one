import { describe, expect, it } from 'vitest';
import { startLoadout, kitId } from '../../content/loadouts';
import { DEFAULT_TUNING, type Tuning } from '../../content/tuning';
import { meters } from '../../content/units';
import { arena } from '../__tests__/helpers';
import { IDLE_INPUT } from '../entities/soldier';
import { createWorld, getSoldier, spawnSoldier, step } from '../sim';
import type { World } from '../state';
import type { MapDef } from '../world/map';
import { carriesGear } from '../combat/weapons';
import { gearFor } from './gear';

const RIFLE = startLoadout('infantry');
const FRAG = kitId({ ...RIFLE, gear: ['frag', 'bandolier'] });
const MOLOTOV = kitId({ ...RIFLE, gear: ['molotov', 'bandolier'] });
const NONE = kitId({ ...RIFLE, gear: ['bandolier'] });

function setup(roleId: string, extra: Partial<MapDef> = {}) {
  const world = createWorld(arena(extra), DEFAULT_TUNING);
  const id = spawnSoldier(world, 'a', { roleId: roleId as never, position: { x: 100, y: 500 } });
  return { world, s: getSoldier(world, id)! };
}
const at = (m: number) => ({ x: 100 + meters(m), y: 500 });

describe('throwing gear ([D240])', () => {
  it('throws what it carries, in reach and not at its own feet', () => {
    const frag = setup(FRAG);
    expect(gearFor(frag.world, frag.s, at(8))).toBe('frag');
    expect(gearFor(frag.world, frag.s, at(2))).toBeNull();
    expect(gearFor(frag.world, frag.s, at(18))).toBeNull();
    const fire = setup(MOLOTOV);
    expect(gearFor(fire.world, fire.s, at(8))).toBe('molotov');
    const none = setup(NONE);
    expect(gearFor(none.world, none.s, at(8))).toBeNull();
  });

  it('not over a wall, nor onto a friend', () => {
    const wall = setup(FRAG, { walls: [{ x: 250, y: 300, w: 20, h: 400 }] });
    expect(gearFor(wall.world, wall.s, at(8))).toBeNull();
    const mate = setup(FRAG);
    spawnSoldier(mate.world, 'a', { position: { x: at(8).x + 20, y: 520 } });
    expect(gearFor(mate.world, mate.s, at(8))).toBeNull();
  });

  /** Frag grenades enemy Riflemen throw at a soldier standing still for ten seconds. */
  function enemyThrows(share: number): number {
    const tuning: Tuning = structuredClone(DEFAULT_TUNING);
    tuning.ai.gear.riflemanFragShare = share;
    tuning.soldier.maxHp = 100000;
    const world: World = createWorld(
      arena({
        squads: [
          {
            id: 'g',
            order: { kind: 'guard' },
            members: [
              { position: { x: 500, y: 460 }, facing: Math.PI },
              { position: { x: 500, y: 540 }, facing: Math.PI },
            ],
          },
        ],
      }),
      tuning,
    );
    const id = spawnSoldier(world, 'a', { position: { x: 120, y: 500 } });
    let n = 0;
    for (let i = 0; i < 600; i++) {
      step(world, new Map([[id, IDLE_INPUT]]));
      n += world.state.events.filter((e) => e.kind === 'grenadeThrown').length;
    }
    return n;
  }

  it('about 1 in 4 enemy Riflemen carry and throw them ([D241])', () => {
    expect(enemyThrows(0)).toBe(0);
    expect(enemyThrows(1)).toBeGreaterThan(0);

    const members = Array.from({ length: 200 }, (_, i) => ({
      position: { x: 100 + (i % 20) * 40, y: 100 + Math.floor(i / 20) * 80 },
    }));
    const carriers = () => {
      const world = createWorld(
        arena({ squads: [{ id: 'g', order: { kind: 'guard' }, members }] }),
        DEFAULT_TUNING,
      );
      const ids = world.state.soldiers.filter((s) => carriesGear(world, s, 'frag'));
      return ids.map((s) => s.id);
    };
    expect(carriers().length).toBeGreaterThan(30);
    expect(carriers().length).toBeLessThan(70);
    expect(carriers()).toEqual(carriers());
  });
});
