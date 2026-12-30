import { describe, expect, it } from 'vitest';
import { hashState } from '../core/hash';
import { getSoldier, getView } from '../sim';
import { addSmoke } from '../world/concealment';
import type { MapDef } from '../world/map';
import { castSight, seesBody, seesGround, sightScene, sightZone, type Eye } from '../world/vision';
import { arena, idle, run, soldierAt, walk, world } from './helpers';

const E = { x: 200, y: 500 };
/** Someone at E looking east. */
function look(map: Partial<MapDef>, change?: (w: ReturnType<typeof world>) => void) {
  const w = world(arena(map));
  change?.(w);
  const scene = sightScene(w.map, w.tuning, getView(w));
  const eye: Eye = { ...E, look: 0, range: 400 };
  const fan = castSight(scene, eye, 0.5);
  return {
    w,
    ground: (x: number, y: number) => seesGround(fan, { x, y }),
    body: (x: number, y: number) => seesBody(scene, fan, { x, y }, undefined, 10),
  };
}

describe('sight ([D219])', () => {
  it('is clear in a 50° cone, dim to 90° and 20% further, and all round close by', () => {
    const v = world(arena()).tuning.vision;
    const at = (deg: number, d: number) => {
      const a = (deg * Math.PI) / 180;
      return sightZone(v, E, 0, { x: E.x + Math.cos(a) * d, y: E.y + Math.sin(a) * d }, 400);
    };
    expect([at(0, 390), at(24, 390), at(-24, 390)]).toEqual(['clear', 'clear', 'clear']);
    expect([at(26, 200), at(-44, 200), at(0, 410), at(0, 479)]).toEqual(Array(4).fill('edge'));
    expect([at(46, 200), at(0, 481), at(180, 200)]).toEqual([null, null, null]);
    expect(at(180, v.nearRadius - 1)).toBe('clear');
  });

  it('stops at walls: neither ground nor bodies show behind them', () => {
    const s = look({ walls: [{ x: 350, y: 440, w: 20, h: 120 }] });
    expect(s.ground(330, 500)).toBe(true);
    expect(s.ground(355, 500)).toBe(true); // the wall itself
    expect(s.ground(450, 500)).toBe(false);
    expect(s.body(330, 500)).toBe('clear');
    expect(s.body(450, 500)).toBeNull();
    expect(s.body(450, 330)).toBe('edge'); // past its end, off to the side
  });

  it('is shortened by smoke', () => {
    const open = look({});
    const smoky = look({}, (w) => addSmoke(w, 'puff', { x: 330, y: 500 }, 70));
    expect(open.body(500, 500)).toBe('clear');
    expect(open.ground(500, 500)).toBe(true);
    expect(smoky.body(500, 500)).toBeNull();
    expect(smoky.ground(500, 500)).toBe(false);
  });

  it('shows the first bush in a line, and hides what is past it', () => {
    const bush = (id: string, x: number) => ({
      id,
      kind: 'bush' as const,
      rect: { x, y: 440, w: 60, h: 120 },
    });
    const s = look({ concealment: [bush('b1', 400), bush('b2', 480)] });
    expect(s.ground(390, 500)).toBe(true);
    for (const x of [405, 430, 455]) expect(s.ground(x, 500)).toBe(true); // the first
    for (const x of [470, 490, 530, 570]) expect(s.ground(x, 500)).toBe(false);
    // Seeing the leaves isn't seeing who's in them.
    const hider = look({ concealment: [bush('b1', 400)] }, (w) => {
      soldierAt(w, { x: 430, y: 500 }, { team: 'enemy' } as never);
    });
    const e = getView(hider.w).soldiers.find((q) => q.x === 430)!;
    expect(e.visibility).toBeLessThan(0.5);
  });
});

describe('enemies look along a cone too ([D220])', () => {
  /** A guard at (700, 500); you walk up on it from the west. */
  function approach(facing: number, map: Partial<MapDef> = {}, vision = {}) {
    const w = world(
      arena({
        squads: [
          {
            id: 'sq',
            members: [{ position: { x: 700, y: 500 }, facing }],
            order: { kind: 'guard' },
          },
        ],
        ...map,
      }),
      { vision },
    );
    const me = soldierAt(w, { x: 350, y: 500 }, { minHp: 1 });
    let noticed: number | null = null;
    for (let t = 0; t < 400 && noticed === null; t++) {
      const x = getSoldier(w, me)!.x;
      if (x >= 640) break;
      run(w, 1, { [me]: walk(1, 0) });
      if (getSoldier(w, 'E1')!.ai!.targetId) noticed = getSoldier(w, me)!.x;
    }
    return { w, me, noticed, x: getSoldier(w, me)!.x };
  }

  it('one looking away lets you walk right up behind it; one facing you does not', () => {
    const behind = approach(0);
    expect(behind.noticed).toBeNull();
    expect(behind.x).toBeGreaterThanOrEqual(640);
    expect(approach(Math.PI).noticed).toBeLessThan(500);
  });

  it('with the cone off, it sees all round as before', () => {
    expect(approach(0, {}, { enabled: false }).noticed).toBeLessThan(500);
  });

  it('loses sight of you behind a wall', () => {
    const walls = [{ x: 500, y: 540, w: 20, h: 300 }];
    const { w, me, noticed } = approach(Math.PI, { walls });
    expect(noticed).not.toBeNull();
    expect(getSoldier(w, 'E1')!.ai!.lost).toBeUndefined();
    const s = getSoldier(w, me)!;
    s.x = 440;
    s.y = 700;
    run(w, 20, { [me]: idle() });
    const ai = getSoldier(w, 'E1')!.ai!;
    expect(ai.targetId === null || ai.lost === true).toBe(true);
  });

  it('looks the way it was put while it sleeps', () => {
    const at = { position: { x: 700, y: 500 }, facing: 2 };
    const w = world(arena({ squads: [{ id: 'sq', members: [at], order: { kind: 'guard' } }] }));
    run(w, 60);
    expect(getSoldier(w, 'E1')!.facing).toBeCloseTo(2, 2);
  });

  it('turns round fast, but not at once, and only shoots once it is round ([D221])', () => {
    const { w, me } = approach(0);
    const foe = () => getSoldier(w, 'E1')!;
    const s = getSoldier(w, me)!;
    s.x = 670; // close enough to be noticed from behind
    let was = foe().facing;
    let ticks = 0;
    let fastest = 0;
    let early = 0;
    while (Math.abs(foe().facing) < Math.PI - 0.3 && ticks < 200) {
      const shots = run(w, 1, { [me]: idle() }).filter((e) => e.kind === 'shotFired');
      const d = foe().facing - was;
      fastest = Math.max(fastest, Math.abs(Math.atan2(Math.sin(d), Math.cos(d))));
      was = foe().facing;
      if (Math.abs(was) < Math.PI / 2) early += shots.length;
      ticks++;
    }
    expect(ticks).toBeGreaterThan(25);
    expect(ticks).toBeLessThan(200);
    expect(fastest).toBeLessThan(0.25); // 360° a second is 0.105 a tick, plus its aim's error
    expect(early).toBe(0);
  });

  it('is deterministic', () => {
    expect(hashState(approach(Math.PI).w.state)).toBe(hashState(approach(Math.PI).w.state));
  });
});
