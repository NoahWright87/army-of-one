import { describe, expect, it } from 'vitest';
import { CAMPAIGN_AUTOPILOT, DEFAULT_TUNING } from '../content/tuning';
import type { LaneTruth, SpawnOption } from '../contracts/mission';
import { arena } from '../sim/__tests__/helpers';
import { damageSoldier } from '../sim/combat/damage';
import { MISSION_03 } from '../content/maps/mission-03';
import { accessRoute, attackRoute } from '../sim/bots/access-route';
import { createWaypointDriver } from '../sim/ai/brain';
import { fieldOf, stepField } from '../sim/ai/field';
import type { SoldierPerformance } from '../sim/tape/soldier-performance';
import { AutoAimInput } from '../render/input/auto-aim';
import { IDLE_INPUT } from '../sim/entities/soldier';
import { createWorld, getView, spawnSoldier } from '../sim/sim';
import { Tape, tapeFrame } from '../sim/tape/tape';
import {
  CampaignAutopilot,
  chooseAutopilotRole,
  healthyResume,
  safeResume,
} from './campaign-autopilot';
import { rosterOf } from '../content/roles';
import { defaultLoadouts, kitId, startLoadout, vehicleOf } from '../content/loadouts';
import { createHarness } from './test-harness';

describe('campaign autopilot', () => {
  it('uses the same target, aim, fire command and reticle as human auto-attack', async () => {
    const map = arena({
      roles: ['rifleman'],
      squads: [
        { id: 'guards', order: { kind: 'guard' }, members: [{ position: { x: 300, y: 520 } }] },
      ],
      capturePoints: [
        {
          id: 'exit',
          nameKey: 'capture.gallery.name',
          position: { x: 900, y: 500 },
          objective: true,
        },
      ],
    });
    const bot = new CampaignAutopilot(map, () => {});
    const h = createHarness({
      map,
      tuning: DEFAULT_TUNING,
      battle: () => ({ start: (run) => bot.attach(run), stop: () => {} }),
    });
    await h.game.newMission();
    await bot.deploy(h.game);
    const { run } = h.runs[0]!;
    for (let step = 0; step < 600 && !run.willHonorInput; step++) run.step(IDLE_INPUT);
    expect(run.willHonorInput).toBe(true);
    const human = new AutoAimInput(
      { read: () => IDLE_INPUT, pointerWorld: () => null, destroy: () => {} },
      { map, tuning: DEFAULT_TUNING, liveId: run.liveId, fireMode: () => 'auto' },
    );
    for (let tick = 0; tick < 12 && !run.ended; tick++) {
      const view = run.view();
      const soldier = view.soldiers.find((s) => s.id === run.liveId)!;
      human.observe(view);
      const expected = human.read(soldier);
      expect(human.currentTarget?.id).toBe('E1');
      expect(expected.fire).toBe(true);
      run.step(IDLE_INPUT);
      expect(run.drivenInput).toMatchObject({
        aim: expected.aim,
        aimDistance: expected.aimDistance,
        fire: expected.fire,
      });
      expect(run.drivenPointer).toEqual(human.pointerWorld());
    }
  });
  it('resumes the newest legal soldier strictly above half health, skipping stalled endpoints', () => {
    const options: SpawnOption[] = ['S1', 'S2', 'S3'].map((soldierId) => ({
      kind: 'resume',
      soldierId,
      resumeTick: 100,
      leadInFromTick: 0,
    }));
    const lanes: LaneTruth[] = [0.75, 0.51, 0.5].map((hp, i) => ({
      soldierId: `S${i + 1}`,
      recordedFrom: 0,
      recordedTo: 100,
      spans: [],
      markers: [],
      end: { kind: 'open', tick: 100, hp },
    }));
    const newest = ['S3', 'S2', 'S1'];
    expect(healthyResume(options, lanes, newest, new Set())).toEqual(options[1]);
    expect(healthyResume(options, lanes, newest, new Set(['S2']))).toEqual(options[0]);
    expect(healthyResume(options.slice(2), lanes, newest, new Set())).toBeUndefined();
    expect(healthyResume(options, lanes, newest, new Set(), () => true)).toEqual(options[2]);
  });

  it('uses the resume tick to reject nearby threats and recent damage', () => {
    const world = createWorld(arena(), DEFAULT_TUNING);
    const id = spawnSoldier(world, 'a');
    const view = getView(world);
    const pilot = view.soldiers[0]!;
    const nearbyEnemy = { ...pilot, id: 'enemy', role: 'enemy' as const, x: pilot.x + 10 };
    const tape = new Tape([
      tapeFrame({ ...view, tick: 0, soldiers: [pilot, nearbyEnemy] }, []),
      tapeFrame({ ...view, tick: 60 }, [{ kind: 'damaged', target: id, amount: 5, tick: 60 }]),
      tapeFrame({ ...view, tick: 240 }, []),
    ]);
    expect(safeResume(tape, id, 0)).toBe(false);
    expect(safeResume(tape, id, 60)).toBe(false);
    expect(safeResume(tape, id, 240)).toBe(true);
    expect(safeResume(tape, id, 241)).toBe(false);
  });

  it('takes a flag through live inputs on a map with a squad and records the win', async () => {
    const map = arena({
      capturePoints: [
        {
          id: 'exit',
          nameKey: 'capture.gallery.name',
          position: { x: 250, y: 500 },
          objective: true,
        },
      ],
      squads: [
        { id: 'guards', order: { kind: 'guard' }, members: [{ position: { x: 900, y: 900 } }] },
      ],
    });
    const errors: string[] = [];
    const bot = new CampaignAutopilot(map, (error) => errors.push(error));
    const h = createHarness({
      map,
      tuning: DEFAULT_TUNING,
      battle: () => ({ start: (run) => bot.attach(run), stop: () => {} }),
    });
    await h.game.newMission();
    await bot.deploy(h.game);
    const { run } = h.runs[0]!;
    for (let step = 0; step < 1200 && !run.ended; step++) run.step(IDLE_INPUT);
    await h.settle();
    expect(errors).toEqual([]);
    expect(h.game.flow.kind).toBe('complete');
    expect(h.game.mission.completed?.bySoldierId).toBe(run.liveId);
    expect(h.game.mission.soldiers[0]?.segments).toHaveLength(1);
  });

  it('steps out of a blocked life and deploys a fresh soldier instead of resuming there', async () => {
    const map = arena({
      walls: [{ x: 400, y: 0, w: 20, h: 1000 }],
      capturePoints: [
        {
          id: 'exit',
          nameKey: 'capture.gallery.name',
          position: { x: 900, y: 500 },
          objective: true,
        },
      ],
    });
    const bot = new CampaignAutopilot(map, (error) => {
      throw new Error(error);
    });
    const h = createHarness({
      map,
      battle: () => ({ start: (run) => bot.attach(run), stop: () => {} }),
    });
    await h.game.newMission();
    await bot.deploy(h.game);
    const { run } = h.runs[0]!;
    for (let step = 0; step < 2400 && !run.ended; step++) run.step(IDLE_INPUT);
    await h.settle();
    expect(run.steppedOut).toBe(true);
    expect(h.game.mission.lanes[0]?.end).toMatchObject({ kind: 'open', hp: 1 });
    await bot.deploy(h.game);
    expect(h.runs[1]?.run.option.kind).toBe('new');
  });

  it('halts and deploys a machine gun at a rally point near cover', async () => {
    const map = arena({
      roles: ['gunner'],
      cover: [{ id: 'sandbags', material: 'sandbags', rect: { x: 474, y: 460, w: 20, h: 80 } }],
      capturePoints: [
        {
          id: 'exit',
          nameKey: 'capture.gallery.name',
          position: { x: 900, y: 500 },
          objective: true,
        },
      ],
    });
    const bot = new CampaignAutopilot(map, () => {});
    const h = createHarness({
      map,
      battle: () => ({ start: (run) => bot.attach(run), stop: () => {} }),
    });
    await h.game.newMission();
    h.game.roleId = 'gunner';
    await h.game.deploy(h.game.options()[0]!);
    const { run } = h.runs[0]!;
    let mounted = false;
    for (let step = 0; step < 1000 && !mounted && !run.ended; step++) {
      run.step(IDLE_INPUT);
      mounted = run.attempt.liveSoldier()?.settled === 'deployed';
    }
    expect(mounted).toBe(true);
    expect(run.attempt.liveSoldier()?.braceId).toBe('sandbags');
    expect(run.attempt.liveSoldier()!.x).toBeLessThan(500);
    expect(run.drivenInput?.move).toEqual({ x: 0, y: 0 });
  });

  it('sets a slower approach pace and returns to the rally point after a wound', async () => {
    const map = arena({
      roles: ['rifleman'],
      capturePoints: [
        {
          id: 'exit',
          nameKey: 'capture.gallery.name',
          position: { x: 900, y: 500 },
          objective: true,
        },
      ],
    });
    const bot = new CampaignAutopilot(map, () => {});
    const h = createHarness({
      map,
      battle: () => ({ start: (run) => bot.attach(run), stop: () => {} }),
    });
    await h.game.newMission();
    await bot.deploy(h.game);
    const { run } = h.runs[0]!;
    for (let step = 0; step < 600 && !run.willHonorInput; step++) run.step(IDLE_INPUT);
    expect(run.willHonorInput).toBe(true);
    run.step(IDLE_INPUT);
    expect(run.drivenInput?.move.x).toBeCloseTo(CAMPAIGN_AUTOPILOT.infantryPace);
    for (let step = 0; step < 900 && (run.attempt.liveSoldier()?.x ?? 0) < 550; step++) {
      run.step(IDLE_INPUT);
    }
    const soldier = run.attempt.liveSoldier()!;
    expect(soldier.x).toBeGreaterThanOrEqual(550);
    damageSoldier(run.attempt.world, soldier, soldier.hp - 35, undefined, 'test');
    const woundedAt = soldier.x;
    for (let step = 0; step < 30; step++) run.step(IDLE_INPUT);
    expect(soldier.x).toBeGreaterThanOrEqual(woundedAt);
    damageSoldier(run.attempt.world, soldier, soldier.hp - 20, undefined, 'test');
    for (let step = 0; step < 120; step++) run.step(IDLE_INPUT);
    expect(soldier.x).toBeLessThan(500);
    expect(soldier.x).toBeGreaterThan(400);
  });

  it('pushes toward a superior force when healthy instead of retreating for numbers alone', () => {
    const world = createWorld(
      arena({
        squads: [
          {
            id: 'guards',
            order: { kind: 'guard' },
            members: [470, 490, 510, 530].map((y) => ({ position: { x: 660, y } })),
          },
        ],
      }),
      DEFAULT_TUNING,
    );
    const id = spawnSoldier(world, 'a');
    const pilot = world.state.soldiers.find((s) => s.id === id)!;
    const input = createWaypointDriver()(world, pilot, { x: 900, y: 500 });
    expect(input.move.x).toBeGreaterThan(0);
  });

  it('advances a Shield even when already in pistol range', () => {
    const world = createWorld(
      arena({
        squads: [
          { id: 'guards', order: { kind: 'guard' }, members: [{ position: { x: 250, y: 500 } }] },
        ],
      }),
      DEFAULT_TUNING,
    );
    const id = spawnSoldier(world, 'a', { roleId: 'shield' });
    const pilot = world.state.soldiers.find((s) => s.id === id)!;
    const input = createWaypointDriver()(world, pilot, { x: 900, y: 500 });
    expect(input.move.x).toBeGreaterThan(0);
  });

  it('uses the normal interact input to open a gate blocking the route', async () => {
    const map = arena({
      roles: ['rifleman'],
      walls: [
        { x: 400, y: 0, w: 20, h: 460 },
        { x: 400, y: 540, w: 20, h: 460 },
      ],
      gates: [{ id: 'door', rect: { x: 400, y: 460, w: 20, h: 80 }, initiallyOpen: false }],
      levers: [
        { id: 'west-lever', position: { x: 350, y: 500 }, targetId: 'door' },
        { id: 'east-lever', position: { x: 480, y: 500 }, targetId: 'door' },
      ],
      capturePoints: [
        {
          id: 'exit',
          nameKey: 'capture.gallery.name',
          position: { x: 750, y: 500 },
          objective: true,
        },
      ],
    });
    const bot = new CampaignAutopilot(map, () => {});
    const h = createHarness({
      map,
      battle: () => ({ start: (run) => bot.attach(run), stop: () => {} }),
    });
    await h.game.newMission();
    await bot.deploy(h.game);
    const { run } = h.runs[0]!;
    let interacted = false;
    for (let step = 0; step < 6000 && !run.ended; step++) {
      run.step(IDLE_INPUT);
      interacted ||= run.attempt.world.state.events.some(
        (e) => e.kind === 'interacted' && e.by === run.liveId,
      );
    }
    expect(interacted).toBe(true);
    expect(run.attempt.world.state.gates[0]?.open).toBe(true);
    expect(run.attempt.world.state.missionComplete).not.toBeNull();
  });

  it('finds the approach-side gate lever on Breach itself', () => {
    const world = createWorld(MISSION_03, DEFAULT_TUNING);
    const id = spawnSoldier(world, 'centre');
    const soldier = world.state.soldiers.find((s) => s.id === id)!;
    const forward = MISSION_03.capturePoints!.find((point) => point.id === 'cp-forward')!;
    expect(accessRoute(world, soldier, forward.position).lever?.id).toBe('m3-lever-gate-s');
    world.state.gates[0]!.open = true;
    world.state.bridges[0]!.state = 'down';
    const nearBridge = { ...soldier, x: 930, y: 2060 };
    expect(attackRoute(world, nearBridge, MISSION_03.objectives![0]!).path).not.toBeNull();
  });

  it('focuses a wounded visible opponent within weapon range', () => {
    const world = createWorld(
      arena({
        squads: [
          {
            id: 'guards',
            order: { kind: 'guard' },
            members: [{ position: { x: 220, y: 500 } }, { position: { x: 270, y: 540 } }],
          },
        ],
      }),
      DEFAULT_TUNING,
    );
    const id = spawnSoldier(world, 'a');
    const pilot = world.state.soldiers.find((s) => s.id === id)!;
    const enemy = world.state.soldiers.find((s) => s.id === 'E2')!;
    enemy.hp = 1;
    const input = createWaypointDriver()(world, pilot, { x: 900, y: 500 });
    expect(input.aimDistance).toBeGreaterThan(160);
  });

  it('lowers and crosses the Breach drawbridge from the approach-side lever', async () => {
    const map = {
      ...MISSION_03,
      roles: ['rifleman'] as const,
      spawnPoints: [{ ...MISSION_03.spawnPoints[0]!, position: { x: 930, y: 2060 } }],
      capturePoints: [
        {
          id: 'destination',
          nameKey: 'capture.gallery.name',
          position: { x: 800, y: 1650 },
          objective: true,
        },
      ],
      objectives: [],
      turrets: [],
      mines: [],
      squads: [],
    };
    const bot = new CampaignAutopilot(map, () => {});
    const h = createHarness({
      map,
      battle: () => ({ start: (run) => bot.attach(run), stop: () => {} }),
    });
    await h.game.newMission();
    await bot.deploy(h.game);
    const { run } = h.runs[0]!;
    for (
      let step = 0;
      step < 3000 && !run.ended && (run.attempt.liveSoldier()?.y ?? Infinity) >= 1880;
      step++
    ) {
      run.step(IDLE_INPUT);
    }
    expect(run.attempt.world.state.bridges[0]?.state).toBe('down');
    const soldier = run.attempt.liveSoldier()!;
    expect(soldier.y).toBeLessThan(1880);
  });
});

