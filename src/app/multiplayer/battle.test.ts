import { expect, it, vi } from 'vitest';
import { DEFAULT_TUNING } from '../../content/tuning';
import type { MissionState, SpawnOption } from '../../contracts/mission';
import { startAttempt } from '../../sim/attempt';
import { damageSoldier } from '../../sim/combat/damage';
import { IDLE_INPUT } from '../../sim/entities/soldier';
import { getSoldier } from '../../sim/sim';
import { BATTLE_MAP } from '../battle-setup';
import { LiveRun } from '../live-run';
import { createInlineResolveRunner } from '../resolve-runner';
import { BattleParty, canJoinRun, type BattleSeat, type PartyDeployment } from './battle';
import type { Envelope, Seat } from './room';
import { autopilotCount, autopilotRooms } from './autopilot-room';
import { AutopilotPlayer } from './autopilot-player';
import { CampaignAutopilot } from '../campaign-autopilot';
import { GameController } from '../game';
import { RecordingUi } from '../headless';
import { MemoryStore } from '../../persistence/storage';
import { arena } from '../../sim/__tests__/helpers';

function pair() {
  const handlers = new Map<Seat, (message: Envelope) => void>();
  function player(seat: Seat) {
    function send(scope: string, type: string, data?: unknown) {
      queueMicrotask(() =>
        handlers.get(seat === 'host' ? 'guest' : 'host')?.({
          scope,
          type,
          data: structuredClone(data),
        }),
      );
    }
    const room = {
      seat,
      paired: true,
      watch: (fn: () => void) => {
        fn();
        return () => {};
      },
      subscribe: (fn: (message: Envelope) => void) => {
        handlers.set(seat, fn);
        return () => {
          handlers.delete(seat);
        };
      },
      send,
      sendPacked: async (scope: string, type: string, data: unknown) => send(scope, type, data),
      connect: () => {},
    };
    const party = new BattleParty(
      room,
      'battle',
      BATTLE_MAP,
      DEFAULT_TUNING,
      createInlineResolveRunner(),
    );
    const plans: PartyDeployment[] = [];
    const revisions: MissionState[] = [];
    party.attach({
      deploy: (deployment) => plans.push(deployment),
      history: (state) => revisions.push(state),
    });
    return { party, plans, revisions };
  }
  return [player('host'), player('guest')] as const;
}

function attempt(plan: PartyDeployment) {
  return startAttempt({
    map: BATTLE_MAP,
    tuning: DEFAULT_TUNING,
    soldiers: plan.history.soldiers,
    attempt: plan.history.attemptCount + 1,
    from: { kind: 'start' },
    live: plan.live,
    party: plan.simulation,
  });
}

const west: SpawnOption = { kind: 'new', spawnPointId: 'west', entryTick: 0 };
const east: SpawnOption = { kind: 'new', spawnPointId: 'east', entryTick: 0 };

