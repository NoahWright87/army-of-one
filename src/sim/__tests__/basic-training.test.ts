/**
 * (PHASE18) Basic training is "on rails" ([D155]): a player who just does the obvious thing (what
 * the chevrons point at, what the Sarge yells) gets the outcome the station is built to teach.
 * These tests play that naive player headless, station by station.
 */
import { describe, expect, it } from 'vitest';
import {
  BASIC_TRAINING,
  BT,
  BT_CHUTE_DELAY_S,
  BT_MINES,
  BT_MINEFIELD,
  BT_R7_GUNS,
  BT_MG_SQUAD,
  BT_TARGETS_A,
  BT_TARGETS_B,
  btRoomAt,
} from '../../content/maps/basic-training';
import { secondsToTicks } from '../core/time';
import { gunRange, mountBonus } from '../combat/guns';
import { soldierVisibility, trenchAt } from '../world/concealment';
import type { SoldierInput } from '../entities/soldier';
import { getSoldier, type World } from '../sim';
import type { RoleId } from '../../contracts/mission';
import { validateMap } from '../world/map';
import { findPath, isSegmentWalkable } from '../world/nav';
import { idle, run, soldierAt, world } from './helpers';

type P = { x: number; y: number };
// Real stats ([D157]): basic training is level design, not special rules.
const bt = () => world(BASIC_TRAINING);
const gateOpen = (w: World, id: string) => w.state.gates.find((g) => g.id === id)!.open;
const enemiesOf = (w: World, ...squads: string[]) =>
  w.state.soldiers.filter((s) => s.team === 'enemy' && squads.includes(s.spawnPointId));
const alive = (w: World, id: string) => getSoldier(w, id)!.alive;
const r3Mines = (w: World) => w.state.mines.filter((m) => BT_MINES.includes(m.id));

/** Toward `to` (sprinting or not), aiming at `aim` (default: where it's going). */
function toward(from: P, to: P, opts: { sprint?: boolean; aim?: P; fire?: boolean } = {}) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const d = Math.hypot(dx, dy);
  const look = opts.aim ?? to;
  const input: SoldierInput = {
    move: d < 4 ? { x: 0, y: 0 } : { x: dx / d, y: dy / d },
    aim: Math.atan2(look.y - from.y, look.x - from.x),
    aimDistance: Math.hypot(look.x - from.x, look.y - from.y),
    fire: !!opts.fire,
    interact: false,
    ...(opts.sprint ? { sprint: true } : {}),
  };
  return input;
}

/** Walks a path of waypoints; returns ticks used, or -1 if it died. */
function walkPath(w: World, id: string, path: P[], opts: { sprint?: boolean } = {}, max = 60 * 30) {
  let i = 0;
  for (let t = 0; t < max; t++) {
    const s = getSoldier(w, id)!;
    if (!s.alive) return -1;
    while (i < path.length && Math.hypot(path[i]!.x - s.x, path[i]!.y - s.y) < 14) i++;
    if (i >= path.length) return t;
    run(w, 1, { [id]: toward(s, path[i]!, opts) });
  }
  return max;
}

/** Fires at `at` (tap-tap, like a player clicking) until `done`. */
function shootAt(w: World, id: string, at: () => P, done: () => boolean, max = 60 * 10) {
  for (let i = 0; i < max && !done() && alive(w, id); i++) {
    const s = getSoldier(w, id)!;
    run(w, 1, { [id]: { ...toward(s, s, { aim: at() }), fire: i % 6 < 4 } });
  }
}

/**
 * (PHASE24) Goes after `foe` the obvious way: walks the path toward it (closer than `stopAt`
 * it stands), aims at it and taps fire, until one of them falls or `max` ticks pass.
 */
