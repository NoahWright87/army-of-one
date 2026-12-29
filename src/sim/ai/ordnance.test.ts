import { describe, expect, it } from 'vitest';
import { DEFAULT_TUNING } from '../../content/tuning';
import { arena } from '../__tests__/helpers';
import { blastReach } from '../combat/blast';
import { createWorld, getSoldier, spawnSoldier } from '../sim';
import type { CoverMaterial, MapDef } from '../world/map';
import { bestShell, fragWorth, rocketWorth } from './ordnance';
import { bestTrade, quietDanger } from './trade';

const ROCKETS = 'kit:demolitions/bazooka/-/medium/frag+bandolier' as const;

function setup(extra: Partial<MapDef>, foes: { x: number; y: number }[], roleId?: typeof ROCKETS) {
  const world = createWorld(
    arena({
      squads: [
        {
          id: 'q',
          order: { kind: 'guard' },
          members: foes.map((position) => ({ position, facing: Math.PI / 2 })),
        },
      ],
      ...extra,
    }),
    DEFAULT_TUNING,
  );
  const me = getSoldier(
    world,
    spawnSoldier(world, 'a', { position: { x: 500, y: 640 }, ...(roleId ? { roleId } : {}) }),
  )!;
  const known = world.state.soldiers
    .filter((s) => s.team === 'enemy')
    .map((soldier) => ({ soldier, at: { x: soldier.x, y: soldier.y } }));
  return { world, me, known };
}
const bags = (material: CoverMaterial, x = 400) => ({
  cover: [{ id: 'c', material, rect: { x, y: 400, w: 200, h: 24 } }],
});

describe('what a rocket or grenade is worth ([D303])', () => {
  it('cover hardly takes from a grenade', () => {
    const a = setup(bags('sandbags'), [{ x: 500, y: 370 }]);
    expect(fragWorth(a.world, a.me, a.me, a.known[0]!.at, a.known)).toBeGreaterThan(70);
  });

  it('a rocket is for the one beside a wall, not in the open or behind cover', () => {
    const at = [{ x: 500, y: 370 }];
    const worth = (extra: Partial<MapDef>) => {
      const a = setup(extra, at, ROCKETS);
      return rocketWorth(a.world, a.me, a.me, at[0]!, a.known);
    };
    const wall = worth({ walls: [{ x: 300, y: 320, w: 400, h: 24 }] });
    expect(wall).toBeGreaterThan(worth({}));
    expect(wall).toBeGreaterThan(worth(bags('sandbags')));
  });

  it('picks that one, and never blows up a friend for it', () => {
    const walls = [{ x: 500, y: 320, w: 300, h: 24 }];
    const a = setup(
      { walls },
      [
        { x: 380, y: 370 },
        { x: 620, y: 370 },
      ],
      ROCKETS,
    );
    expect(bestShell(a.world, a.me, a.known)?.foe).toBe(a.known[1]);
    spawnSoldier(a.world, 'a', { position: { x: 620, y: 395 } });
    expect(bestShell(a.world, a.me, a.known)?.foe).not.toBe(a.known[1]);
  });
});

describe('cover a rocket goes off against ([D301])', () => {
  it("doesn't shelter whoever is behind it, unless it's a bunker's slit", () => {
    for (const material of ['sandbags', 'bunkerWindow'] as const) {
      const { world, known } = setup(bags(material), [{ x: 500, y: 385 }]);
      const share = (hit?: string) =>
        blastReach(world, { x: 500, y: 424 }, known[0]!.soldier, 70, undefined, hit).share;
      if (material === 'sandbags') expect(share('c')).toBeCloseTo(share() * 2);
      else expect(share('c')).toBe(share());
    }
  });
});

describe('guns that are quiet for now', () => {
  it('counts a reload, and nothing once it can shoot', () => {
    const { world, me, known } = setup({}, [{ x: 500, y: 370 }]);
    expect(quietDanger(world, known)).toBeNull();
    known[0]!.soldier.reload = { gun: 'rifle', until: world.state.tick + 120 };
    expect(quietDanger(world, known)!(me)).toBeCloseTo(0.9);
  });
});

describe('good trades', () => {
  it("doesn't send it through a wall", () => {
    // Only a spot on the far side of the wall would do.
    const { world, me, known } = setup({ walls: [{ x: 0, y: 560, w: 1000, h: 24 }] }, [
      { x: 500, y: 500 },
    ]);
    known[0]!.soldier.reload = { gun: 'rifle', until: world.state.tick + 600 };
    expect(bestTrade(world, me, known)).toBeNull();
  });
});
