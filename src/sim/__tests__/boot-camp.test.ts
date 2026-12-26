/**
 * Boot camp, the new basic training ([D269]): a player who only does the obvious thing gets what
 * each station is there to teach. Played headless, station by station, with the starter kits.
 */
import { describe, expect, it } from 'vitest';
import { kitId, startLoadout } from '../../content/loadouts';
import { BOOT_CAMP } from '../../content/scenarios';
import type { ClassId } from '../../contracts/mission';
import type { SoldierInput } from '../entities/soldier';
import { getSoldier, type World } from '../sim';
import { hasLineOfSight } from '../combat/shots';
import { validateMap } from '../world/map';
import { findPath } from '../world/nav';
import { run, soldierAt, world } from './helpers';

const T = 64;
type P = { x: number; y: number };
const at = (x: number, y: number): P => ({ x: x * T, y: y * T });
const camp = () => world(BOOT_CAMP);
const join = (w: World, c: ClassId, p: P) =>
  soldierAt(w, p, { roleId: kitId(startLoadout(c)), team: 'player' });
const gate = (w: World, id: string) => w.state.gates.find((g) => g.id === id)!;
const open = (w: World, id: string) => {
  gate(w, id).open = true;
};
const target = (w: World, id: string) => w.state.objectives.find((o) => o.id === id)!;
const spot = (id: string) => BOOT_CAMP.objectives!.find((o) => o.id === id)!.position;
const squad = (w: World, id: string) =>
  w.state.soldiers.filter((s) => s.team === 'enemy' && s.spawnPointId === `sq-${id}`);
const left = (w: World, id: string) => squad(w, id).filter((s) => s.alive).length;

/** Walk toward `to`, look at `aim`, press what's given. */
function input(s: P, to: P, aim: P, more: Partial<SoldierInput> = {}): SoldierInput {
  const d = Math.hypot(to.x - s.x, to.y - s.y);
  return {
    move: d < 4 ? { x: 0, y: 0 } : { x: (to.x - s.x) / d, y: (to.y - s.y) / d },
    aim: Math.atan2(aim.y - s.y, aim.x - s.x),
    aimDistance: Math.hypot(aim.x - s.x, aim.y - s.y),
    fire: false,
    interact: false,
    ...more,
  };
}
function act(w: World, id: string, to: P, aim: P, more: Partial<SoldierInput> = {}): void {
  run(w, 1, { [id]: input(getSoldier(w, id)!, to, aim, more) });
}

/** Follows the path to `to`; false if they die or don't make it. */
function go(w: World, id: string, to: P, more: Partial<SoldierInput> = {}, seconds = 30): boolean {
  const path = findPath(w, getSoldier(w, id)!, to) ?? [];
  for (let t = 0; t < seconds * 60; t++) {
    const s = getSoldier(w, id)!;
    if (!s.alive) return false;
    while (path.length && Math.hypot(path[0]!.x - s.x, path[0]!.y - s.y) < 12) path.shift();
    if (!path.length) return true;
    act(w, id, path[0]!, path[0]!, more);
  }
  return false;
}

/** Stands at `from` tapping fire at `aim` until `done`; seconds used, or null. */
function shoot(w: World, id: string, aim: () => P, done: () => boolean, seconds: number) {
  for (let t = 0; t < seconds * 60; t++) {
    if (done()) return t / 60;
    const s = getSoldier(w, id)!;
    if (!s.alive) return null;
    act(w, id, s, aim(), { fire: t % 6 < 4 });
  }
  return done() ? seconds : null;
}

