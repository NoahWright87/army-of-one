import { describe, expect, it } from 'vitest';
import { lightningAge } from '../../sim/world/atmosphere';
import {
  ARENA_W,
  BARRIER_KINDS,
  PIECE_SIZE,
  arenaMap,
  arenaStep,
  createArenaWorld,
  arenaPieces,
  parseArenaConfig,
  runArena,
  runArenaBatch,
  type ArenaConfig,
} from '../arena';

const cfg = (left: number, right: number): ArenaConfig => ({
  left: { preset: 'normal', units: { rifleman: left } },
  right: { preset: 'normal', units: { rifleman: right } },
  barriers: { sandbags: 'left', rock: 'both' },
});

describe('dev arena (PHASE17, [D142])', () => {
  it('builds a squad per side, ours on the left, with the barriers switched on', () => {
    const m = arenaMap(cfg(2, 3), 2);
    expect(m.squads!.map((q) => [q.id, q.team ?? 'enemy', q.members.length]).sort()).toEqual([
      ['left', 'player', 2],
      ['right', 'enemy', 3],
    ]);
    // Sandbags on the left: 2 pieces; rocks on both halves: 4 walls on top of the border.
    expect(m.cover).toHaveLength(2);
    expect(m.cover!.every((c) => c.rect.x < ARENA_W / 2)).toBe(true);
    expect(m.walls.length - arenaMap({ ...cfg(2, 3), barriers: {} }).walls.length).toBe(4);
  });

  it("barrier spots don't overlap each other or the formations", () => {
    const all = arenaPieces({
      ...cfg(1, 1),
      barriers: Object.fromEntries(BARRIER_KINDS.map((k) => [k, 'both'])),
    });
    const rect = (p: (typeof all)[number]) => {
      const s = PIECE_SIZE[p.kind];
      const [w, h] = p.vertical ? [s.h, s.w] : [s.w, s.h];
      return { x0: p.x - w / 2, x1: p.x + w / 2, y0: p.y - h / 2, y1: p.y + h / 2 };
    };
    const rs = all.map(rect);
    for (let i = 0; i < rs.length; i++) {
      for (let j = i + 1; j < rs.length; j++) {
        const a = rs[i]!;
        const b = rs[j]!;
        expect(a.x1 <= b.x0 || b.x1 <= a.x0 || a.y1 <= b.y0 || b.y1 <= a.y0, `${i}/${j}`).toBe(
          true,
        );
      }
      // Clear of the starting blocks around x 260 and 1340 (40 soldiers fit within ±120).
      expect(rs[i]!.x0 > 260 + 120 && rs[i]!.x1 < ARENA_W - 260 - 120).toBe(true);
    }
  });

  it('reads old setups (hand-placed pieces) as no barriers', () => {
    const d = cfg(1, 1);
    const old = { left: d.left, right: d.right, pieces: [{ kind: 'rock', x: 1, y: 1 }] };
    expect(parseArenaConfig(old, d).barriers).toEqual({});
    expect(parseArenaConfig(null, d)).toBe(d);
  });

  it('restores weather from saved setups and defaults missing or invalid weather to clear', () => {
    const defaults = { ...cfg(1, 1), weather: 'clear' } satisfies ArenaConfig;
    expect(parseArenaConfig(cfg(1, 1), defaults).weather).toBe('clear');
    expect(parseArenaConfig({ weather: 'hail' }, defaults).weather).toBe('clear');
    expect(parseArenaConfig({ weather: 'rain' }, defaults).weather).toBe('rain');
  });

  it.each(['clear', 'fog', 'rain', 'thunderstorm', 'snow'] as const)(
    'builds a deterministic %s arena without changing the formations or cover',
    (weather) => {
      const setup = cfg(3, 3);
      const base = arenaMap(setup, 7);
      const { weather: conditions, ...map } = createArenaWorld({ ...setup, weather }, 7).map;
      expect(conditions?.kind).toBe(weather === 'clear' ? undefined : weather);
      expect(conditions).toEqual(arenaMap({ ...setup, weather }, 7).weather);
      expect(map).toEqual(base);
    },
  );

  it('can freeze an arena water strip with or without snow, and add shelter independently', () => {
    const base = { ...cfg(1, 1), water: 'frozen', roof: 'left' } satisfies ArenaConfig;
    const clear = arenaMap(base);
    expect(clear.weather).toBeUndefined();
    expect(clear.ice).toBe(true);
    expect(clear.water).toHaveLength(1);
    expect(clear.roofs).toHaveLength(1);
    const snowy = arenaMap({ ...base, weather: 'snow' });
    expect(snowy.weather?.kind).toBe('snow');
    expect(snowy.ice).toBe(true);
    expect(arenaMap({ ...base, water: 'liquid' }).ice).toBeUndefined();
  });

  it('places roof footprints independently on each half and restores old roof settings', () => {
    const base = cfg(1, 1);
    const left = arenaMap({ ...base, roof: 'left' }).roofs![0]!;
    const right = arenaMap({ ...base, roof: 'right' }).roofs![0]!;
    expect(left.x + left.w).toBeLessThan(ARENA_W / 2);
    expect(right).toEqual({ ...left, x: ARENA_W - left.x - left.w });
    expect(arenaMap({ ...base, roof: 'both' }).roofs).toEqual([left, right]);
    expect(arenaMap({ ...base, roof: 'none' }).roofs).toBeUndefined();
    expect(parseArenaConfig({ ...base, roof: 'right' }, base).roof).toBe('right');
    expect(parseArenaConfig({ ...base, roof: true }, base).roof).toBe('both');
  });

  it('shows a lightning strike before the default arena fight ends', () => {
    const setup = cfg(1, 3);
    setup.left.preset = 'human';
    setup.barriers = {};
    setup.weather = 'thunderstorm';
    const weather = arenaMap(setup, 1).weather!;
    const { tick } = runArena(setup, 1);
    expect(Array.from({ length: tick }, (_, t) => lightningAge(weather, t))).toContain(0);
  });

  it('fights to the end, deterministically', () => {
    const a = runArena(cfg(2, 2), 5);
    expect(a.winner).not.toBeNull();
    expect(runArena(cfg(2, 2), 5)).toEqual(a);
  });

  it('numbers win: five beat one nearly always', () => {
    const b = runArenaBatch(cfg(1, 5), 6);
    expect(b.right).toBeGreaterThanOrEqual(5);
  });

  it('everyone heads off to a rally point within half a second', () => {
    const w = createArenaWorld(cfg(10, 10), 3);
    const start = new Map(w.state.soldiers.map((x) => [x.id, { x: x.x, y: x.y }]));
    for (let i = 0; i < 30; i++) arenaStep(w);
    for (const x of w.state.soldiers) {
      const p = start.get(x.id)!;
      expect(Math.hypot(x.x - p.x, x.y - p.y), x.id).toBeGreaterThan(3);
    }
  });

  it('a Sniper that goes prone on a Sniper gets a shot off', () => {
    const w = createArenaWorld(
      {
        left: { preset: 'normal', units: { sniper: 1 } },
        right: { preset: 'normal', units: { sniper: 1 } },
        barriers: {},
      },
      1,
    );
    for (let i = 0; i < 60 * 20; i++) arenaStep(w);
    expect(w.state.soldiers.some((s) => s.lastFiredTick !== undefined)).toBe(true);
  });

  it('a wounded soldier gets back to patrolling once it has healed', () => {
    const w = createArenaWorld(cfg(1, 0), 1);
    const s = w.state.soldiers.find((x) => x.ai)!;
    arenaStep(w);
    s.hp = 5;
    for (let i = 0; i < 30; i++) arenaStep(w);
    expect(s.ai!.wounded).toBe(true);
    s.hp = w.tuning.soldier.maxHp;
    for (let i = 0; i < 30; i++) arenaStep(w);
    expect(s.ai!.wounded).toBe(false);
  });
});
