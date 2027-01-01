import { expect, it, vi } from 'vitest';
import { kitId, startLoadout } from '../../content/loadouts';
import { baseTimerSeconds } from '../../content/spawn-timers';
import { DEFAULT_TUNING } from '../../content/tuning';
import type { MissionState, SpawnOption } from '../../contracts/mission';
import { startAttempt } from '../../sim/attempt';
import { damageSoldier } from '../../sim/combat/damage';
import { IDLE_INPUT } from '../../sim/entities/soldier';
import { getSoldier } from '../../sim/sim';
import { BATTLE_MAP } from '../battle-setup';
import { LiveRun } from '../live-run';
import { createInlineResolveRunner } from '../resolve-runner';
import { BattleParty, canJoinRun, type PartyDeployment } from './battle';
import type { Envelope, Seat } from './room';
import { autopilotCount } from './autopilot-room';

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

const west: Extract<SpawnOption, { kind: 'new' }> = {
  kind: 'new',
  spawnPointId: 'west',
  entryTick: 0,
};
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

it('publishes host-local teammates to a remote guest and records them with the primary life', async () => {
  expect(autopilotCount(9)).toBe(3);
  expect(autopilotCount(9, 2)).toBe(2);
  const [host, guest] = pair();
  await vi.waitFor(() => expect(host.party.ready && guest.party.ready).toBe(true));
  host.party.choose(west, 'rifleman');
  guest.party.choose(east, 'rifleman');
  await vi.waitFor(() => expect(guest.plans).toHaveLength(1));
  const h = host.plans[0]!;
  const g = guest.plans[0]!;
  const bot = {
    mode: 'new' as const,
    soldierId: h.allocateCompanionId!(),
    spawnPointId: 'west',
    entryTick: 0,
    roleId: 'rifleman' as const,
  };
  expect(bot.soldierId).not.toBe(h.live.soldierId);
  expect(bot.soldierId).not.toBe(g.live.soldierId);
  const remote = attempt(g); // The guest can prepare before the host's companion plan arrives.
  h.addCompanions!([bot]);
  await vi.waitFor(() =>
    expect(g.simulation.companions().map((companion) => companion.live.soldierId)).toContain(
      bot.soldierId,
    ),
  );
  const move = { ...IDLE_INPUT, move: { x: 1, y: 0 } };
  const primary = startAttempt({
    map: BATTLE_MAP,
    tuning: DEFAULT_TUNING,
    soldiers: h.history.soldiers,
    attempt: 1,
    from: { kind: 'start' },
    live: h.live,
    party: h.simulation,
    localCompanions: {
      lives: [bot],
      input(world, id) {
        h.companionInput!(id, world.state.tick, move);
        return move;
      },
      end(id, tick) {
        h.companionEnd!(id, tick);
      },
    },
  });
  primary.step(IDLE_INPUT);
  await vi.waitFor(() => expect(g.simulation.input(bot.soldierId, 0)).toEqual(move));
  remote.step(IDLE_INPUT);
  expect(remote.view().soldiers.some((s) => s.id === bot.soldierId && s.teammate)).toBe(true);
  const live = primary.liveSoldier()!;
  damageSoldier(primary.world, live, live.hp + 100, undefined, 'dev');
  primary.step();
  const result = primary.finish();
  expect(result.companionSegments[0]?.segment.endReason).toBe('stepOut');
  h.finish(primary.tick, result.liveSegment, result.companionSegments);
  await vi.waitFor(() =>
    expect(guest.revisions.at(-1)?.soldiers.map((soldier) => soldier.id)).toContain(bot.soldierId),
  );
  expect(guest.revisions.at(-1)?.soldiers.map((soldier) => soldier.id)).toContain(h.live.soldierId);
});

it('both sides simulate each soldier with its owner’s loadout; an illegal one deploys as the free class', async () => {
  const mine = kitId({ ...startLoadout('recon'), armor: 'light', gear: ['boots'] });
  const cheat = 'kit:infantry/rifle/-/heavy/frag+bandolier+boots' as const;
  const [host, guest] = pair();
  await vi.waitFor(() => expect(host.party.ready && guest.party.ready).toBe(true));
  // When its timer first lets it in, as its owner's screen says.
  const ready = baseTimerSeconds(mine, DEFAULT_TUNING.spawnTimers) * 60;
  host.party.choose({ ...west, entryTick: ready }, mine);
  guest.party.choose(east, cheat);
  await vi.waitFor(() => expect(guest.plans).toHaveLength(1));
  const h = host.plans[0]!;
  const g = guest.plans[0]!;
  expect(h.live).toMatchObject({ roleId: mine });
  expect(g.simulation.companions()[0]?.live).toMatchObject({ roleId: mine });
  expect(g.live).toMatchObject({ roleId: 'rifleman' });
  expect(h.simulation.companions()[0]?.live).toMatchObject({ roleId: 'rifleman' });
});

it('sends friends who pick together in together, when the slower class is ready', async () => {
  const timer = DEFAULT_TUNING.spawnTimers.seconds.heavy * 60;
  const heavy: SpawnOption = { kind: 'new', spawnPointId: 'west', entryTick: timer };
  for (const [option, role] of [
    [east, 'rifleman'],
    [heavy, 'gunner'],
  ] as const) {
    const [host, guest] = pair();
    await vi.waitFor(() => expect(host.party.ready && guest.party.ready).toBe(true));
    host.party.choose(heavy, 'gunner');
    guest.party.choose(option, role);
    await vi.waitFor(() => expect(guest.plans).toHaveLength(1));
    const g = guest.plans[0]!;
    expect(g.live).toMatchObject({ roleId: role, entryTick: timer });
    expect(g.option).toMatchObject({ entryTick: timer });
    expect(g.simulation.companions()[0]?.live).toMatchObject({ roleId: 'gunner' });
  }
});

it('makes a friend wait for a class someone already took into the battle', async () => {
  const timer = DEFAULT_TUNING.spawnTimers.seconds.heavy * 60;
  const heavy: SpawnOption = { kind: 'new', spawnPointId: 'west', entryTick: timer };
  const [host, guest] = pair();
  await vi.waitFor(() => expect(host.party.ready && guest.party.ready).toBe(true));
  host.party.choose(heavy, 'gunner');
  guest.party.choose(east, 'rifleman');
  await vi.waitFor(() => expect(guest.plans).toHaveLength(1));
  const g = guest.plans[0]!;
  const run = attempt(g);
  run.runHeadless(timer);
  run.step();
  const live = run.liveSoldier()!;
  damageSoldier(run.world, live, live.hp + 100, undefined, 'dev');
  run.step();
  g.finish(run.tick, run.finish().liveSegment);
  await vi.waitFor(() => expect(guest.revisions.at(-1)?.attemptCount).toBe(1));
  guest.party.choose(heavy, 'gunner');
  await vi.waitFor(() => expect(guest.plans).toHaveLength(2));
  expect(guest.plans[1]!.live).toMatchObject({ roleId: 'gunner', entryTick: 2 * timer });
});