describe('boot camp', () => {
  it('is a valid training course that starts with a run in from the east', () => {
    expect(() => validateMap(BOOT_CAMP)).not.toThrow();
    expect(BOOT_CAMP.training).toBe(true);
    const start = BOOT_CAMP.spawnPoints[0]!;
    expect(start.arrival?.kind).toBe('run');
    expect(start.arrival!.path![0]!.x).toBeGreaterThan(start.position.x);
    expect(Math.abs(Math.cos(start.facing) + 1)).toBeLessThan(1e-6); // west
  });

  it('road: the lever is the only way in', () => {
    const w = camp();
    const id = join(w, 'infantry', at(55, 38.5));
    const lever = BOOT_CAMP.levers![0]!.position;
    expect(go(w, id, { x: lever.x, y: lever.y + 40 })).toBe(true);
    expect(gate(w, 'door-range').open).toBe(false);
    act(w, id, lever, lever, { interact: true });
    run(w, 30);
    expect(gate(w, 'door-range').open).toBe(true);
    expect(go(w, id, at(6.5, 32.5))).toBe(true);
  });

  it('range: bullets get the open ones and the far one; the walled one takes a grenade', () => {
    const w = camp();
    const id = join(w, 'infantry', at(6, 31.6));
    for (const t of ['t-near', 't-near-2'])
      expect(
        shoot(
          w,
          id,
          () => spot(t),
          () => target(w, t).destroyed,
          15,
        ),
      ).not.toBeNull();
    // Bullets from anywhere along the sandbags hit the wall instead.
    for (const x of [1.5, 7, 10, 13.5]) {
      expect(go(w, id, at(x, 31.6))).toBe(true);
      shoot(
        w,
        id,
        () => spot('t-wall'),
        () => false,
        3,
      );
    }
    expect(target(w, 't-wall').hp).toBe(60);
    expect(target(w, 't-wall').destroyed).toBe(false);
    expect(go(w, id, at(9.8, 32.6))).toBe(true);
    for (let t = 0; t < 60 * 30 && !target(w, 't-wall').destroyed; t++) {
      const s = getSoldier(w, id)!;
      act(w, id, s, spot('t-wall'), { frag: true });
    }
    expect(target(w, 't-wall').destroyed).toBe(true);
    expect(gate(w, 'door-yard').open).toBe(false);
    expect(go(w, id, at(13, 31.3))).toBe(true);
    expect(
      shoot(
        w,
        id,
        () => spot('t-far'),
        () => target(w, 't-far').destroyed,
        20,
      ),
    ).not.toBeNull();
    run(w, 30);
    expect(gate(w, 'door-yard').open).toBe(true);
  });

  it('flag: standing on it opens the trench', () => {
    const w = camp();
    open(w, 'door-yard');
    const id = join(w, 'infantry', at(13.5, 34));
    expect(go(w, id, at(19.5, 29))).toBe(true);
    for (let t = 0; t < 60 * 12; t++) act(w, id, at(19.5, 29), at(19.5, 20));
    expect(gate(w, 'door-trench').open).toBe(true);
  });

  it('trench: bullets hit the sandbags and fly over; walking through is safe enough', () => {
    let hurt = 0;
    let stopped = 0;
    let bags = 0;
    for (let k = 0; k < 12; k++) {
      const w = camp();
      open(w, 'door-trench');
      run(w, k * 23);
      const y = 31.6 + (k % 6) * 0.15;
      const id = join(w, 'infantry', at(22.5, y));
      for (let t = 0; t < 60 * 15 && getSoldier(w, id)!.x < 43.5 * T; t++) {
        const s = getSoldier(w, id)!;
        const events = run(w, 1, {
          [id]: input(s, { x: 44 * T, y: s.y }, at(50, y), {}),
        });
        for (const e of events) {
          if (e.kind !== 'bulletStopped') continue;
          stopped++;
          if (e.y > 30 * T && e.y < 34 * T) bags++;
        }
      }
      expect(getSoldier(w, id)!.alive).toBe(true);
      const hp = getSoldier(w, id)!.hp;
      if (hp === 100) continue;
      hurt++;
      // Out of the fight, you recover ([D131]).
      run(w, 60 * 12);
      expect(getSoldier(w, id)!.hp).toBeGreaterThan(Math.min(99, hp + 10));
    }
    expect(hurt).toBeGreaterThanOrEqual(1);
    expect(stopped).toBeGreaterThan(12 * 50); // a storm of them
    expect(bags / stopped).toBeGreaterThan(0.5);
  }, 30_000);

  it('trench: hanging about in there costs more than a hit or so', () => {
    // How much depends on where.
    let toll = 0;
    const spots = [27, 29, 31, 33, 35, 37, 39];
    for (const [k, x] of spots.entries()) {
      const w = camp();
      run(w, k * 23);
      const id = join(w, 'infantry', at(x, 31.5 + (k % 5) * 0.25));
      for (const e of run(w, 60 * 15))
        if (e.kind === 'damaged' && e.target === id) toll += e.amount;
    }
    expect(toll / spots.length).toBeGreaterThan(12);
  }, 30_000);

  /**
   * The hallway: everyone in `team` walks up it ([class, seconds to wait first, tiles to the side]);
   * a rifleman stops in throwing range and throws. Is it cleared?
   */
  function hallway(team: [ClassId, number, number][], k: number): boolean {
    const w = camp();
    open(w, 'door-hall');
    run(w, k * 17);
    const ids = team.map(([c, , dx], i) => join(w, c, at(53.9 + dx, 24.5 + i * 0.9)));
    let held = 0;
    const guns = () => left(w, 'hall-1') + left(w, 'hall-2');
    const bags = at(53.9, 9.8);
    for (let t = 0; t < 60 * 20 && guns() > 0; t++) {
      const inputs: Record<string, SoldierInput> = {};
      for (const [i, id] of ids.entries()) {
        const s = getSoldier(w, id)!;
        if (!s.alive) continue;
        const [cls, wait] = team[i]!;
        const near = Math.hypot(bags.x - s.x, bags.y - s.y) < (cls === 'infantry' ? 490 : 180);
        const to = near || t < wait * 60 ? s : { x: s.x, y: s.y - 100 };
        // Holds the throw for half a second, lets go, and again once there's another grenade.
        const throwing = cls === 'infantry' && near;
        if (throwing) held++;
        const frag = throwing && held % 60 < 30;
        inputs[id] = input(s, to, bags, { frag, fire: !throwing && t % 12 < 4, autoStance: false });
      }
      if (!Object.keys(inputs).length) return false;
      run(w, 1, inputs);
    }
    run(w, 30);
    expect(gate(w, 'door-field').open).toBe(guns() === 0);
    if (guns() > 0) return false;
    // Whoever's left walks on through the west door, fire or no fire.
    const last = ids.find((id) => getSoldier(w, id)!.alive);
    if (last) expect(go(w, last, at(39.5, 11))).toBe(true);
    return true;
  }
  const wins = (team: [ClassId, number, number][]) =>
    [0, 1, 2, 3, 4, 5].filter((k) => hallway(team, k)).length;

  it('hallway: a rifleman alone is shot down; behind a shield his grenade clears it', () => {
    expect(wins([['infantry', 0, 0]])).toBeLessThanOrEqual(3); // and he knows where to throw
    expect(wins([['support', 0, 0]])).toBe(0);
    expect(
      wins([
        ['support', 0, 0],
        ['infantry', 1, 0],
      ]),
    ).toBeGreaterThanOrEqual(5);
  }, 30_000);

  it('hallway: nobody can shoot you where you come back in', () => {
    const w = camp();
    open(w, 'door-hall');
    const flag = BOOT_CAMP.capturePoints!.find((c) => c.id === 'flag-yard-2')!.position;
    const id = join(w, 'infantry', flag);
    run(w, 60 * 10);
    expect(getSoldier(w, id)!.hp).toBe(100);
  });

  it('something big: all day with bullets, a few rockets for Demolitions, then the last flag', () => {
    const wreck = (c: ClassId) => {
      const w = camp();
      const id = join(w, c, at(13.6, 15.5));
      const took = shoot(
        w,
        id,
        () => spot('bunker'),
        () => target(w, 'bunker').destroyed,
        25,
      );
      run(w, 60);
      return { w, id, took };
    };
    expect(wreck('infantry').took).toBeNull();
    const { w, id, took } = wreck('demolitions');
    expect(took).not.toBeNull();
    expect(getSoldier(w, id)!.hp).toBe(100);
    expect(gate(w, 'door-end').open).toBe(true);
    const end = at(2.2, 10);
    expect(go(w, id, end)).toBe(true);
  });

  it('the house in the bushes: fire spreads and flushes them out into the machine gun', () => {
    for (const y of [10, 12]) {
      const w = camp();
      const heavy = join(w, 'heavy', at(28.3, y));
      let peak = 0;
      let t = 0;
      for (; t < 60 * 45 && left(w, 'house') > 0 && getSoldier(w, heavy)!.alive; t++) {
        const s = getSoldier(w, heavy)!;
        const seen = squad(w, 'house').find((e) => e.alive && hasLineOfSight(w, s, e, 'player'));
        // Settled at the bags: one Molotov into the bushes by the door, then the trigger.
        const toss = t > 40 && t < 100;
        act(w, heavy, s, seen ?? at(22.4, 10.2), { molotov: toss, fire: t > 110 && !!seen });
        peak = Math.max(peak, Object.keys(w.state.fire?.cells ?? {}).length);
      }
      expect(left(w, 'house')).toBe(0);
      expect(getSoldier(w, heavy)!.hp).toBeGreaterThan(50);
      expect(peak).toBeGreaterThan(20); // far more than the spot it broke on
    }
  });
});