it('explores affordable roles and favors roles that have performed well in this battle', () => {
  const row = (role: SoldierPerformance['role'], damageDone: number): SoldierPerformance => ({
    id: role,
    role,
    team: 'player',
    damageDone,
    damageTaken: 0,
    shots: 0,
    resolvedShots: 0,
    hits: 0,
    distance: 0,
    kills: 0,
    interactions: 0,
  });
  const affordable = (role: SoldierPerformance['role']) =>
    ['rifleman', 'smg', 'sniper'].includes(role);
  const picks = Array.from({ length: 300 }, (_, i) =>
    chooseAutopilotRole(
      String(i),
      affordable,
      [
        ...Array.from({ length: 8 }, () => row('rifleman', 200)),
        ...Array.from({ length: 8 }, () => row('smg', 10)),
      ],
      0,
      undefined,
      undefined,
    ),
  );
  expect(picks.filter((role) => role === 'rifleman').length).toBeGreaterThan(
    picks.filter((role) => role === 'smg').length,
  );
  expect(picks).toContain('sniper');
  expect(picks.every(affordable)).toBe(true);
});

it('gives live Autopilots a shared allied tactics field', () => {
  const world = createWorld(arena(), DEFAULT_TUNING);
  const first = spawnSoldier(world, 'a');
  const second = spawnSoldier(world, 'a');
  expect(fieldOf(world, 'player')).toBeNull();
  const goal = { x: 900, y: 500 };
  createWaypointDriver()(
    world,
    world.state.soldiers.find((s) => s.id === first)!,
    goal,
  );
  createWaypointDriver()(
    world,
    world.state.soldiers.find((s) => s.id === second)!,
    goal,
  );
  stepField(world);
  expect(fieldOf(world, 'player')).not.toBeNull();
});

