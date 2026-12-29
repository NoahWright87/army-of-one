import { describe, expect, it } from 'vitest';
import { carrySounds, listen, soundUnitsPerTick } from '../ai/senses';
import { getSoldier, getView } from '../sim';
import { alignToFrame } from '../tape/align';
import { lightningAge, snowDepth } from '../world/atmosphere';
import { visibilityFrom } from '../world/concealment';
import { isWalkable, syncNav } from '../world/nav';
import type { MapDef } from '../world/map';
import { arena, idle, run, soldierAt, world } from './helpers';

const walk = { ...idle(), move: { x: 1, y: 0 } };
const roof = { x: 100, y: 400, w: 400, h: 200 };

describe('winter weather and roofs', () => {
  it('slows movement as snow builds up, with dry footing under a roof', () => {
    const advance = (weather: MapDef['weather'], tick: number, sheltered = false) => {
      const w = world(arena({ weather, roofs: sheltered ? [roof] : [] }));
      const id = soldierAt(w, { x: 150, y: 500 });
      w.state.tick = tick;
      run(w, 12, { [id]: walk });
      return getSoldier(w, id)!.x;
    };
    const snow = { kind: 'snow' } as const;
    const full = 60 * 60;
    expect(snowDepth({ weather: snow }, full)).toBe(1);
    expect(advance(snow, full)).toBeLessThan(advance(snow, 0));
    expect(advance(snow, 0)).toBeLessThan(advance(undefined, 0));
    expect(advance(snow, full, true)).toBe(advance(undefined, 0, true));
  });

  it('lets infantry cross exposed frozen water and coast when movement input stops', () => {
    const water = [{ x: 200, y: 420, w: 180, h: 160 }];
    const w = world(arena({ water, ice: true }));
    const at = { x: 150, y: 500 };
    const id = soldierAt(w, at);
    const scout = getSoldier(w, id)!;
    run(w, 24, { [id]: walk });
    expect(scout.x).toBeGreaterThan(200);
    const before = scout.x;
    const frame = getView(w);
    expect(scout.iceStep).toBeDefined();
    delete scout.iceStep;
    alignToFrame(w, frame);
    expect(scout.iceStep).toEqual(frame.soldiers[0]!.iceStep);
    run(w, 12, { [id]: idle() });
    expect(scout.x).toBeGreaterThan(before + 5);
    expect(isWalkable(w, { x: 280, y: 500 })).toBe(true);
    expect(syncNav(w, true)).not.toBe(syncNav(w));
  });

  it('keeps water impassable for a tank and for infantry beneath a roof', () => {
    const water = [{ x: 250, y: 420, w: 150, h: 160 }];
    for (const [roleId, roofs] of [
      ['tank', []],
      ['rifleman', [roof]],
    ] as const) {
      const w = world(arena({ water, ice: true, roofs: [...roofs] }));
      const id = soldierAt(w, { x: 150, y: 500 }, { roleId });
      run(w, 180, { [id]: walk });
      expect(getSoldier(w, id)!.x, roleId).toBeLessThan(250);
    }
  });

  it('shelters AI hearing from thunder', () => {
    const hear = (sheltered: boolean) => {
      const w = world(
        arena({
          weather: { kind: 'thunderstorm', seed: 'test', openingStrikeTick: 90 },
          roofs: sheltered ? [roof] : [],
          squads: [
            {
              id: 'sq',
              order: { kind: 'guard' },
              members: [{ position: { x: 415, y: 500 }, facing: 0 }],
            },
          ],
        }),
      );
      const shooter = soldierAt(w, { x: 950, y: 500 });
      w.state.tick = 90;
      // From 535 units off: it takes a moment to get there ([D305]).
      carrySounds(w, [
        {
          kind: 'shotFired',
          tick: 90,
          by: shooter,
          fromX: 950,
          fromY: 500,
          angle: Math.PI,
          hitX: 850,
          hitY: 500,
        },
      ]);
      w.state.tick += Math.floor(535 / soundUnitsPerTick(w.tuning));
      listen(w);
      return getSoldier(w, 'E1')!.ai!.heat?.value ?? 0;
    };
    expect(hear(false)).toBe(0);
    expect(hear(true)).toBeGreaterThan(0);
  });

  it('shelters vision from precipitation and lightning and lets you look in under a roof', () => {
    const storm = { kind: 'thunderstorm', seed: 'test', openingStrikeTick: 90 } as const;
    const outside = { x: 80, y: 500 };
    const near = { x: 150, y: 500 };
    const far = { x: 420, y: 500 };
    const sight = (
      from: typeof near,
      to: typeof near,
      weather: MapDef['weather'],
      roofs = [roof],
      tick = 0,
    ) =>
      visibilityFrom(from, to, 1, undefined, undefined, undefined, {
        map: { weather, roofs },
        tick,
      });
    expect(sight(outside, near, storm)).toBeGreaterThan(0); // [D253]: only walls hide
    expect(sight(near, far, storm)).toBe(1);
    const fog = { kind: 'fog', banks: [{ x: 270, y: 500, radius: 240 }] } as const;
    const fogWeather = { ...fog, banks: [...fog.banks] };
    expect(sight(near, far, fogWeather)).toBe(1);
    expect(sight(near, far, fogWeather, [])).toBeLessThan(1);
    expect(lightningAge(storm, 90)).toBe(0);
    expect(sight(near, far, storm, [roof], 90)).toBe(1);
    expect(sight(near, far, storm, [], 90)).toBeGreaterThan(1);
    expect(sight(near, far, { kind: 'snow' }, [])).toBeGreaterThan(
      sight(near, far, { kind: 'rain' }, []),
    );
    expect(sight(near, far, { kind: 'snow' }, [])).toBeLessThan(1);
  });
});
