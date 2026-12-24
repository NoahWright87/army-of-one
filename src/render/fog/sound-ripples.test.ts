import { describe, expect, it } from 'vitest';
import { SOUND_RIPPLES } from '../../content/fog';
import { DEFAULT_TUNING } from '../../content/tuning';
import { meters } from '../../content/units';
import type { SimEvent } from '../../sim/events';
import { getView } from '../../sim/sim';
import type { SoldierView, WorldView } from '../../sim/view';
import { arena, soldierAt, world } from '../../sim/__tests__/helpers';
import { arcInWindow, SoundRipples, type Ear } from './sound-ripples';

type Foe = Partial<SoldierView> & { speed?: number };

/** Plays `ticks` with one enemy walking east from 200 units away; our soldier is at 500,500. */
function play(foe: Foe, over: Partial<Ear> = {}, ticks = 60, events: SimEvent[] = []) {
  const w = world(arena());
  const me = soldierAt(w, { x: 500, y: 500 });
  const id = soldierAt(w, { x: 700, y: 500 }, { team: 'enemy' });
  const base = getView(w);
  const at = (tick: number): WorldView => ({
    ...base,
    tick,
    soldiers: base.soldiers.map((s) =>
      s.id === id ? { ...s, ...foe, x: (foe.x ?? s.x) + ((foe.speed ?? 0) * tick) / 60 } : s,
    ),
    events: tick === 1 ? events : [],
  });
  const ripples = new SoundRipples(DEFAULT_TUNING);
  const ear: Ear = {
    at: { x: 500, y: 500 },
    liveId: me,
    hearing: 1,
    inSight: () => false,
    onScreen: () => true,
    ...over,
  };
  for (let t = 1; t <= ticks; t++) ripples.hear(at(t - 1), at(t), ear);
  return ripples.rings;
}

const WALK = DEFAULT_TUNING.soldier.speed;
const SPRINT = WALK * DEFAULT_TUNING.soldier.sprintMultiplier;
const blast = (x: number, y: number): SimEvent => ({
  kind: 'grenadeExploded',
  tick: 1,
  id: 'g',
  by: 'someone',
  x,
  y,
  radius: 60,
  fragments: [],
});

describe('sounds in the fog ([D243])', () => {
  it('draws bigger rings for louder things, and none for someone standing still', () => {
    expect(play({})).toHaveLength(0);
    const walk = play({ speed: WALK })[0]!;
    const run = play({ speed: SPRINT })[0]!;
    const tank = play({ speed: WALK, roleId: 'tank' })[0]!;
    expect(walk.reach).toBeLessThan(meters(1));
    expect(run.reach).toBeGreaterThan(walk.reach);
    expect(tank.reach).toBeGreaterThan(3 * run.reach);
    expect(run.strength).toBeGreaterThan(walk.strength);
  });

  it('says nothing about what we see, what is too far, or a walker in a storm', () => {
    expect(play({ speed: WALK }, { inSight: () => true })).toHaveLength(0);
    expect(play({ speed: WALK, x: 1100 })).toHaveLength(0);
    expect(play({ speed: WALK }, { hearing: 0.3 })).toHaveLength(0);
  });

  it('lets a far explosion ripple all the way to us, even one our echoes see', () => {
    const far = 500 + meters(100);
    const [wave] = play({}, { inSight: () => true, onScreen: () => false }, 2, [blast(far, 500)]);
    expect(wave).toMatchObject({ wave: true, x: far });
    expect(wave!.reach).toBeGreaterThan(meters(100));
    expect(play({}, { inSight: () => true }, 2, [blast(600, 500)])).toHaveLength(0);
  });

  it('gives a machine gun a pulse, not a ring per bullet, and caps a big battle', () => {
    const w = world(arena());
    const me = soldierAt(w, { x: 500, y: 500 });
    const ids = Array.from({ length: 60 }, () =>
      soldierAt(w, { x: 700, y: 500 }, { team: 'enemy' }),
    );
    const shot = (by: string, tick: number): SimEvent => ({
      kind: 'shotFired',
      tick,
      by,
      fromX: 700,
      fromY: 500,
      angle: 0,
      hitX: 900,
      hitY: 500,
      weapon: 'mg',
    });
    const view = getView(w);
    const run = (shooters: string[]) => {
      const r = new SoundRipples(DEFAULT_TUNING);
      const ear = { at: { x: 500, y: 500 }, liveId: me, hearing: 1 };
      for (let tick = 1; tick <= 60; tick++) {
        const cur = { ...view, tick, events: shooters.map((id) => shot(id, tick)) };
        r.hear(view, cur, { ...ear, inSight: () => false, onScreen: () => true });
      }
      return r;
    };
    expect(run([ids[0]!]).rings.length).toBeLessThanOrEqual(4);
    expect(run([me]).rings).toHaveLength(0);
    const busy = run(ids);
    expect(busy.rings).toHaveLength(SOUND_RIPPLES.maxRings);
    busy.advance(10);
    expect(busy.rings).toHaveLength(0);
  });

  it('only works out the part of a circle that can be on screen', () => {
    const w = { x0: 0, y0: 0, x1: 100, y1: 100 };
    expect(arcInWindow({ x: 50, y: 50 }, 20, w)!.sweep).toBeCloseTo(2 * Math.PI);
    expect(arcInWindow({ x: 50, y: 50 }, 200, w)).toBeNull();
    expect(arcInWindow({ x: -1000, y: 50 }, 900, w)).toBeNull();
    const arc = arcInWindow({ x: -1000, y: 50 }, 1050, w)!;
    expect(arc.sweep).toBeLessThan(0.2);
    expect(arc.from + arc.sweep / 2).toBeCloseTo(0);
    const west = arcInWindow({ x: 1100, y: 50 }, 1050, w)!; // across ±180°
    expect(west.sweep).toBeLessThan(0.2);
  });
});