it('uses the configured campaign formation pace for a new battle', async () => {
  const map = arena({
    roles: ['rifleman'],
    capturePoints: [
      {
        id: 'exit',
        nameKey: 'capture.gallery.name',
        position: { x: 900, y: 500 },
        objective: true,
      },
    ],
  });
  const autopilot = { ...structuredClone(CAMPAIGN_AUTOPILOT), infantryPace: 0.3 };
  const bot = new CampaignAutopilot(map, () => {});
  const h = createHarness({
    map,
    tuning: { ...DEFAULT_TUNING, autopilot },
    battle: () => ({ start: (run) => bot.attach(run), stop() {} }),
  });
  await h.game.newMission();
  await bot.deploy(h.game);
  const { run } = h.runs[0]!;
  for (let step = 0; step < 600 && !run.willHonorInput; step++) run.step(IDLE_INPUT);
  run.step(IDLE_INPUT);
  expect(run.drivenInput?.move.x).toBeCloseTo(0.3);
});

/** ([D240]) The autopilot on an open field with money to spare and guards ahead. */
async function pilotGame(roles: readonly string[], arrival: 'road' | 'parachute', guards = 700) {
  const map = arena({
    roles: roles as never,
    spawnPoints: [
      {
        id: 'a',
        nameKey: 'spawn.a',
        position: { x: 100, y: 500 },
        facing: 0,
        kind: 'initial',
        arrival: { kind: arrival },
      },
    ],
    squads: guards
      ? [
          {
            id: 'g',
            order: { kind: 'guard' },
            members: [460, 500, 540].map((y) => ({ position: { x: guards, y }, facing: Math.PI })),
          },
        ]
      : [],
    capturePoints: [
      {
        id: 'exit',
        nameKey: 'capture.gallery.name',
        position: { x: 930, y: 500 },
        objective: true,
      },
    ],
  });
  const bot = new CampaignAutopilot(map, () => {});
  const h = createHarness({
    map,
    tuning: { ...DEFAULT_TUNING, economy: { ...DEFAULT_TUNING.economy, enabled: false } },
    battle: () => ({ start: (run) => bot.attach(run), stop: () => {} }),
  });
  await h.game.newMission();
  return { h, bot };
}