it('coordinates the normal spawn, simulates teammate controls, and orders finished lives on the host', async () => {
  const [host, guest] = pair();
  await vi.waitFor(() => expect(host.party.ready && guest.party.ready).toBe(true));
  host.party.choose(west, 'rifleman');
  expect(host.plans).toHaveLength(0);
  guest.party.choose(east, 'rifleman');
  await vi.waitFor(() => expect(guest.plans).toHaveLength(1));
  const h = host.plans[0]!;
  const g = guest.plans[0]!;
  expect(h.together && g.together).toBe(true);
  expect(h.simulation.companions()[0]?.live).toEqual(g.live);
  h.prepared();
  expect(h.canStart()).toBe(false);
  g.prepared();
  await vi.waitFor(() => expect(h.canStart() && g.canStart()).toBe(true));

  const first = attempt(h);
  const second = attempt(g);
  const teammate = getSoldier(first.world, g.live.soldierId)!;
  const startX = teammate.x;
  const move = { ...IDLE_INPUT, move: { x: 1, y: 0 } };
  g.input(0, move);
  await vi.waitFor(() => expect(host.party.teammateTick).toBe(0));
  first.step(IDLE_INPUT);
  second.step(move);
  expect(teammate.x).toBeGreaterThan(startX);
  expect(first.view().soldiers.find((s) => s.id === teammate.id)?.teammate).toBe(true);
  expect(host.party.owns(g.live.soldierId)).toBe(false);

  const finish = (run: ReturnType<typeof attempt>, plan: PartyDeployment) => {
    const live = run.liveSoldier()!;
    damageSoldier(run.world, live, live.hp + 100, undefined, 'dev');
    run.step();
    plan.finish(run.tick, run.finish().liveSegment);
  };
  finish(second, g);
  await vi.waitFor(() => expect(host.revisions.at(-1)?.attemptCount).toBe(1));
  expect(host.revisions.at(-1)?.soldiers[0]?.id).toBe(g.live.soldierId);
  finish(first, h);
  await vi.waitFor(() => expect(guest.revisions.at(-1)?.attemptCount).toBe(2));
  expect(guest.revisions.at(-1)).toEqual(host.revisions.at(-1));
  expect(host.party.teammateTick).toBeNull();
});

it('schedules a near-future respawn inside the surviving player’s branch', async () => {
  const [host, guest] = pair();
  await vi.waitFor(() => expect(host.party.ready && guest.party.ready).toBe(true));
  host.party.choose(west, 'rifleman');
  guest.party.choose(east, 'rifleman');
  await vi.waitFor(() => expect(guest.plans).toHaveLength(1));
  const h = host.plans[0]!;
  const g = guest.plans[0]!;
  const run = attempt(g);
  run.step();
  const live = run.liveSoldier()!;
  damageSoldier(run.world, live, live.hp + 100, undefined, 'dev');
  run.step();
  g.finish(run.tick, run.finish().liveSegment);
  h.input(30, IDLE_INPUT);
  await vi.waitFor(() => expect(guest.revisions.at(-1)?.attemptCount).toBe(1));
  guest.party.choose({ ...east, entryTick: 120 }, 'rifleman');
  await vi.waitFor(() => expect(guest.plans).toHaveLength(2));
  const next = guest.plans[1]!;
  expect(next.together).toBe(false);
  expect(next.history.attemptCount).toBe(0);
  expect(next.catchUpTo()).toBe(30);
  expect(next.simulation.companions()[0]?.live).toEqual(h.live);
  expect(h.simulation.companions().at(-1)?.live).toEqual(next.live);
  const survivor = attempt(h);
  survivor.runHeadless(120);
  expect(getSoldier(survivor.world, next.live.soldierId)?.controllable).toBe(true);

  const incoming = attempt(next);
  incoming.runHeadless(next.catchUpTo()!);
  const leadIn = new LiveRun(
    incoming,
    next.option,
    0,
    { x: 0, y: 0 },
    {
      onControl: () => {},
      onTick: () => {},
      onOver: () => {},
    },
    next,
  );
  next.prepared();
  await vi.waitFor(() => expect(next.canStart()).toBe(true));
  expect(leadIn.step(IDLE_INPUT)).toBe(false);
  h.input(120, IDLE_INPUT);
  await vi.waitFor(() => expect(next.catchUpTo()).toBe(120));
  for (let i = 0; i < 90; i++) expect(leadIn.step(IDLE_INPUT)).toBe(true);
  expect(leadIn.tick).toBe(120);
  expect(leadIn.willHonorInput).toBe(true);
});

it('joins shortly ahead of the active leadIn and branches for past and distant spawns', () => {
  expect(canJoinRun(15 * 60, 20 * 60)).toBe(true);
  expect(canJoinRun(15 * 60, 25 * 60)).toBe(false);
  expect(canJoinRun(15 * 60, 10 * 60)).toBe(false);
});