function hunt(w: World, id: string, foe: P & { alive: boolean }, stopAt = 160, max = 60 * 20) {
  let path: P[] = [];
  for (let i = 0; i < max && foe.alive && alive(w, id); i++) {
    const s = getSoldier(w, id)!;
    if (i % 30 === 0) path = findPath(w, s, foe) ?? [];
    while (path.length > 1 && Math.hypot(path[0]!.x - s.x, path[0]!.y - s.y) < 14) path.shift();
    const near = Math.hypot(foe.x - s.x, foe.y - s.y) < stopAt;
    const to = near || !path.length ? s : path[0]!;
    run(w, 1, { [id]: { ...toward(s, to, { aim: foe }), fire: i % 6 < 4 } });
  }
}

/** Takes a flag: stands on it until it's ours. */
function capture(w: World, id: string, cp: string) {
  const def = w.map.capturePoints!.find((c) => c.id === cp)!;
  walkPath(w, id, [def.position]);
  for (let i = 0; i < 60 * 10; i++) {
    if (w.state.capturePoints.find((c) => c.id === cp)!.stage === 'ours') return;
    run(w, 1, { [id]: idle() });
  }
}

const spawnAt = (w: World, sp: string, roleId: RoleId = 'rifleman') => {
  const p = w.map.spawnPoints.find((s) => s.id === sp)!;
  return soldierAt(w, p.position, { roleId, facing: -Math.PI / 2 });
};

