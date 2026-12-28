/** "Hold until relieved" ([D296]): the clock at Pegasus Bridge, the help, and the retreat. */
import { describe, expect, it } from 'vitest';
import { MISSION_PEGASUS as MAP, PEGASUS } from '../../content/maps/pegasus';
import { hasString } from '../../content/strings';
import { DEFAULT_TUNING as T } from '../../content/tuning';
import { meters } from '../../content/units';
import { hashState } from '../core/hash';
import type { World } from '../state';
import { createWorld, getView, spawnSoldier, step } from '../sim';
import { dynamicBlockers } from '../world/blockers';
import type { MapDef } from '../world/map';

const cell = PEGASUS.cell;
const bothBridges = ['cp-canal', 'cp-horsa'];
const squadOf = (w: World, id: string) =>
  w.state.soldiers.filter((s) => s.spawnPointId === `peg-sq-${id}`);
const run = (w: World, seconds: number) => {
  for (let i = 0; i < seconds * 60; i++) step(w, new Map());
};
/** Runs with these flags ours, whoever stands on them. */
const hold = (w: World, seconds: number, ...ids: string[]) => {
  for (let i = 0; i < seconds * 60; i++) {
    for (const id of ids) w.state.capturePoints.find((c) => c.id === id)!.stage = 'ours';
    step(w, new Map());
  }
};
/** Only what comes later, and no guard to fire a flare. */
const EMPTY: MapDef = {
  ...MAP,
  squads: MAP.squads!.filter((s) => s.reserve && !s.id.includes('alarm')),
  triggers: MAP.triggers!.filter((t) => !('flare' in t.when)),
};

describe('relief at Pegasus Bridge', () => {
  /** Only the helpers come: the clock and the retreat, without a battle in the way. */
  const HELP: MapDef = {
    ...EMPTY,
    squads: EMPTY.squads!.map((s) => (s.team === 'player' ? s : { ...s, members: [] })),
  };
  const friends = (w: World, id: string) => squadOf(w, id).filter((s) => s.team === undefined);

  it('the clock runs while both bridges are ours, stands still when one is lost, and brings help', () => {
    const w = createWorld(HELP, T);
    const clock = () => getView(w).countdown;
    hold(w, 5, 'cp-canal');
    expect(clock()).toBeUndefined(); // one bridge doesn't start it
    hold(w, 30, ...bothBridges);
    expect(clock()).toMatchObject({ key: 'hud.pegasus.paras', paused: false });
    const left = clock()!.ticks;
    expect(left / 60).toBeCloseTo(60, 0);
    w.state.capturePoints.find((c) => c.id === 'cp-horsa')!.stage = 'neutral';
    run(w, 10);
    expect(clock()).toMatchObject({ key: 'hud.pegasus.paused', paused: true });
    expect(Math.abs(clock()!.ticks - left)).toBeLessThanOrEqual(1);
    hold(w, 61, ...bothBridges);
    expect(friends(w, 'paras')).toHaveLength(8);
    expect(clock()).toMatchObject({ key: 'hud.pegasus.commandos', paused: false });
    hold(w, 88, ...bothBridges);
    // Walking past the east road's flag isn't taking it: cutting that road is the player's.
    expect(w.state.capturePoints.find((c) => c.id === 'cp-east-road')!.stage).toBe('enemy');
    expect(friends(w, 'commandos')).toHaveLength(0);
    // They walked in on their own and are by the river bridge.
    const flag = PEGASUS.horsaFlag * cell;
    expect(friends(w, 'paras').every((s) => Math.abs(s.y - flag) < meters(12))).toBe(true);
    expect(getView(w).soldiers.every((s) => s.role === 'echo')).toBe(true);
    hold(w, 3, ...bothBridges);
    expect(friends(w, 'commandos')).toHaveLength(8);
    expect(clock()).toBeUndefined();
    expect(HELP.triggers!.every((t) => !t.countdown || hasString(t.countdown.key))).toBe(true);
  }, 30_000);

  /** Both bridges held until the clock is out, by someone nothing can kill. */
  const relieved = (map: MapDef, me = true) => {
    const w = createWorld(map, T);
    const id = me ? spawnSoldier(w, 'canal', { minHp: 1 }) : undefined;
    // (A little over three minutes: whoever stands on a flag keeps taking it back.)
    for (let i = 0; i < 200 && w.state.retreatSince === undefined; i++) hold(w, 1, ...bothBridges);
    expect(w.state.retreatSince).toBeDefined();
    return { w, id };
  };
  const quiet = MAP.squads!.map((s) => (s.team === 'player' ? { ...s, members: [] } : s));

  it('when the commandos come the enemy runs off the map, all of them, and that wins it', () => {
    const { w, id } = relieved({ ...MAP, squads: quiet });
    const enemies = w.state.soldiers.filter((s) => s.team === 'enemy' && s.alive);
    expect(enemies.length).toBeGreaterThan(20);
    const calls = w.state.triggered!.length;
    for (let i = 0; i < 120 * 60 && !w.state.missionComplete; i++) step(w, new Map());
    expect(w.state.missionComplete?.by).toBe(id);
    expect(w.state.triggered).toHaveLength(calls); // no more waves
    const gone = w.state.soldiers.filter((s) => s.gone);
    expect(gone.length).toBeGreaterThan(20);
    const shown = getView(w).soldiers.map((s) => s.id);
    expect(gone.some((s) => shown.includes(s.id))).toBe(false);
    // A tank that left is not a wreck: it doesn't block the way for the next.
    const solid = dynamicBlockers(w).map((b) => b.id);
    expect(gone.some((s) => solid.includes(`wreck:${s.id}`))).toBe(false);
    // Everyone really gets out by a road or on a boat, rather than being given up on.
    const out = MAP.exits!.map((way) => way.at(-1)!);
    const stuck = gone.filter(
      (s) => !s.deck && !out.some((p) => Math.hypot(p.x - s.x, p.y - s.y) < meters(5.5)),
    );
    expect(stuck.map((s) => `${s.id} ${s.roleId} ${s.spawnPointId}`)).toEqual([]);
  }, 60_000);

  it('is not won with nobody of ours there, only squads: the next life does that', () => {
    const { w } = relieved(HELP, false);
    run(w, 5);
    expect(w.state.missionComplete).toBeNull();
    const me = spawnSoldier(w, 'canal');
    run(w, 1);
    expect(w.state.missionComplete?.by).toBe(me);
  }, 30_000);

  it('help plays the same twice', () => {
    const play = () => {
      const w = createWorld(MAP, T);
      hold(w, 100, ...bothBridges);
      expect(friends(w, 'paras')).toHaveLength(8);
      return hashState(w.state);
    };
    expect(play()).toBe(play());
  }, 60_000);
});