describe('the whole roster ([D240])', () => {
  const roster = rosterOf(defaultLoadouts());

  it.each(['road', 'parachute'] as const)('deploys the classes as configured by %s', async (by) => {
    const { h, bot } = await pilotGame(roster, by);
    const picks = new Set<string>();
    for (let life = 0; life < 24; life++) {
      await bot.deploy(h.game);
      picks.add(h.game.roleId);
      const { run } = h.runs.at(-1)!;
      const id = run.liveId;
      const fresh = run.option.kind === 'new';
      // A short life each: what matters is who was sent.
      for (let i = 0; i < 1200 && !run.ended; i++) {
        run.step(IDLE_INPUT);
        const s = run.attempt.liveSoldier();
        if (s && run.willHonorInput) damageSoldier(run.attempt.world, s, 1e6, undefined, 'test');
      }
      await h.settle();
      const sent = h.game.mission.soldiers.find((s) => s.id === id);
      if (fresh) expect(sent?.roleId ?? 'rifleman').toBe(h.game.roleId);
    }
    expect([...picks].every((role) => (roster as string[]).includes(role))).toBe(true);
    expect([...picks].filter((r) => !vehicleOf(r as never)).length).toBeGreaterThanOrEqual(5);
    expect([...picks].some((r) => !!vehicleOf(r as never))).toBe(by === 'road');
  });

  it.each([
    ['frag', 'grenadeThrown'],
    ['molotov', 'grenadeThrown'],
    ['sandbags', 'coverBuilt'],
  ] as const)('uses its %s', async (gear, kind) => {
    const role = kitId({
      ...startLoadout(gear === 'sandbags' ? 'engineer' : 'infantry'),
      gear: [gear],
    });
    // A Molotov doesn't go far: start near enough to need one.
    const guards = { sandbags: 0, frag: 700, molotov: 480 }[gear];
    const { h, bot } = await pilotGame([role], 'road', guards);
    let used = 0;
    for (let life = 0; life < 4 && !used; life++) {
      await bot.deploy(h.game);
      const { run } = h.runs.at(-1)!;
      for (let i = 0; i < 2400 && !run.ended; i++) {
        run.step(IDLE_INPUT);
        used += run.attempt.world.state.events.filter(
          (e) =>
            e.kind === kind &&
            e.by === run.liveId &&
            (e.kind !== 'grenadeThrown' || !!e.molotov === (gear === 'molotov')),
        ).length;
      }
      await h.settle();
    }
    expect(used).toBeGreaterThan(0);
  });
});