describe('basic training (PHASE18): on rails', () => {
  it('is a valid map', () => {
    expect(() => validateMap(BASIC_TRAINING)).not.toThrow();
  });

  it('the minefield counts as the chute, even its rows past the exit (for the mine hints)', () => {
    for (const m of BT_MINEFIELD) expect(btRoomAt(m.position.x, m.position.y)).toBe('r3');
    expect(btRoomAt(720, 1990)).toBe('r4'); // round the baffle: Bravo
  });

  it('R1: nothing is in your face when a door opens: targets sit far from the doors', () => {
    const w = bt();
    const pos = (id: string) => w.map.objectives!.find((o) => o.id === id)!.position;
    const near = (a: P, b: P) => Math.hypot(a.x - b.x, a.y - b.y);
    // The field's targets are well past the first doorway (and out of an auto-aim's reach).
    for (const t of BT_TARGETS_A) expect(near(pos(t), { x: 600, y: 5680 })).toBeGreaterThan(650);
    // The lane's targets are well away from where you come in…
    for (const t of BT_TARGETS_B) expect(near(pos(t), { x: 2040, y: 4980 })).toBeGreaterThan(250);
    // …the mid-range ones are well out, and the far ones are far past the rifle's reach (520).
    for (const t of BT_TARGETS_B.slice(0, 3)) {
      expect(near(pos(t), { x: 1935, y: pos(t).y })).toBeGreaterThan(430);
    }
    for (const t of BT_TARGETS_B.slice(3)) {
      expect(near(pos(t), { x: 1935, y: pos(t).y })).toBeGreaterThan(780);
    }
    // The machine guns are well away from the door you walk in by.
    for (const g of enemiesOf(w, BT_MG_SQUAD)) {
      expect(near(g, { x: 2040, y: 4080 })).toBeGreaterThan(500);
    }
  });

  it('R1: shooting the open field’s seven targets opens the first door', () => {
    const w = bt();
    const me = soldierAt(w, { x: 900, y: 5400 });
    const defs = w.map.objectives!;
    for (const t of BT_TARGETS_A) {
      const i = defs.findIndex((o) => o.id === t);
      // Walks up to each one (they're spread over a big field) and shoots it.
      getSoldier(w, me)!.x = defs[i]!.position.x - 250;
      getSoldier(w, me)!.y = defs[i]!.position.y;
      shootAt(
        w,
        me,
        () => defs[i]!.position,
        () => w.state.objectives[i]!.destroyed,
      );
    }
    run(w, 1);
    expect(BT_TARGETS_A.length).toBe(7);
    expect(gateOpen(w, 'bt-g1a')).toBe(true);
    expect(gateOpen(w, 'bt-g1b')).toBe(false); // the lane's door waits for the lane
    expect(w.state.missionComplete).toBeNull(); // practice targets don't win
  });

  it('R1B: held fire at the far targets mostly misses standing, and stays tight braced on the bags', () => {
    /** Seconds of held fire to bring down the far target b7 from the bags. */
    const ttk = (braced: boolean) => {
      const w = bt();
      const defs = w.map.objectives!;
      const far = defs.findIndex((o) => o.id === 'bt-b7');
      expect(defs[far]!.maxHp).toBe(150);
      const me = soldierAt(w, { x: 1936, y: 4610 });
      const aim = (fire: boolean, stance = false): SoldierInput => ({
        move: { x: 0, y: 0 },
        aim: Math.PI,
        aimDistance: 1936 - defs[far]!.position.x,
        fire,
        interact: false,
        autoStance: false, // a player chooses the stance (nothing happens by standing still)
        ...(stance ? { stance: true } : {}),
      });
      if (braced) {
        run(w, 1, { [me]: aim(false, true) }); // the stance button
        run(w, 90, { [me]: aim(false) }); // settling takes a moment
      }
      let t = 0;
      for (; t < 60 * 60 && !w.state.objectives[far]!.destroyed; t++) {
        run(w, 1, { [me]: aim(true) }); // holding the trigger, like auto-fire
      }
      return w.state.objectives[far]!.destroyed ? t / 60 : Infinity;
    };
    const standing = ttk(false);
    const braced = ttk(true);
    expect(braced).toBeLessThan(standing * 0.7); // bracing is clearly worth doing
    expect(standing).toBeGreaterThan(3); // ...and it isn't over in a heartbeat standing
  });

  it('R1B: from the bags, every target in the lane goes down and its door opens', () => {
    const w = bt();
    const me = soldierAt(w, { x: 1938, y: 4500 });
    const defs = w.map.objectives!;
    for (const t of BT_TARGETS_B) {
      const i = defs.findIndex((o) => o.id === t);
      getSoldier(w, me)!.x = 1938;
      getSoldier(w, me)!.y = Math.max(4100, Math.min(4940, defs[i]!.position.y));
      shootAt(
        w,
        me,
        () => defs[i]!.position,
        () => w.state.objectives[i]!.destroyed,
        60 * 30,
      );
    }
    run(w, 1);
    expect(gateOpen(w, 'bt-g1b')).toBe(true);
  });

  // Skipped (owner's call, issue #68): the MG crews now take the least exposed way ([D203]) and
  // outlast this scripted player (it dies with 3 of 5 left). The station needs a re-tune.
  it.skip('R1C: beside the concrete wall most guns go down; out on the path fewer do', () => {
    const guns = (w: World) => enemiesOf(w, BT_MG_SQUAD);
    /** Works along the wall from gun to gun, standing at `y`, firing at each until it falls. */
    const fight = (y: number, secs: number) => {
      const w = bt();
      const me = soldierAt(w, { x: 700, y });
      for (const g of guns(w)) {
        for (let t = 0; t < 60 * secs; t++) {
          const s = getSoldier(w, me)!;
          const tgt = getSoldier(w, g.id)!;
          if (!s.alive || !tgt.alive) break;
          getSoldier(w, me)!.x = tgt.x;
          getSoldier(w, me)!.y = y;
          run(w, 1, { [me]: { ...toward(s, s, { aim: tgt }), fire: t % 6 < 4 } });
        }
      }
      return { w, alive: guns(w).filter((g) => alive(w, g.id)).length, me: getSoldier(w, me)! };
    };
    // (PHASE24) No posts held: the crews leave the nest and come for you. Dying is fine (you
    // redeploy), but from beside the wall one soldier takes most of them down; on the path, fewer.
    const total = guns(bt()).length;
    const wall = fight(3872, 20); // next to the wall, in the bushes
    const path = fight(4040, 6); // out on the path: across the wall
    expect(total - wall.alive).toBeGreaterThanOrEqual(3);
    expect(total - wall.alive).toBeGreaterThan(total - path.alive);
  });

  it('R1B: the sandbag lane has no way round the bags', () => {
    const w = bt();
    const me = soldierAt(w, { x: 1990, y: 4500 });
    // Every row of the lane, north to south: walking west stops at the bags.
    for (const y of [4100, 4300, 4500, 4700, 4900]) {
      getSoldier(w, me)!.x = 1990;
      getSoldier(w, me)!.y = y;
      run(w, 90, { [me]: toward({ x: 1990, y }, { x: 1400, y }) });
      expect(getSoldier(w, me)!.x).toBeGreaterThan(1924);
    }
  });

  it("Sarge's stations are linked by real paths (he runs round walls like a soldier)", () => {
    const w = bt();
    for (const g of ['bt-g1a', 'bt-g1b', 'bt-g1']) {
      w.state.gates.find((x) => x.id === g)!.open = true; // the stalls are done by then
    }
    const stops: P[] = [
      { x: 600, y: 6040 }, // the start
      { x: 600, y: 5730 }, // the first door
      { x: 2040, y: 5010 }, // the field's east door
      { x: 1960, y: 4600 }, // the sandbags
      { x: 2040, y: 4110 }, // the lane's north door
      { x: 1800, y: 3890 }, // the live-fire path
      { x: 330, y: 3440 }, // the exit, far west
      { x: 930, y: 3030 }, // Alpha
      { x: 860, y: 2910 }, // the sprint gate (shut)
    ];
    for (let i = 1; i < stops.length; i++) {
      const path = findPath(w, stops[i - 1]!, stops[i]!);
      expect(path, `path to stop ${i}`).not.toBeNull();
      // Every leg is clear of walls and shut gates; the path isn't a straight line through them.
      for (let j = 1; j < path!.length; j++) {
        expect(isSegmentWalkable(w, path![j - 1]!, path![j]!)).toBe(true);
      }
    }
    // From the start he goes through the first doorway (x 520–680), not the wall beside it.
    const through = findPath(w, stops[0]!, stops[2]!)!;
    let crossedAt: number | null = null;
    for (let j = 1; j < through.length; j++) {
      const a = through[j - 1]!;
      const b = through[j]!;
      if (a.y >= 5670 && b.y <= 5670) crossedAt = a.x + ((b.x - a.x) * (a.y - 5670)) / (a.y - b.y);
    }
    expect(crossedAt).not.toBeNull();
    expect(crossedAt!).toBeGreaterThan(520);
    expect(crossedAt!).toBeLessThan(680);
  });

  it('R2: taking Alpha is safe from the MG; the chute gate opens a few seconds later', () => {
    const w = bt();
    const me = spawnAt(w, 'bt-start');
    getSoldier(w, me)!.y = BT.r2 + 200; // walked in from R1
    capture(w, me, 'bt-a');
    expect(getSoldier(w, me)!.hp).toBe(getSoldier(w, me)!.hp); // alive…
    expect(alive(w, me)).toBe(true);
    expect(getSoldier(w, me)!.hp).toBe(100); // …and never hit
    expect(gateOpen(w, 'bt-g2')).toBe(false);
    run(w, secondsToTicks(BT_CHUTE_DELAY_S) + 2, { [me]: idle() });
    expect(gateOpen(w, 'bt-g2')).toBe(true);
  });

  /** A world where Alpha is taken and the chute's gate is open; a soldier at the gate. */
  function atTheChute(roleId: RoleId = 'rifleman') {
    const w = bt();
    const me = spawnAt(w, 'bt-sp-a', roleId);
    capture(w, me, 'bt-a');
    walkPath(w, me, [{ x: 860, y: 2880 }]);
    for (let i = 0; i < 60 * 10 && !gateOpen(w, 'bt-g2'); i++) run(w, 1, { [me]: idle() });
    return { w, me };
  }
  // Up the chute, out through its exit, round the baffle: what a player heading for the flag does.
  const chute = [
    { x: 860, y: 2800 },
    { x: 860, y: 2060 },
    { x: 720, y: 1990 },
  ];

  it('R3: walking up the chute, you die (the MG or the mines)', () => {
    const { w, me } = atTheChute();
    expect(walkPath(w, me, chute)).toBe(-1);
  });

  it('R3: sprinting up the chute, the mines get you', () => {
    const { w, me } = atTheChute();
    expect(walkPath(w, me, chute, { sprint: true })).toBe(-1);
    expect(getSoldier(w, me)!.deathCause).toBe('mine');
  });

  it('R3: shoot the mines from the gate, then sprint: you make it', () => {
    const { w, me } = atTheChute();
    const mines = w.map.mines!;
    shootAt(
      w,
      me,
      () => mines.find((m) => m.id === BT_MINES[2])!.position,
      () => r3Mines(w).every((m) => m.state === 'detonated'),
    );
    expect(r3Mines(w).every((m) => m.state === 'detonated')).toBe(true);
    expect(w.state.smoke?.some((cloud) => cloud.id === BT_MINES[2])).toBe(true);
    run(w, 30, { [me]: idle() });
    const runner = getSoldier(w, me)!;
    let concealment = 1;
    for (let tick = 0; tick < 60 * 6 && runner.y > chute[1]!.y && runner.alive; tick++) {
      run(w, 1, { [me]: toward(runner, chute[1]!, { sprint: true }) });
      if (runner.sprinting) concealment = Math.min(concealment, soldierVisibility(w, runner));
      if (runner.y < chute[1]!.y + 5) break;
    }
    expect(concealment).toBeLessThan(1);
    expect(walkPath(w, me, [chute[2]!], { sprint: true })).toBeGreaterThan(0);
  });

  it('R3: the save: guy 2 from Alpha shoots the mines as the gate opens; guy 1 sprinting lives', () => {
    const w = bt();
    const one = spawnAt(w, 'bt-sp-a');
    capture(w, one, 'bt-a');
    // Guy 2 deploys at Alpha as it's taken (after his lead-in), walks to the gate, waits.
    run(w, secondsToTicks(w.tuning.spawn.leadInSeconds), { [one]: idle() });
    const two = spawnAt(w, 'bt-sp-a');
    const gate = { x: 860, y: 2880 };
    for (let i = 0; i < 60 * 10 && !gateOpen(w, 'bt-g2'); i++) {
      run(w, 1, {
        [two]: toward(getSoldier(w, two)!, gate),
        [one]: toward(getSoldier(w, one)!, { x: 860, y: 2900 }),
      });
    }
    expect(gateOpen(w, 'bt-g2')).toBe(true);
    // Gate opens: guy 1 sprints for it; guy 2 shoots the middle mine.
    const mine = w.map.mines!.find((m) => m.id === BT_MINES[2])!.position;
    let i = 0;
    for (; i < 60 * 6 && alive(w, one); i++) {
      const s1 = getSoldier(w, one)!;
      const s2 = getSoldier(w, two)!;
      const goal = chute.find((p) => p.y < s1.y - 10) ?? chute[1]!;
      run(w, 1, {
        [one]: toward(s1, goal, { sprint: true }),
        [two]: { ...toward(s2, s2, { aim: mine }), fire: i % 6 < 4 },
      });
      if (s1.y < BT.r3) break;
    }
    expect(alive(w, one)).toBe(true);
    expect(getSoldier(w, one)!.y).toBeLessThan(BT.r3 + 60);
  });

  it('R4: round the corridor corner, the shotgunner gets the jump on a rifleman', () => {
    const w = bt();
    const me = spawnAt(w, 'bt-sp-b');
    capture(w, me, 'bt-b');
    const sg = enemiesOf(w, 'bt-ambush')[0]!;
    expect(soldierVisibility(w, sg)).toBe(w.tuning.concealment.bush.visibility);
    const path = [
      { x: 970, y: 1760 },
      { x: 1100, y: 1760 },
      { x: 1320, y: 1800 },
      { x: 1320, y: 2000 },
      { x: 1300, y: 2250 }, // on toward the gun and the lever
    ];
    expect(walkPath(w, me, path)).toBe(-1);
    expect(sg.alive).toBe(true);
  });

  it('R4: Shields take the shotgunner and the MG; if one falls, the next finishes the job', () => {
    // (PHASE24) No special stats or held posts here: you may die, and you redeploy.
    const w = bt();
    const sg = enemiesOf(w, 'bt-ambush')[0]!;
    const mg = enemiesOf(w, 'bt-nest')[0]!;
    let shields = 0;
    for (; shields < 3 && (sg.alive || mg.alive); shields++) {
      const me = spawnAt(w, 'bt-sp-b', 'shield');
      capture(w, me, 'bt-b');
      walkPath(w, me, [
        { x: 970, y: 1760 },
        { x: 1100, y: 1760 },
        { x: 1320, y: 1800 },
        { x: 1320, y: 1880 }, // round the corner: there he is
      ]);
      for (const foe of [sg, mg]) hunt(w, me, foe);
    }
    expect(sg.alive).toBe(false);
    expect(mg.alive).toBe(false);
    expect(shields).toBeLessThanOrEqual(2);
  });

  /** Into R5 through its door, up to the sandbags. */
  function intoR5(roleId: RoleId) {
    const w = bt();
    const me = spawnAt(w, 'bt-sp-c', roleId);
    capture(w, me, 'bt-c');
    walkPath(w, me, [
      { x: 600, y: 1260 },
      { x: 672, y: 1100 },
    ]);
    return { w, me, foes: enemiesOf(w, 'bt-r5', 'bt-r5g') };
  }
  const nearest = (w: World, me: string, foes: { x: number; y: number; alive: boolean }[]) => {
    const s = getSoldier(w, me)!;
    return foes
      .filter((f) => f.alive)
      .sort((a, b) => Math.hypot(a.x - s.x, a.y - s.y) - Math.hypot(b.x - s.x, b.y - s.y))[0];
  };

  it("R5: from the sandbags, every one of them is past auto-aim (and they can't see you)", () => {
    const { w, me, foes } = intoR5('gunner');
    const s = getSoldier(w, me)!;
    for (const f of foes) {
      const d = Math.hypot(f.x - s.x, f.y - s.y);
      expect(d).toBeGreaterThan(w.tuning.mg.range); // auto-aim's reach for the MG
      expect(d).toBeGreaterThan(w.tuning.ai.sightRange);
    }
    run(w, 120, { [me]: idle(0) });
    expect(enemiesOf(w, 'bt-r5', 'bt-r5g').map((f) => f.ai!.targetId)).toEqual(
      foes.map(() => null),
    );
  });

  it('R5: a rifleman who goes at them dies', () => {
    const { w, me, foes } = intoR5('rifleman');
    for (let i = 0; i < 60 * 20 && alive(w, me) && foes.some((f) => f.alive); i++) {
      const s = getSoldier(w, me)!;
      const f = nearest(w, me, foes)!;
      run(w, 1, { [me]: { ...toward(s, f, { aim: f }), fire: i % 6 < 4 } });
    }
    expect(alive(w, me)).toBe(false);
  });

  it('R5: the Shield through the gap in the sandbags: too many of them', () => {
    const { w, me, foes } = intoR5('shield');
    walkPath(w, me, [{ x: 670, y: 1160 }]);
    for (let i = 0; i < 60 * 25 && alive(w, me) && foes.some((f) => f.alive); i++) {
      const s = getSoldier(w, me)!;
      const f = nearest(w, me, foes)!;
      run(w, 1, { [me]: { ...toward(s, f, { aim: f }), fire: i % 6 < 4 } });
    }
    expect(alive(w, me)).toBe(false);
  });

  it('R2/R4: nothing shoots you while you take the Bravo flag', () => {
    const w = bt();
    const me = spawnAt(w, 'bt-sp-b');
    // Through the chute's exit, round the baffle, onto the flag.
    getSoldier(w, me)!.x = 720;
    getSoldier(w, me)!.y = 1990;
    walkPath(w, me, [{ x: 650, y: 1830 }]);
    capture(w, me, 'bt-b');
    expect(getSoldier(w, me)!.hp).toBe(100);
  });

  // Skipped (2026-12): basic training needs revisiting now that the squad-tactics AI is the
  // default ([D201]); see issue #68. The stations were tuned for the old AI.
  it.skip('R5: the Machine Gunner mounted on the sandbags, aiming by hand, wins', () => {
    const { w, me, foes } = intoR5('gunner');
    walkPath(w, me, [{ x: 672, y: 1230 }]); // behind the bags, not in the gap
    run(w, secondsToTicks(w.tuning.mg.mountSeconds) + 2, { [me]: idle() });
    for (let i = 0; i < 60 * 25 && alive(w, me) && foes.some((f) => f.alive); i++) {
      const s = getSoldier(w, me)!;
      const f = nearest(w, me, foes)!;
      run(w, 1, { [me]: { ...toward(s, s, { aim: f }), fire: true } });
    }
    expect(foes.every((f) => !f.alive)).toBe(true);
    run(w, 1);
    expect(gateOpen(w, 'bt-g6')).toBe(true);
  });

  // Skipped (2026-12): basic training needs revisiting now that the squad-tactics AI is the
  // default ([D201]); see issue #68. The stations were tuned for the old AI.
  it.skip('R6: grenadiers get the parapet man, redeploying as needed', () => {
    // (PHASE24) He no longer holds his post: he comes down and out-duels a lone grenadier, so it
    // takes a few lives (4 today). The rifle-vs-parapet lesson is gone; revisit with the new roles.
    const w = bt();
    const enemy = enemiesOf(w, 'bt-r6')[0]!;
    for (let n = 0; n < 5 && enemy.alive; n++) {
      const nade = spawnAt(w, 'bt-sp-d', 'grenadier');
      if (n === 0) capture(w, nade, 'bt-d');
      hunt(w, nade, enemy, 300);
    }
    expect(enemy.alive).toBe(false);
    run(w, 1);
    expect(gateOpen(w, 'bt-g8')).toBe(true);
  });

  /** In R7 (its gate open), a soldier at its door. */
  function intoR7(roleId: RoleId) {
    const w = bt();
    w.state.gates.find((g) => g.id === 'bt-g8')!.open = true;
    const me = soldierAt(w, { x: 342, y: 440 }, { roleId, facing: -Math.PI / 2 });
    return { w, me, foes: enemiesOf(w, 'bt-r7') };
  }

  it('R7: both roles use the trench lip for their cover bonuses', () => {
    const { w, foes } = intoR7('rifleman');
    run(w, secondsToTicks(Math.max(w.tuning.sniper.setupSeconds, w.tuning.mg.mountSeconds)) + 2);
    for (const f of foes) {
      expect(trenchAt(w.map.concealment, f)?.id).toBe('bt-r7-trench');
      expect(f.braceId).toBe('bt-r7-trench');
      expect(mountBonus(w, f, Math.PI)).toBe(true);
      const gun = f.roleId === 'sniper' ? 'sniper' : 'mg';
      expect(gunRange(w, gun, f, Math.PI, f)).toBeGreaterThan(w.tuning[gun].range);
    }
  });

  it('R7: running for the graduation flag, the far guns get you', () => {
    const { w, me } = intoR7('rifleman');
    walkPath(w, me, [{ x: 342, y: 380 }]);
    capture(w, me, 'bt-grad');
    expect(alive(w, me)).toBe(false);
    expect(w.state.missionComplete).toBeNull();
  });

  // Skipped (2026-12): basic training needs revisiting now that the squad-tactics AI is the
  // default ([D201]); see issue #68. The stations were tuned for the old AI.
  it.skip('R7: the Sniper braced on the sandbags by the door picks them off, then graduates', () => {
    const { w, me, foes } = intoR7('sniper');
    walkPath(w, me, [
      { x: 342, y: 380 },
      { x: 416, y: 360 },
    ]);
    for (const f of foes) {
      const s = getSoldier(w, me)!;
      expect(Math.hypot(f.x - s.x, f.y - s.y)).toBeGreaterThan(w.tuning.sniper.range); // no auto-aim
    }
    run(w, secondsToTicks(w.tuning.sniper.setupSeconds) + 2, { [me]: idle() });
    for (let i = 0; i < 60 * 40 && alive(w, me) && foes.some((f) => f.alive); i++) {
      const s = getSoldier(w, me)!;
      const f = nearest(w, me, foes)!;
      run(w, 1, { [me]: { ...toward(s, s, { aim: f }), fire: i % 20 < 10 } });
    }
    expect(foes.every((f) => !f.alive)).toBe(true);
    expect(alive(w, me)).toBe(true);
    capture(w, me, 'bt-grad');
    run(w, 2);
    expect(w.state.missionComplete).not.toBeNull();
  });

  it("R7: the far guns are spread out: one grenade can't get two", () => {
    const r = BASIC_TRAINING.squads!.find((q) => q.id === 'bt-r7')!;
    expect(r.members).toHaveLength(BT_R7_GUNS.length);
    const T = bt().tuning;
    for (const a of BT_R7_GUNS) {
      for (const b of BT_R7_GUNS) {
        if (a === b) continue;
        const d = Math.hypot(a.position.x - b.position.x, a.position.y - b.position.y);
        expect(d).toBeGreaterThan(T.grenade.blastRadius * 1.5);
      }
    }
  });

  it('R7: a Grenadier walking at them, throwing at whatever is in reach, dies first', () => {
    const { w, me, foes } = intoR7('grenadier');
    const T = w.tuning;
    walkPath(w, me, [{ x: 342, y: 380 }]);
    for (let i = 0; i < 60 * 30 && alive(w, me); i++) {
      const s = getSoldier(w, me)!;
      const f = nearest(w, me, foes);
      if (!f) break;
      const d = Math.hypot(f.x - s.x, f.y - s.y);
      // Round the sandbags by the door, then straight at them.
      const goal = s.x < 470 ? { x: 480, y: 280 } : { x: f.x, y: f.y };
      // Auto-aim throws at whatever is in reach; otherwise keep walking at them.
      run(w, 1, {
        [me]: { ...toward(s, goal, { aim: f }), fire: d <= T.grenade.maxRange },
      });
    }
    expect(alive(w, me)).toBe(false);
    expect(foes.filter((f) => f.alive).length).toBeGreaterThanOrEqual(3);
  });

  it('R7: on the way to the flag the sniper opens up long before you reach it', () => {
    const { w, me, foes } = intoR7('rifleman');
    const flag = w.map.capturePoints!.find((c) => c.id === 'bt-grad')!.position;
    let firstShotX: number | null = null;
    const path = [{ x: 342, y: 380 }, { x: 420, y: 280 }, flag];
    let i = 0;
    for (let t = 0; t < 60 * 20 && alive(w, me) && firstShotX === null; t++) {
      const s = getSoldier(w, me)!;
      while (i < path.length && Math.hypot(path[i]!.x - s.x, path[i]!.y - s.y) < 14) i++;
      const evs = run(w, 1, { [me]: toward(s, path[Math.min(i, path.length - 1)]!) });
      for (const e of evs) {
        if (e.kind === 'shotFired' && foes.some((f) => f.id === e.by)) firstShotX = s.x;
      }
    }
    expect(firstShotX).not.toBeNull();
    expect(firstShotX!).toBeLessThan(flag.x - 100);
  });
});
