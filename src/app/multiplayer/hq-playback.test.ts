import { expect, it } from 'vitest';
import { DEFAULT_TUNING } from '../../content/tuning';
import { IDLE_INPUT } from '../../sim/entities/soldier';
import { getSoldier } from '../../sim/sim';
import { HubDriver } from '../hub';
import { HQ_TEAMMATE_ID, HqPlayback, hqSample } from './hq-playback';

const pose = { x: 100, y: 200, facing: Math.PI - 0.2, hp: 50, maxHp: 50, alive: true };

it('interpolates HQ poses between packets and cuts across respawns', () => {
  const playback = new HqPlayback();
  playback.receive({ pose, actions: [] }, 100);
  playback.receive({ pose: { ...pose, x: 130, facing: -Math.PI + 0.2 }, actions: [] }, 200);
  expect(playback.step(265).soldier?.x).toBe(107.5);
  const halfway = playback.step(290).soldier!;
  expect(halfway.x).toBe(115);
  expect(halfway.facing).toBeCloseTo(Math.PI);
  expect(playback.step(365).soldier?.x).toBe(130);
  playback.receive({ pose: { ...pose, x: 900, y: 800 }, actions: [] }, 400);
  expect(playback.step(500).soldier?.x).toBe(130);
  expect(playback.step(540).soldier?.x).toBe(900);
  playback.clear();
  expect(playback.step(540).soldier).toBeNull();
});

it('plays a teammate’s shot once using local targets and leaves practice arrivals local', () => {
  const sender = new HubDriver(DEFAULT_TUNING, () => {});
  const receiver = new HubDriver(DEFAULT_TUNING, () => {});
  const practice = sender.targets[0]!;
  const shooter = getSoldier(sender.world, sender.liveId)!;
  shooter.x = practice.home.x;
  shooter.y = practice.home.y - 40;
  const target = getSoldier(receiver.world, receiver.targets[0]!.id)!;
  const hp = target.hp;

  sender.step({ ...IDLE_INPUT, aim: Math.PI / 2, fire: true });
  const view = sender.view();
  const sent = hqSample(
    view,
    view.soldiers.find((s) => s.id === sender.liveId)!,
  );
  expect(sent.actions).toHaveLength(1);

  const playback = new HqPlayback();
  playback.receive(sent, 100);
  expect(playback.step(200).actions).toEqual([]);
  receiver.step(IDLE_INPUT, playback.step(240).actions);
  expect(receiver.view().events).toContainEqual(
    expect.objectContaining({ kind: 'shotFired', by: HQ_TEAMMATE_ID }),
  );
  const received = receiver.view();
  expect(
    hqSample(
      received,
      received.soldiers.find((s) => s.id === receiver.liveId)!,
    ).actions,
  ).toEqual([]);
  expect(playback.step(260).actions).toEqual([]);
  for (let i = 0; i < 8; i++) receiver.step(IDLE_INPUT);
  expect(target.hp).toBeLessThan(hp);

  sender.launchArrivals('many');
  expect(sender.arrivals().length).toBeGreaterThan(0);
  expect(receiver.arrivals()).toEqual([]);
});

it('plays the teammate’s projectiles and callouts through ordinary HQ events', () => {
  const receiver = new HubDriver(DEFAULT_TUNING, () => {});
  const playback = new HqPlayback();
  playback.receive(
    {
      pose,
      actions: [
        { kind: 'shot', x: 100, y: 200, angle: 0, weapon: 'rocket' },
        { kind: 'throw', x: 100, y: 200, angle: 0, distance: 100 },
        { kind: 'emote', emote: 'ready' },
      ],
    },
    100,
  );
  receiver.step(IDLE_INPUT, playback.step(240).actions);
  for (const kind of ['rocketLaunched', 'grenadeThrown', 'emote']) {
    expect(receiver.view().events).toContainEqual(
      expect.objectContaining({ kind, by: HQ_TEAMMATE_ID }),
    );
  }
});
