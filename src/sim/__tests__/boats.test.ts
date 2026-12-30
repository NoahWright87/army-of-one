/** ([D295]) Gunboats, on an empty stretch of water. */
import { describe, expect, it } from 'vitest';
import { DEFAULT_TUNING as T } from '../../content/tuning';
import { meters } from '../../content/units';
import { fireShot } from '../combat/shots';
import { hashState } from '../core/hash';
import { damageBoat } from '../entities/boat';
import { launchRocket } from '../entities/rocket';
import { createWorld, getView, spawnSoldier, step } from '../sim';
import type { World } from '../state';
import { alignToFrame } from '../tape/align';
import type { MapDef } from '../world/map';
import { arena } from './helpers';

const WATER = { x: 0, y: 400, w: 3000, h: 440 };
const START = { x: 400, y: 620 };
const boatMap = (stopAt?: number): MapDef => {
  const base = arena();
  return {
    ...base,
    width: 3000,
    height: 1600,
    walls: [],
    water: [WATER],
    spawnPoints: base.spawnPoints.map((s) => ({ ...s, position: { x: 1000, y: 1200 } })),
    squads: [
      {
        id: 'crew',
        members: (
          [
            { role: 'gunner', position: { x: START.x + 120, y: START.y } },
            { role: 'mortar', position: { x: START.x, y: START.y } },
            { role: 'rifleman', position: { x: START.x - 90, y: START.y + 30 } },
          ] as const
        ).map((m) => ({ ...m, facing: Math.PI / 2 })),
        order: { kind: 'guard' },
        hold: true,
      },
    ],
    boats: [
      {
        id: 'boat',
        squad: 'crew',
        path: [START, { x: 2400, y: START.y }],
        ...(stopAt !== undefined ? { stopAt } : {}),
      },
    ],
  };
};
const run = (w: World, seconds: number) => {
  for (let i = 0; i < seconds * 60; i++) step(w, new Map());
};
const boat = (w: World) => w.state.boats![0]!;
const crew = (w: World) => w.state.soldiers.filter((s) => s.deck);
const kill = (w: World) => {
  for (const s of crew(w)) {
    s.alive = false;
    s.hp = 0;
    s.deathTick = w.state.tick;
  }
};
/** One of ours far away: fires from anywhere, and nobody on board sees them. */
const shooter = (w: World) =>
  spawnSoldier(w, w.map.spawnPoints[0]!.id, { position: { x: 2900, y: 1550 } });
const shoot = (w: World, by: string, n: number, from = { x: boat(w).along + START.x, y: 1000 }) => {
  for (let i = 0; i < n; i++) {
    fireShot(w, {
      by,
      team: 'player',
      from,
      angle: Math.atan2(START.y - from.y, START.x + boat(w).along - from.x),
      range: 1500,
      damage: T.rifle.damage,
      cause: 'rifle',
      coverKey: `t${i}`,
    });
  }
};