it('grants four local participants distinct soldiers on the same branch and routes their inputs', async () => {
  expect(autopilotCount(9)).toBe(3);
  expect(autopilotCount(9, 2)).toBe(2);
  const rooms = autopilotRooms('local', 3);
  const players = [rooms.primary, ...rooms.bots].map((room) => {
    const party = new BattleParty(
      room,
      'local',
      BATTLE_MAP,
      DEFAULT_TUNING,
      createInlineResolveRunner(),
    );
    const plans: PartyDeployment[] = [];
    party.attach({ deploy: (plan) => plans.push(plan), history() {} });
    return { party, plans };
  });
  try {
    await vi.waitFor(() => expect(players.every(({ party }) => party.ready)).toBe(true));
    for (const { party } of players) party.choose(west, 'rifleman');
    await vi.waitFor(() => expect(players.every(({ plans }) => plans.length === 1)).toBe(true));
    const plans = players.map(({ plans }) => plans[0]!);
    expect(new Set(plans.map(({ live }) => live.soldierId)).size).toBe(4);
    const host = plans[0]!;
    expect(host.simulation.companions()).toHaveLength(3);
    for (const plan of plans) plan.prepared();
    await vi.waitFor(() => expect(plans.every((plan) => plan.canStart())).toBe(true));
    const move = { ...IDLE_INPUT, move: { x: 1, y: 0 } };
    for (const plan of plans.slice(1)) plan.input(0, move);
    await vi.waitFor(() =>
      expect(host.simulation.input(plans[3]!.live.soldierId, 0)).toEqual(move),
    );
    const run = attempt(host);
    expect(run.view().soldiers.filter((soldier) => soldier.teammate)).toHaveLength(3);
    run.step(IDLE_INPUT);
    for (const plan of plans.slice(1)) {
      expect(getSoldier(run.world, plan.live.soldierId)!.x).toBeGreaterThan(
        BATTLE_MAP.spawnPoints.find((point) => point.id === 'west')!.position.x,
      );
      expect(players[0]!.party.owns(plan.live.soldierId)).toBe(false);
    }
  } finally {
    for (const { party } of players) party.dispose();
    rooms.dispose();
  }
});

it('runs two real Autopilot controllers through a shared deployment and an independent respawn', async () => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance'],
  });
  const rooms = autopilotRooms('pilots', 1);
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
  const resolver = createInlineResolveRunner();
  const clock = {
    after: (ms: number, fn: () => void) => {
      const id = setTimeout(fn, ms);
      return () => clearTimeout(id);
    },
  };
  const adapters = { map, tuning: () => DEFAULT_TUNING, resolver, clock };
  const host = new BattleParty(rooms.primary, 'pilots', map, DEFAULT_TUNING, resolver);
  const guest = new BattleParty(rooms.bots[0]!, 'pilots', map, DEFAULT_TUNING, resolver);
  const errors: string[] = [];
  let paused = false;
  const secondary = new AutopilotPlayer(
    guest,
    adapters,
    () => paused,
    (message) => errors.push(message),
  );
  const pilot = new CampaignAutopilot(map, (message) => errors.push(message));
  let timer: ReturnType<typeof setInterval> | undefined;
  const primary = new GameController({
    ...adapters,
    party: host,
    store: new MemoryStore(),
    ui: new RecordingUi(),
    battle: {
      start(run) {
        pilot.attach(run);
        timer = setInterval(() => {
          if (!paused && !run.ended) run.step(IDLE_INPUT);
        }, 1000 / 45); // Deliberately different cadence to the secondary's own timer.
      },
      stop() {
        clearInterval(timer);
      },
    },
    options: { resumeOnReload: false, resolvePace: () => null },
  });
  try {
    await primary.newMission({ deploy: false });
    host.attach({
      deploy: (plan) => void primary.deployWithParty(plan),
      history(state, frames) {
        primary.applyPartyHistory(state, frames);
        if (frames) secondary.history(state, frames);
      },
    });
    await secondary.start();
    await vi.advanceTimersByTimeAsync(0);
    await pilot.deploy(primary);
    await vi.advanceTimersByTimeAsync(6500);
    const first = primary.run!;
    const second = secondary.controller.run!;
    expect(first.willHonorInput && second.willHonorInput).toBe(true);
    expect(first.drivenInput).not.toBeNull();
    expect(second.drivenInput).not.toBeNull();
    const teammate = first.view().soldiers.find((s) => s.id === second.liveId && s.teammate);
    const secondLive = second.view().soldiers.find((s) => s.id === second.liveId);
    expect(teammate).toBeDefined();
    expect(first.tick).toBe(second.tick);
    expect(teammate?.x).toBeGreaterThan(100);
    expect(teammate?.x).toBeCloseTo(secondLive!.x);
    expect(teammate?.y).toBeCloseTo(secondLive!.y);
    expect(second.view().soldiers.some((s) => s.id === first.liveId && s.teammate)).toBe(true);
    paused = true;
    const ticks = [first.tick, second.tick];
    await vi.advanceTimersByTimeAsync(1000);
    expect([first.tick, second.tick]).toEqual(ticks);
    paused = false;
    second.requestKill();
    await vi.advanceTimersByTimeAsync(2500);
    expect(secondary.controller.mission.soldiers.some((s) => s.id === second.liveId)).toBe(true);
    expect(primary.run).toBe(first);
    expect(first.ended).toBe(false);
    expect(errors).toEqual([]);
  } finally {
    primary.dispose();
    secondary.dispose();
    host.dispose();
    rooms.dispose();
    vi.useRealTimers();
  }
});

