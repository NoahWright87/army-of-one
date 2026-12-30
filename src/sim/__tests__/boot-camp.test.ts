/**
 * Boot camp, the new basic training ([D269]). The layout is the owner's, and how hard its fights
 * are is for people to judge, not bots. These only check that the machinery works: the way through
 * exists, each door opens when it should, and each lesson can be done.
 */
import { describe, expect, it } from 'vitest';
import { TRAINING_TUNING } from '../../content/difficulty';
import { kitId, startLoadout } from '../../content/loadouts';
import { BOOT_CAMP } from '../../content/scenarios';
import type { ClassId } from '../../contracts/mission';
import { damageSoldier } from '../combat/damage';
import { hasLineOfSight } from '../combat/shots';
import { carriesGear } from '../combat/weapons';
import type { SoldierInput } from '../entities/soldier';
import { getSoldier, type World } from '../sim';
import { heightShare, terrainClear } from '../world/elevation';
import { validateMap } from '../world/map';
import { findPath } from '../world/nav';
import { run, soldierAt, world } from './helpers';

const T = 64;
type P = { x: number; y: number };
const at = (x: number, y: number): P => ({ x: x * T, y: y * T });
const camp = () => world(BOOT_CAMP, TRAINING_TUNING);
const join = (w: World, c: ClassId, p: P) =>
  soldierAt(w, p, { roleId: kitId(startLoadout(c)), team: 'player' });
const gate = (w: World, id: string) => w.state.gates.find((g) => g.id === id)!;
const target = (w: World, id: string) => w.state.objectives.find((o) => o.id === id)!;
const spot = (id: string) => BOOT_CAMP.objectives!.find((o) => o.id === id)!.position;
const flag = (id: string) => BOOT_CAMP.capturePoints!.find((c) => c.id === id)!.position;
const foes = (w: World) => w.state.soldiers.filter((s) => s.team === 'enemy' && s.alive);
const squad = (w: World, id: string) => foes(w).filter((s) => s.spawnPointId === `sq-${id}`);
/** Nobody home: this is about the doors, not the fights. */
const clear = (w: World) => {
  for (const s of foes(w)) damageSoldier(w, s, 1e6, 'test', 'rifle');
};
/** Takes a flag by standing on it. */
const take = (w: World, id: string, name: string) => {
  expect(go(w, id, flag(name)), name).toBe(true);
  run(w, 60 * 12);
  expect(w.state.capturePoints.find((c) => c.id === name)!.stage, name).toBe('ours');
};
const pull = (w: World, id: string, lever: string, from: P) => {
  expect(go(w, id, from), lever).toBe(true);
  const { position } = BOOT_CAMP.levers!.find((l) => l.id === lever)!;
  act(w, id, position, position, { interact: true });
  run(w, 30);
};
/** The north's soldiers come when the last flag before it is taken. */
const NORTH = BOOT_CAMP.squads!.filter((s) => s.reserve).map((s) => s.id.slice(3));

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

