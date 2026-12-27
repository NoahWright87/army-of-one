import { describe, expect, it } from 'vitest';
import { CAMPAIGN_AUTOPILOT } from '../../content/tuning';
import { stepField } from '../../sim/ai/field';
import { lightningAge } from '../../sim/world/atmosphere';
import { isWalkable } from '../../sim/world/nav';
import { ARENA_SCENARIOS, judgeScenario } from '../arena-scenarios';
import {
  ARENA_TERRAINS,
  ARENA_W,
  BARRIER_KINDS,
  arenaDims,
  arenaMaxTicks,
  emptyArenaStats,
  PIECE_SIZE,
  arenaMap,
  arenaStep,
  createArenaWorld,
  arenaPieces,
  parseArenaConfig,
  runArena,
  runArenaBatch,
  retuneArenaWorld,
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

  // Many fights: seconds of work, more on a busy machine.
  it('numbers win: five beat one nearly always', { timeout: 20_000 }, () => {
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

describe('arena terrain, sizes and minefields', () => {
  const setup = (more: Partial<ArenaConfig>): ArenaConfig => ({
    left: { preset: 'normal', units: { rifleman: 20, shotgun: 20 } },
    right: { preset: 'normal', units: { rifleman: 20, sniper: 20 } },
    barriers: {},
    ...more,
  });

  it.each(
    ARENA_TERRAINS.flatMap((terrain) =>
      (['small', 'large'] as const).map((size) => [terrain, size] as const),
    ),
  )('%s (%s): mirrored, formations and rally points on open ground', (terrain, size) => {
    const cfg = setup({ terrain, size });
    const w = createArenaWorld(cfg, 3);
    const { w: W, h: H } = arenaDims(cfg);
    expect([w.map.width, w.map.height]).toEqual([W, H]);
    for (const s of w.state.soldiers) expect(isWalkable(w, s), `${s.id}`).toBe(true);
    for (const p of w.map.squads![0]!.rally!) expect(isWalkable(w, p)).toBe(true);
    // The same ground on both halves.
    const key = (r: { x: number; y: number; w: number; h: number }) =>
      `${Math.round(Math.min(r.x, W - r.x - r.w))},${Math.round(r.y)},${Math.round(r.w)},${Math.round(r.h)}`;
    const count = (rs: { x: number; y: number; w: number; h: number }[]) => {
      const m = new Map<string, number>();
      for (const r of rs) m.set(key(r), (m.get(key(r)) ?? 0) + 1);
      return m;
    };
    for (const m of count(w.map.walls).values()) expect([1, 2]).toContain(m);
    expect(arenaMap(cfg, 3)).toEqual(arenaMap(cfg, 3));
  });

  it('lays minefields on the halves asked for, clear of cover and walls', () => {
    const right = arenaMap(setup({ mines: 'right', terrain: 'rubble' }));
    expect(right.mines!.length).toBeGreaterThan(6);
    expect(right.mines!.every((m) => m.position.x > ARENA_W / 2)).toBe(true);
    const both = arenaMap(setup({ mines: 'both' }));
    expect(both.mines!.length).toBe(2 * arenaMap(setup({ mines: 'left' })).mines!.length);
    expect(
      parseArenaConfig({ ...setup({}), mines: 'left', terrain: 'town', size: 'large' }, setup({})),
    ).toMatchObject({ mines: 'left', terrain: 'town', size: 'large' });
  });

  it('records how each side fought', () => {
    const stats = emptyArenaStats();
    const r = runArena(setup({}), 1, arenaMaxTicks({}), stats);
    expect(r.winner).not.toBeNull();
    expect(stats.left.deaths + stats.right.deaths).toBeGreaterThan(0);
    expect(stats.left.shots + stats.right.shots).toBeGreaterThan(0);
    expect(Object.keys(stats.left.behavior).length).toBeGreaterThan(0);
  }, 60_000);

  it('every scenario builds, and judging works', () => {
    for (const s of ARENA_SCENARIOS) expect(() => arenaMap(s.cfg, 1), s.id).not.toThrow();
    const ids = new Set(ARENA_SCENARIOS.map((s) => s.id));
    for (const s of ARENA_SCENARIOS)
      if ('better' in s.expect) expect(ids.has(s.expect.better)).toBe(true);
    const even = ARENA_SCENARIOS.find((s) => s.id === 'mirror')!;
    expect(judgeScenario(even, 0.5, 0.5, new Map())).toBe(true);
    expect(judgeScenario(even, 0.9, 0.1, new Map())).toBe(false);
  });
});

it('uses the shared Autopilot combat tuning only for preset sides and updates it live', () => {
  const setup = cfg(2, 2);
  setup.left.preset = 'autopilot';
  setup.autopilot = structuredClone(CAMPAIGN_AUTOPILOT);
  setup.autopilot.tactics.allyOpportunityScale = 1;
  const first = createArenaWorld(setup, 4);
  expect(first.map.squads?.find((s) => s.id === 'left')?.autopilot).toBe(true);
  expect(first.map.squads?.find((s) => s.id === 'right')?.autopilot).toBeUndefined();
  stepField(first, []);
  const changed = structuredClone(setup);
  changed.autopilot!.tactics.allyOpportunityScale = 8;
  const second = createArenaWorld(changed, 4);
  stepField(second, []);
  const opportunity = (world: typeof first, team: 'player' | 'enemy') =>
    world.state.heat!.teams[team]!.world.v.reduce((sum, v, i) => sum + (i % 4 === 0 ? 0 : v), 0);
  expect(opportunity(second, 'player')).toBeGreaterThan(opportunity(first, 'player'));
  expect(opportunity(second, 'enemy')).toBe(opportunity(first, 'enemy'));
  retuneArenaWorld(first, changed);
  expect(first.tuning.autopilot?.tactics.allyOpportunityScale).toBe(8);
  expect(parseArenaConfig(JSON.parse(JSON.stringify(changed)), cfg(1, 1)).autopilot).toEqual(
    changed.autopilot,
  );
});
