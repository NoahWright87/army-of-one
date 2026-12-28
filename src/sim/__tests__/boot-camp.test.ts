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
/** The camp was added west of the course: x counts from the range's west wall. */
const WEST = 26;
const X = (x: number) => (x + WEST) * T;
const at = (x: number, y: number): P => ({ x: X(x), y: y * T });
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

  it('flag, then a target only Recon can reach, from right by the flag, opens the trench', () => {
    const w = camp();
    open(w, 'door-yard');
    const id = join(w, 'infantry', at(13.5, 34));
    expect(go(w, id, at(19.5, 29))).toBe(true);
    for (let t = 0; t < 60 * 12; t++) act(w, id, at(19.5, 29), at(19.5, 20));
    expect(w.state.capturePoints.find((c) => c.id === 'flag-yard')!.stage).toBe('ours');
    expect(gate(w, 'door-trench').open).toBe(false);
    const snipe = (c: ClassId, from: P, seconds: number) => {
      const me = join(w, c, from);
      const down = () => target(w, 't-snipe').destroyed;
      return shoot(w, me, () => spot('t-snipe'), down, seconds);
    };
    // A rifle can't, from the window or from anywhere in the range.
    expect(snipe('infantry', at(15.7, 25), 15)).toBeNull();
    for (const x of [1, 7.5, 13.5]) expect(snipe('infantry', at(x, 31.3), 6)).toBeNull();
    const thrower = join(w, 'infantry', at(0.5, 31.3));
    for (let t = 0; t < 60 * 15; t++)
      act(w, thrower, getSoldier(w, thrower)!, spot('t-snipe'), { frag: t % 60 < 30 });
    expect(target(w, 't-snipe').hp).toBe(75);
    const took = snipe('recon', at(15.7, 25), 10);
    expect(took).not.toBeNull();
    run(w, 30);
    expect(gate(w, 'door-trench').open).toBe(true);
  }, 30_000);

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
      for (let t = 0; t < 60 * 15 && getSoldier(w, id)!.x < X(43.5); t++) {
        const s = getSoldier(w, id)!;
        const events = run(w, 1, {
          [id]: input(s, { x: X(44), y: s.y }, at(50, y), {}),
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
    expect(toll / spots.length).toBeGreaterThan(10);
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
    const leg = ids.map(() => 0);
    const guns = () => left(w, 'hall-1') + left(w, 'hall-2');
    const bags = at(53.9, 10);
    for (let t = 0; t < 60 * 25 && guns() > 0; t++) {
      const inputs: Record<string, SoldierInput> = {};
      for (const [i, id] of ids.entries()) {
        const s = getSoldier(w, id)!;
        if (!s.alive) continue;
        const [cls, wait, dx] = team[i]!;
        const reach = cls === 'infantry' ? 490 : cls === 'recon' ? 900 : 180;
        const near =
          Math.hypot(bags.x - s.x, bags.y - s.y) < reach &&
          (leg[i]! >= 4 || hasLineOfSight(w, s, bags, 'player'));
        // Round the dogleg, then up the hallway.
        const way = [at(53, 20.8), at(53.1, 19), at(55, 18.9), at(55, 17.3), at(53.9 + dx, 15)];
        while (leg[i]! < 5 && Math.hypot(way[leg[i]!]!.x - s.x, way[leg[i]!]!.y - s.y) < 14)
          leg[i]!++;
        const to = near || t < wait * 60 ? s : (way[leg[i]!] ?? { x: s.x, y: s.y - 100 });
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
    // Whoever's left walks on through the west door.
    const last = ids.find((id) => getSoldier(w, id)!.alive);
    if (last) expect(go(w, last, at(39.5, 11))).toBe(true);
    return true;
  }
  const wins = (team: [ClassId, number, number][]) =>
    [0, 1, 2, 3, 4, 5].filter((k) => hallway(team, k)).length;

  it('trench: walled in by sandbags, you climb out at the east end by pushing on', () => {
    const w = camp();
    const id = join(w, 'infantry', at(39, 32));
    let ticks = 0;
    while (getSoldier(w, id)!.x < X(42) && ticks++ < 60 * 8) {
      const s = getSoldier(w, id)!;
      act(w, id, { x: s.x + 100, y: s.y }, at(50, 32));
    }
    expect(getSoldier(w, id)!.x).toBeGreaterThanOrEqual(X(42));
  });

  it('hallway: a rifleman alone is shot down; two shields and two grenades clear it', () => {
    expect(wins([['infantry', 0, 0]])).toBeLessThanOrEqual(1);
    expect(wins([['support', 0, 0]])).toBe(0);
    // Nor does a long rifle: you only see them once they can shoot you.
    expect(wins([['recon', 0, 0]])).toBeLessThanOrEqual(1);
    expect(
      wins([
        ['support', 0, -0.6],
        ['support', 0.5, 0.6],
        ['infantry', 1, 0],
        ['infantry', 1.5, 0.3],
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

  it('something big: all day with bullets, a few rockets for Demolitions, then the switch', () => {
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
    // Behind it: the switch, and past that the camp.
    expect(gate(w, 'door-end').open).toBe(false);
    const lever = BOOT_CAMP.levers!.find((l) => l.targetId === 'door-end')!.position;
    expect(go(w, id, { x: lever.x, y: lever.y - 40 })).toBe(true);
    act(w, id, lever, lever, { interact: true });
    run(w, 30);
    expect(gate(w, 'door-end').open).toBe(true);
    expect(go(w, id, at(3.4, 10), {}, 8)).toBe(true);
  });

  it('the house in the bushes: fire spreads and flushes them out into the machine gun', () => {
    for (const y of [9.4, 10, 10.4, 11.5, 12.6]) {
      const w = camp();
      const heavy = join(w, 'heavy', at(27.3, y));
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

  /**
   * The camp, nobody holding your hand: `team` comes in one after the other through the door, each
   * shooting at whoever they see and otherwise walking on. Who's left of the camp?
   */
  function campFight(team: ClassId[], k: number): number {
    const w = camp();
    open(w, 'door-end');
    run(w, k * 31);
    const ids = team.map((c, i) => join(w, c, at(3.4, 8.8 + (i % 3) * 1.1)));
    const squads = ['camp-gun', 'camp-brush', 'camp-men'];
    const foes = () => squads.flatMap((q) => squad(w, q)).filter((s) => s.alive);
    for (let t = 0; t < 60 * 90 && foes().length; t++) {
      const inputs: Record<string, SoldierInput> = {};
      for (const [i, id] of ids.entries()) {
        const s = getSoldier(w, id)!;
        if (!s.alive || t < i * 90) continue;
        const near = (a: P, b: P) =>
          Math.hypot(a.x - s.x, a.y - s.y) - Math.hypot(b.x - s.x, b.y - s.y);
        const all = foes().sort(near);
        const seen = all.find((e) => hasLineOfSight(w, s, e, 'player'));
        const close = seen && Math.hypot(seen.x - s.x, seen.y - s.y) < (REACH[team[i]!] ?? 480);
        const path = t % 30 === i % 30 && all[0] ? findPath(w, s, all[0]) : null;
        if (path) paths.set(id, path);
        const next = paths.get(id)?.find((p) => Math.hypot(p.x - s.x, p.y - s.y) > 20);
        const aim = seen ?? next ?? s;
        inputs[id] = input(s, close || !next ? s : next, aim, { fire: !!close && t % 8 < 4 });
      }
      if (!Object.keys(inputs).length && t > team.length * 90) break;
      run(w, 1, inputs);
    }
    run(w, 90);
    expect(gate(w, 'door-camp').open).toBe(foes().length === 0);
    return foes().length;
  }
  const paths = new Map<string, P[]>();
  const REACH: Partial<Record<ClassId, number>> = { support: 250, recon: 880, demolitions: 640 };

  it('the camp: too much for one, not for a squad of everything you learned', () => {
    const fight = (team: ClassId[], n = 3) =>
      Array.from({ length: n }, (_, k) => campFight(team, k));
    expect(Math.min(...fight(['infantry']), ...fight(['recon']))).toBeGreaterThan(0);
    const nine: ClassId[] = [
      ...(['infantry', 'infantry', 'recon', 'support', 'heavy'] as const),
      ...(['infantry', 'demolitions', 'recon', 'infantry'] as const),
    ];
    // Bots walk in one by one, so now and then a run goes wrong: not more than one in six.
    const left = fight(nine, 6);
    expect(left.filter((n) => n === 0).length, `left standing: ${left}`).toBeGreaterThanOrEqual(5);
  }, 90_000);
});