it('shares two host-local Autopilots with the existing remote guest', async () => {
  const handlers = new Map<Seat, (message: Envelope) => void>();
  function network(seat: Seat) {
    const send = (scope: string, type: string, data?: unknown, sender?: BattleSeat) => {
      queueMicrotask(() =>
        handlers.get(seat === 'host' ? 'guest' : 'host')?.({ scope, type, data, sender }),
      );
    };
    return {
      seat,
      paired: true,
      watch(fn: () => void) {
        fn();
        return () => {};
      },
      subscribe(fn: (message: Envelope) => void) {
        handlers.set(seat, fn);
        return () => {
          handlers.delete(seat);
        };
      },
      connect() {},
      send,
      sendPacked: async (scope: string, type: string, data: unknown, sender?: BattleSeat) =>
        send(scope, type, data, sender),
    };
  }
  const hostRooms = autopilotRooms('mixed', 2, network('host'));
  const guestRooms = autopilotRooms('mixed', 2, network('guest'));
  const players = [hostRooms.primary, guestRooms.primary, ...hostRooms.bots].map((room) => {
    const party = new BattleParty(
      room,
      'mixed',
      BATTLE_MAP,
      DEFAULT_TUNING,
      createInlineResolveRunner(),
    );
    const plans: PartyDeployment[] = [];
    party.attach({ deploy: (plan) => plans.push(plan), history() {} });
    return { party, plans };
  });
  try {
    expect(guestRooms.bots).toHaveLength(0);
    await vi.waitFor(() => expect(players.every(({ party }) => party.ready)).toBe(true));
    for (const { party } of players) party.choose(west, 'rifleman');
    await vi.waitFor(() => expect(players.every(({ plans }) => plans.length === 1)).toBe(true));
    const plans = players.map(({ plans }) => plans[0]!);
    expect(plans[1]!.simulation.companions()).toHaveLength(3);
    const move = { ...IDLE_INPUT, move: { x: 1, y: 0 } };
    plans[2]!.input(0, move);
    plans[1]!.input(0, move);
    await vi.waitFor(() => {
      expect(plans[1]!.simulation.input(plans[2]!.live.soldierId, 0)).toEqual(move);
      expect(plans[3]!.simulation.input(plans[1]!.live.soldierId, 0)).toEqual(move);
    });
  } finally {
    for (const { party } of players) party.dispose();
    hostRooms.dispose();
    guestRooms.dispose();
  }
});