describe('gunboats', () => {
  it('comes in slowly, stops where told, and carries its crew exactly with it', () => {
    const w = createWorld(boatMap(600), T);
    expect(crew(w)).toHaveLength(3);
    for (let i = 0; i < 30 * 60; i++) {
      step(w, new Map());
      const v = getView(w).boats![0]!;
      const [a, b, c] = crew(w);
      expect(a!.x - v.x).toBeCloseTo(120, 0);
      expect(b!.x - v.x).toBeCloseTo(0, 0);
      expect(c!.y - v.y).toBeCloseTo(30, 0);
      expect(boat(w).speed).toBeLessThanOrEqual(T.boat.speed);
    }
    expect(boat(w).along).toBeCloseTo(600, 0);
  });

  it('with its crew dead it hurries off backwards, taking them along, and never turns', () => {
    const w = createWorld(boatMap(600), T);
    run(w, 25);
    const bow = getView(w).boats![0]!.angle;
    kill(w);
    run(w, 4);
    const v = getView(w).boats![0]!;
    expect(v.angle).toBe(bow);
    expect(boat(w).speed).toBe(-T.boat.leaveSpeed);
    expect(crew(w)[1]!.x).toBeCloseTo(v.x, 0);
    run(w, 10);
    expect(getView(w).boats).toBeUndefined();
  });

  it('with nothing in the way it leaves ahead instead', () => {
    const w = createWorld(boatMap(), T);
    run(w, 5);
    kill(w);
    run(w, 4);
    expect(boat(w).speed).toBe(T.boat.leaveSpeed);
  });

  it('leaves once the mission is over', () => {
    const w = createWorld(boatMap(600), T);
    run(w, 5);
    w.state.missionComplete = { tick: w.state.tick };
    run(w, 20);
    expect(getView(w).boats).toBeUndefined();
    expect(crew(w).every((s) => !s.alive && s.deathCause == null)).toBe(true);
  });

  it('its sides stop most shots at the crew, and take them', () => {
    const w = createWorld(boatMap(600), T);
    const by = shooter(w);
    const gunner = crew(w)[1]!;
    const hits = { hull: 0, man: 0 };
    for (let i = 0; i < 200; i++) {
      const { hp } = boat(w);
      const was = gunner.hp;
      fireShot(w, {
        by,
        team: 'player',
        from: { x: gunner.x, y: 1000 },
        angle: -Math.PI / 2,
        range: 1500,
        damage: 1,
        cause: 'rifle',
        coverKey: `k${i}`,
      });
      if (boat(w).hp < hp) hits.hull++;
      else if (gunner.hp < was) hits.man++;
      gunner.hp = was;
    }
    expect(hits.hull / 200).toBeCloseTo(T.boat.stops, 1);
    expect(hits.man).toBeGreaterThan(0);
  });

  it('sinks to two rockets, not one, with everyone aboard; the wreck stays', () => {
    const w = createWorld(boatMap(600), T);
    const by = shooter(w);
    const rocket = () => {
      launchRocket(w, by, { x: START.x + boat(w).along - 180, y: 900 }, -Math.PI / 2);
      run(w, 1);
    };
    rocket();
    expect(boat(w).sunk).toBeUndefined();
    // About a rocket and a half.
    expect((T.boat.hp - boat(w).hp) / T.boat.hp).toBeCloseTo(2 / 3, 1);
    rocket();
    expect(boat(w).sunk).toBeDefined();
    expect(crew(w).every((s) => !s.alive)).toBe(true);
    const at = boat(w).along;
    run(w, 5);
    expect(boat(w).along).toBe(at);
    expect(getView(w).boats).toHaveLength(1);
  });

  it('bow and stern are thinner than the sides; rifles count a little everywhere', () => {
    const lost = (from: { x: number; y: number }) => {
      const w = createWorld(boatMap(600), T);
      damageBoat(w, 0, T.rifle.damage, shooter(w), 'rifle', from);
      return T.boat.hp - boat(w).hp;
    };
    const side = lost({ x: START.x, y: 1000 });
    expect(side).toBeGreaterThan(0);
    expect(lost({ x: 2000, y: START.y })).toBeCloseTo(2 * side);
    expect(lost({ x: 10, y: START.y })).toBeCloseTo(2 * side);
  });

  it('its own side never hurts it', () => {
    const w = createWorld(boatMap(600), T);
    damageBoat(w, 0, 1000, crew(w)[0]!.id, 'shell', { x: START.x, y: 1000 });
    expect(boat(w).hp).toBe(T.boat.hp);
  });

  it('the crew shoots at whoever is on the bank', () => {
    const w = createWorld(boatMap(600), T);
    spawnSoldier(w, w.map.spawnPoints[0]!.id, {
      position: { x: START.x + 300, y: WATER.y + WATER.h + meters(1) },
    });
    const fired = new Set<string>();
    for (let i = 0; i < 12 * 60; i++) {
      for (const s of w.state.soldiers) if (!s.ai) s.hp = 100;
      for (const e of step(w, new Map())) if (e.kind === 'shotFired') fired.add(e.by);
    }
    expect(fired).toContain(crew(w)[0]!.id);
    expect(fired).toContain(crew(w)[2]!.id);
    // Riding isn't walking: they aim as if standing still.
    expect(crew(w).every((s) => s.moveFrac === 0)).toBe(true);
  });

  it('plays the same twice, and can be set to what the tape shows', () => {
    const play = () => {
      const w = createWorld(boatMap(600), T);
      const by = shooter(w);
      run(w, 8);
      shoot(w, by, 10);
      run(w, 8);
      return w;
    };
    const a = play();
    expect(hashState(a.state)).toBe(hashState(play().state));
    const b = createWorld(boatMap(600), T);
    alignToFrame(b, getView(a));
    expect(boat(b).along).toBe(boat(a).along);
    expect(boat(b).hp).toBe(boat(a).hp);
  });
});