/** Over a ladder, from one end to the other. */
function climb(w: World, id: string, ladder: string, from: 'top' | 'bottom'): void {
  const l = BOOT_CAMP.ladders!.find((x) => x.id === ladder)!;
  const [a, b] = from === 'bottom' ? [l.bottom, l.top] : [l.top, l.bottom];
  for (let t = 0; t < 60 * 4; t++) {
    const s = getSoldier(w, id)!;
    if (!s.ladderClimb && Math.hypot(s.x - a.x, s.y - a.y) < 6) break;
    act(w, id, a, b);
  }
  const past = { x: b.x + Math.sign(b.x - a.x) * 30, y: b.y };
  for (let t = 0; t < 60 * 6; t++) {
    const s = getSoldier(w, id)!;
    if (!s.ladderClimb && Math.hypot(s.x - b.x, s.y - b.y) < 20) return;
    act(w, id, past, past);
  }
  throw new Error(`stuck on ${ladder}`);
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

  it('can be walked from the first door to the last flag, each door opening in its turn', () => {
    const w = camp();
    const id = join(w, 'infantry', at(81, 38.5));
    expect(findPath(w, getSoldier(w, id)!, at(65, 39)) ?? []).toEqual([]);
    pull(w, id, 'lever-2', at(73.5, 38));
    // The barrels: from the far side of the pocket, then through once the fire is out.
    expect(go(w, id, at(65.5, 39))).toBe(true);
    for (let t = 0; t < 600 && !w.state.coverDestroyed?.includes('cover-2'); t++)
      act(w, id, getSoldier(w, id)!, at(60.4, 39), { fire: t % 6 < 4 });
    run(w, 60 * 25);
    expect(getSoldier(w, id)!.hp).toBe(100);
    expect(go(w, id, at(47.6, 40.8))).toBe(true);
    climb(w, id, 'ladder-1', 'bottom');
    climb(w, id, 'ladder-3', 'top');
    climb(w, id, 'ladder-2', 'bottom');
    expect(gate(w, 'gate-2').open).toBe(false);
    take(w, id, 'capture-1');
    expect(gate(w, 'gate-2').open).toBe(true);
    expect(go(w, id, at(16, 39))).toBe(true);
    const targets = w.state.objectives.filter((o) => o.id.startsWith('target-'));
    for (const o of targets) {
      expect(gate(w, 'gate-4').open).toBe(false);
      o.destroyed = true;
      run(w, 30);
    }
    expect(gate(w, 'gate-4').open).toBe(true);
    take(w, id, 'capture-2');
    clear(w);
    run(w, 90);
    pull(w, id, 'lever-1', at(7.5, 29.9));
    expect(go(w, id, at(23, 23))).toBe(true);
    take(w, id, 'flag-yard');
    pull(w, id, 'lever-3', at(43.7, 33.3));
    expect(gate(w, 'gate-6').open).toBe(true);
    take(w, id, 'capture-3');
    target(w, 'bunker').destroyed = true;
    run(w, 2);
    expect(foes(w)).toEqual([]);
    take(w, id, 'flag-yard-2');
    for (const q of NORTH) expect(squad(w, q).length, q).toBeGreaterThan(0);
    clear(w);
    pull(w, id, 'lever-4', at(82.5, 30));
    // Into each building and each pillbox, by the back.
    for (const p of [at(80.5, 18.5), at(57, 25), at(60, 10.6), at(77, 5), at(9.5, 10.5)])
      expect(go(w, id, p, { sprint: true }, 60), `${p.x / T},${p.y / T}`).toBe(true);
    for (const f of ['flag-road-1', 'flag-road-2']) take(w, id, f);
    for (const f of ['flag-final', 'flag-final-2', 'flag-final-3']) {
      expect(!!w.state.missionComplete).toBe(false);
      take(w, id, f);
    }
    expect(w.state.missionComplete).toBeTruthy();
  }, 60_000);

  it.each([
    ['gate-5', ['cqc-1', 'cqc-2', 'cqc-3', 'cqc-4']],
    ['door-trench', ['mg-1', 'mg-2', 'mg-3', 'mg-4']],
  ])('%s opens once the last of its soldiers is dead', (door, squads) => {
    const w = camp();
    const men = squads.flatMap((q) => squad(w, q));
    expect(men.length).toBeGreaterThan(0);
    for (const s of men) {
      run(w, 5);
      expect(gate(w, door).open).toBe(false);
      damageSoldier(w, s, 1e6, 'test', 'rifle');
    }
    run(w, 90);
    expect(gate(w, door).open).toBe(true);
  });

  it('nobody in the house or behind the side door carries a grenade', () => {
    const w = camp();
    w.tuning.ai.gear.riflemanFragShare = 1;
    const armed = (q: string) => squad(w, q).filter((s) => carriesGear(w, s, 'frag'));
    for (const q of ['cqc-1', 'cqc-2', 'cqc-3', 'cqc-4', 'mg-1', 'mg-2', 'mg-3', 'mg-4']) {
      expect(squad(w, q).length, q).toBeGreaterThan(0);
      expect(armed(q), q).toEqual([]);
    }
  });

  it('the bush by the slit hides you, and the silenced pistol drops a guard without a fuss', () => {
    const w = camp();
    const id = join(w, 'recon', at(15, 29.3));
    const manual = { autoWeapon: false, autoStance: false, autoReload: false };
    const me = getSoldier(w, id)!;
    const look = at(15, 20);
    const shots = (events: ReturnType<typeof run>) =>
      events.filter((e) => e.kind === 'shotFired' && e.by !== id);
    expect(shots(run(w, 60 * 45, { [id]: input(me, me, look, manual) }))).toEqual([]);
    run(w, 1, { [id]: input(me, me, look, { ...manual, swap: true }) });
    run(w, 60, { [id]: input(me, me, look, manual) });
    // One guard, right there in the gap, looking the other way.
    const [guard] = squad(w, 'cqc-2');
    Object.assign(guard!, { x: 15 * T, y: 26 * T, aim: -Math.PI / 2 });
    const heard = [];
    for (let t = 0; t < 120 && guard!.alive; t++)
      heard.push(...run(w, 1, { [id]: input(me, me, guard!, { ...manual, fire: t % 6 < 3 }) }));
    expect(guard!.alive).toBe(false);
    expect(heard.filter((e) => e.kind === 'shotFired' && e.by === id)).toHaveLength(2);
    expect(shots(heard)).toEqual([]);
  });

  it('a Recon echo still drops both guards when the next soldier comes in loud', () => {
    const manual = { autoWeapon: false, autoStance: false, autoReload: false };
    const guards = ['cqc-4', 'cqc-2'];
    const recorded: SoldierInput[] = [];
    const play = (loud: boolean) => {
      const w = camp();
      const id = join(w, 'recon', at(15, 29.3));
      const friend = loud ? join(w, 'support', at(24, 30.3)) : null;
      const deaths: string[] = [];
      for (let t = 0; t < 60 * 15; t++) {
        const me = getSoldier(w, id)!;
        if (!loud) {
          const mark = guards.flatMap((g) => squad(w, g))[0] ?? at(15, 20);
          const fire = t > 60 && t % 60 < 4;
          recorded.push(input(me, me, mark, { ...manual, swap: t === 5, fire }));
        }
        const inputs: Record<string, SoldierInput> = { [id]: recorded[t]! };
        if (friend) {
          const f = getSoldier(w, friend)!;
          const run = { sprint: t < 200, fire: t > 120 && t % 40 < 4 };
          inputs[friend] = input(f, at(10, 30.3), at(10, 20), { ...manual, ...run });
        }
        for (const e of run(w, 1, inputs))
          if (e.kind === 'soldierDied') deaths.push(`${t} ${e.id}`);
      }
      expect(guards.flatMap((g) => squad(w, g))).toEqual([]);
      return deaths;
    };
    expect(play(false)).toEqual(play(true));
  });

  it('the window inside the door looks down the hall at the last guard', () => {
    const w = camp();
    const id = join(w, 'recon', at(7.6, 27.5));
    const [guard] = squad(w, 'cqc-3');
    expect(hasLineOfSight(w, getSoldier(w, id)!, guard!, 'player')).toBe(true);
  });

  it('the machine guns rake the trench: safe-ish in it, deadly out of it', () => {
    const stand = (y: number) => {
      const w = camp();
      const id = join(w, 'infantry', at(34, y));
      const me = getSoldier(w, id)!;
      const firing = new Set<string>();
      for (const e of run(w, 60 * 6, { [id]: input(me, me, at(34, 33)) }))
        if (e.kind === 'shotFired' && e.weapon === 'mg')
          firing.add(getSoldier(w, e.by)!.spawnPointId!);
      return { alive: getSoldier(w, id)!.alive, guns: firing.size };
    };
    expect(stand(23)).toEqual({ alive: true, guns: 4 });
    expect(stand(26.8).alive).toBe(false);
  });

  it('a grenade thrown at a target behind the barriers goes over them and lands on it', () => {
    for (const name of ['target-1', 'target-2', 'target-3', 'target-4'])
      for (const from of [at(6.6, 39), at(8.4, 38.5), at(8.4, 40.5), at(10, 39.5)]) {
        const w = camp();
        const id = join(w, 'infantry', from);
        const events = [];
        for (let t = 0; t < 180; t++) {
          const s = getSoldier(w, id)!;
          events.push(...run(w, 1, { [id]: input(s, s, spot(name), { frag: t < 20 }) }));
        }
        expect(events.filter((e) => e.kind === 'grenadeThrown').length).toBe(1);
        expect(events.filter((e) => e.kind === 'grenadeBounced')).toEqual([]);
        expect(target(w, name).destroyed, name).toBe(true);
      }
  });

  it('one grenade and one Molotov, the kit you start with, clear the targets behind the barrier', () => {
    const w = camp();
    const id = join(w, 'infantry', at(8.4, 39));
    const toss = (name: string, more: Partial<SoldierInput>, seconds: number) => {
      const s = getSoldier(w, id)!;
      run(w, 20, { [id]: input(s, s, spot(name), more) });
      run(w, seconds * 60);
    };
    toss('target-4', { frag: true }, 3);
    toss('target-1', { molotov: true }, 6);
    for (const n of [1, 2, 3, 4]) expect(target(w, `target-${n}`).destroyed, `${n}`).toBe(true);
  });

  it('crosses the river with rough steering: only west and north, never lined up', () => {
    for (const y of [40, 40.4, 41.2, 41.6]) {
      const w = camp();
      const id = join(w, 'infantry', at(48.5, y));
      const hold = (x: number, dy: number, seconds: number) =>
        run(w, seconds * 60, {
          [id]: { move: { x, y: dy }, aim: 0, fire: false, interact: false },
        });
      hold(-1, 0, 3);
      hold(0, -1, 0.6);
      hold(-1, 0, 4);
      hold(0, -1, 0.6);
      hold(-1, 0, 3);
      expect(getSoldier(w, id)!.x / T, `from y ${y}`).toBeLessThan(43);
    }
  });

  it('the far target is out of a rifle’s reach, and in a scope’s', () => {
    const hit = (c: ClassId) => {
      const w = camp();
      const id = join(w, c, at(2.5, 38));
      for (let t = 0; t < 60 * 10; t++)
        act(w, id, getSoldier(w, id)!, spot('target-5'), { fire: t % 60 < 20, autoStance: true });
      return target(w, 'target-5').hp;
    };
    const full = target(camp(), 'target-5').hp;
    expect(hit('infantry')).toBe(full);
    expect(hit('recon')).toBeLessThan(full);
  });

  it('two shots from the edge of the perch drop the far target', () => {
    const w = camp();
    const id = join(w, 'recon', at(2.5, 37.45));
    let shots = 0;
    for (let t = 0; t < 60 * 10 && !target(w, 'target-5').destroyed; t++) {
      const s = getSoldier(w, id)!;
      const more = { fire: t > 90 && t % 60 < 4, autoStance: true };
      for (const e of run(w, 1, { [id]: input(s, s, spot('target-5'), more) }))
        if (e.kind === 'shotFired') shots++;
    }
    expect(target(w, 'target-5').destroyed).toBe(true);
    expect(shots).toBe(2);
  });

  it('the hill and the ridge up north can be walked up by anyone, and the ditch walked through', () => {
    for (const c of ['recon', 'heavy'] as const)
      for (const [from, to, high] of [
        [at(84, 21), at(78, 3), 1], // the hill in the corner
        [at(27, 11.5), at(23, 1), 0.6], // the ridge in front of the camp
        [at(27.4, 11), at(13, 6), 0], // the gap through it
        [at(48, 18.5), at(24, 18.5), 0], // the ditch by the road
      ] as const) {
        const w = camp();
        clear(w);
        const id = join(w, c, from);
        expect(go(w, id, to), `${c} to ${to.x / T},${to.y / T}`).toBe(true);
        const up = heightShare(w.map, w.tuning.elevation, getSoldier(w, id)!);
        expect(up).toBeGreaterThanOrEqual(high);
      }
  });

  it('the ridge hides the camp and the ditch hides you; the hill looks down on the road', () => {
    const clearOver = (a: P, b: P) => terrainClear(BOOT_CAMP, camp().tuning.elevation, a, b);
    expect(clearOver(at(28, 2), at(15, 2))).toBe(false);
    expect(clearOver(at(22.5, 1.5), at(15.5, 2))).toBe(true);
    expect(clearOver(at(28, 6), at(15, 6))).toBe(true); // through the gap
    expect(clearOver(at(31, 14.5), at(31, 18.7))).toBe(false);
    expect(clearOver(at(42, 14.5), at(32, 18.7))).toBe(false);
    expect(clearOver(at(76.5, 4), at(60, 15))).toBe(true);
  });

  it('nothing that drives has to climb: the roads are level', () => {
    const { rows } = BOOT_CAMP.heights!;
    for (const r of [14, 15, 16]) expect(rows[r]).toMatch(/^\.+$/);
    for (const r of rows) expect(r.slice(45, 48) + r.slice(70, 73)).toBe('......');
  });

  it('the trucks drive their rounds, on the road', () => {
    const w = camp();
    const id = join(w, 'infantry', at(26, 1));
    clear(w);
    w.state.capturePoints.find((c) => c.id === 'flag-yard-2')!.stage = 'ours';
    run(w, 2);
    const trucks = foes(w).filter((s) => s.drive);
    for (const s of foes(w)) if (!s.drive) damageSoldier(w, s, 1e6, 'test', 'rifle');
    expect(trucks.length).toBe(2);
    const seen = trucks.map(() => ({ x0: Infinity, x1: -Infinity }));
    for (let t = 0; t < 60 * 60; t++) {
      Object.assign(getSoldier(w, id)!, { ...at(26, 1), hp: 100 });
      run(w, 1);
      trucks.forEach((s, i) => {
        seen[i]!.x0 = Math.min(seen[i]!.x0, s.x / T);
        seen[i]!.x1 = Math.max(seen[i]!.x1, s.x / T);
        const lot = s.x > 49 * T && s.x < 69 * T && s.y > 4 * T && s.y < 13 * T;
        expect(lot, 'on the lawn').toBe(false);
      });
    }
    for (const r of seen) expect(r.x1 - r.x0).toBeGreaterThan(8);
  }, 30_000);
});
