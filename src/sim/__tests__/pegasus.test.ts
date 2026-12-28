/** "Pegasus Bridge" ([D273]): take the inner ends, then the tanks come over ([D272]). */
import { describe, expect, it } from 'vitest';
import { missionOrDefault } from '../../content/maps';
import { MISSION_PEGASUS as MAP, PEGASUS, PEGASUS_DOC } from '../../content/maps/pegasus';
import { ARRIVAL, DEFAULT_TUNING } from '../../content/tuning';
import { meters } from '../../content/units';
import type { SoldierRecord } from '../../contracts/mission';
import { validateBlock } from '../../gen/block';
import { planArrival } from '../../timeline/arrivals';
import { hasString } from '../../content/strings';
import { damageSoldier } from '../combat/damage';
import { hashState } from '../core/hash';
import { IDLE_INPUT, type SoldierInput } from '../entities/soldier';
import type { World } from '../state';
import { createWorld, getView, spawnSoldier, step } from '../sim';
import { canArriveAs } from '../world/arrivals';
import { damageCover } from '../world/cover';
import { arrivalPlacement } from '../world/spawn-points';
import { findPath, isWalkable } from '../world/nav';
import { validateMap, type MapDef } from '../world/map';

const T = DEFAULT_TUNING;
const cell = PEGASUS.cell;
const spawn = (id: string) => MAP.spawnPoints.find((s) => s.id === id)!;
const squadOf = (w: World, id: string) =>
  w.state.soldiers.filter((s) => s.spawnPointId === `peg-sq-${id}`);
const tanks = (w: World) => w.state.soldiers.filter((s) => s.roleId === 'tank');
const take = (w: World, id: string) => {
  w.state.capturePoints.find((c) => c.id === id)!.stage = 'ours';
};
const run = (w: World, seconds: number, inputs = new Map<string, SoldierInput>()) => {
  for (let i = 0; i < seconds * 60; i++) step(w, inputs);
};
/** Time passes with these flags held, whoever is standing on them. */
const hold = (w: World, seconds: number, ...ids: string[]) => {
  for (let i = 0; i < seconds * 60; i++) {
    for (const id of ids) take(w, id);
    step(w, new Map());
  }
};
/** The same map with only what comes later on it. */
const EMPTY: MapDef = { ...MAP, squads: MAP.squads!.filter((s) => s.reserve) };

/** Seconds after the canal bridge falls that the `n`th pair of tanks is called. */
const waveAt = (n: number) =>
  MAP.triggers!.find((t) => t.reinforce === `peg-sq-tanks-${n}`)!.delaySeconds!;

/** Each pair of tanks in turn, with everyone before it dead: whoever stands on a flag retakes it. */
function eachPair(w: World, flags: string[], then: (n: number) => void) {
  let t = 0;
  for (let n = 1; n <= 6; n++) {
    while (t < waveAt(n) + 1) {
      for (const s of w.state.soldiers)
        if (s.team === 'enemy' && s.alive && s.spawnPointId !== `peg-sq-tanks-${n}`)
          damageSoldier(w, s, 1e6, undefined, 'rocket');
      hold(w, 1, ...flags);
      t++;
    }
    then(n);
  }
}

/** The spots `n` soldiers deployed one after another at `id` come down on. */
function landings(id: string, n: number) {
  const w = createWorld(MAP, T);
  const here: SoldierRecord[] = [];
  return Array.from({ length: n }, (_, i) => {
    const plan = planArrival(spawn(id), 0, here, 120)!;
    here.push({
      id: `S${i + 1}`,
      ordinal: i + 1,
      spawnPointId: id,
      spawnTick: plan.entryTick,
      arrival: plan.arrival,
      segments: [],
    });
    return { ...plan, at: arrivalPlacement(w, id, plan.arrival, 'rifleman').position! };
  });
}

describe('pegasus bridge', () => {
  it('is playable by id, validates, has no turrets, and its ground opens in the editor', () => {
    expect(missionOrDefault('pegasus').id).toBe('pegasus');
    expect(validateBlock(PEGASUS_DOC)).toEqual([]);
    expect(() => validateMap(MAP)).not.toThrow();
    expect(MAP.turrets ?? []).toEqual([]);
  });

  it('everyone, reserves too, stands on open ground you can walk to from both gliders', () => {
    const w = createWorld(MAP, T);
    const spots: [string, { x: number; y: number }][] = [
      ...MAP.squads!.flatMap((s) => [
        ...s.members.map((m, i): [string, typeof m.position] => [`${s.id}#${i}`, m.position]),
        ...(s.order.kind === 'guard' ? [] : s.order.route).map((p, i): [string, typeof p] => [
          `${s.id}@${i}`,
          p,
        ]),
      ]),
      ...MAP.spawnPoints.map((s): [string, typeof s.position] => [s.id, s.position]),
      ...MAP.capturePoints!.map((c): [string, typeof c.position] => [c.id, c.position]),
    ];
    for (const from of ['canal', 'river']) {
      const bad = spots.filter(([, p]) => {
        const end = findPath(w, spawn(from).position, p)?.at(-1);
        return !isWalkable(w, p) || !end || Math.hypot(end.x - p.x, end.y - p.y) > 24;
      });
      expect(bad.map(([id]) => id)).toEqual([]);
    }
  });

  it('a machine gun just reaches across either water, a rifle does not', () => {
    const reach = T.mg.range * T.mg.coverRangeMultiplier;
    const gun = (id: string) => {
      const o = MAP.squads!.find((s) => s.id === `peg-sq-${id}`)!.order;
      return o.kind === 'advance' ? o.route.at(-1)! : { x: 0, y: 0 };
    };
    const dugIn = (id: string) => MAP.cover!.find((c) => c.id === `peg-${id}`)!.rect;
    const canal = dugIn('canal-bank-2');
    const river = dugIn('river-bank-4');
    // Whoever kneels behind our sandbags, right across from their gun.
    const gaps = [
      canal.y + canal.h + 20 - gun('west-gun-1').y,
      gun('horsa-gun').y - (river.y - 20),
    ];
    for (const g of gaps) {
      expect(g).toBeLessThan(reach);
      expect(g).toBeGreaterThan(reach * 0.88);
      expect(g).toBeGreaterThan(T.rifle.range);
    }
  });

  it('once a trench falls, the gun crew across the canal runs to its gun and sweeps the bank', () => {
    const w = createWorld(MAP, T);
    run(w, 4);
    expect(squadOf(w, 'west-gun-1')).toHaveLength(0); // asleep
    for (const s of w.state.soldiers) damageSoldier(w, s, 1e6, undefined, 'rifle');
    run(w, 1);
    for (const s of ['alarm-left', 'alarm-right', 'alarm-river'].flatMap((id) => squadOf(w, id)))
      damageSoldier(w, s, 1e6, undefined, 'rifle');
    run(w, 9);
    // Never twice, though both the trench and the flag call it.
    take(w, 'cp-canal');
    const at = (y: number) =>
      spawnSoldier(w, 'bridge', { position: { x: 28.5 * cell, y: y * cell } });
    const [bank, back] = [at(62.8), at(67)];
    run(w, 5);
    expect(squadOf(w, 'west-gun-1')).toHaveLength(1);
    const who = (id: string) => w.state.soldiers.find((s) => s.id === id)!;
    expect(who(bank).hp).toBeLessThan(100);
    expect(who(back).hp).toBe(100);
  }, 30_000);

  it('a glider brings 28, clear of everyone but close to the bridge', () => {
    for (const id of ['canal', 'river']) {
      const all = landings(id, ARRIVAL.gliderSeats + 1);
      expect(all.slice(0, -1).every((p) => p.arrival.ride === 0)).toBe(true);
      expect(all.at(-1)!.arrival.ride).toBe(1);
      for (const { at } of all) {
        expect(isWalkable(createWorld(MAP, T), at)).toBe(true);
        for (const m of MAP.squads!.flatMap((s) => s.members))
          expect(Math.hypot(at.x - m.position.x, at.y - m.position.y)).toBeGreaterThan(
            T.ai.sightRange,
          );
      }
      const flag = id === 'canal' ? PEGASUS.nearFlag : PEGASUS.horsaFlag;
      const d = Math.abs(all[0]!.at.y - flag * cell) / meters(1);
      expect(d).toBeGreaterThan(10);
      expect(d).toBeLessThan(25);
      expect(canArriveAs(spawn(id), 'truck')).toBe(false);
    }
  });

  it('no tank anywhere until the canal bridge falls; then twelve, two at a time', () => {
    const w = createWorld(MAP, T);
    run(w, 3);
    expect(tanks(w)).toHaveLength(0);
    expect(getView(w).targets).toBeUndefined();
    const before = w.state.soldiers.map((s) => s.id);
    take(w, 'cp-canal');
    const events = Array.from({ length: 8 * 60 }, () => step(w, new Map())).flat();
    const came = events.filter((e) => e.kind === 'reinforced');
    expect(came.filter((e) => e.vehicles)).toMatchObject([{ id: 'peg-sq-tanks-1' }]);
    expect(tanks(w)).toHaveLength(2);
    expect(getView(w).targets).toHaveLength(2);
    // Nobody's id changed, and none is used twice.
    const now = w.state.soldiers.map((s) => s.id);
    expect(now).toEqual(expect.arrayContaining(before));
    expect(new Set(now).size).toBe(now.length);

    // The rest of them, on an empty map.
    const later = createWorld(EMPTY, T);
    eachPair(later, ['cp-canal'], (n) => expect(tanks(later)).toHaveLength(2 * n));
    expect(getView(later).targets).toHaveLength(12);
  }, 30_000);

  it('they roll over the bridge and take the near side back if nobody stops them', () => {
    const w = createWorld(EMPTY, T);
    take(w, 'cp-canal');
    let onBridge = -1;
    for (let i = 0; i < 60 * 60; i++) {
      step(w, new Map());
      if (onBridge < 0 && tanks(w).some((s) => s.y > PEGASUS.canal[0] * cell)) onBridge = i / 60;
    }
    // Time to dig in, not to get bored.
    expect(onBridge).toBeGreaterThan(12);
    expect(onBridge).toBeLessThan(40);
    expect(
      tanks(w)
        .slice(0, 2)
        .every((s) => s.y > PEGASUS.canal[1] * cell),
    ).toBe(true);
    expect(w.state.capturePoints.find((c) => c.id === 'cp-canal')!.stage).toBe('enemy');
  }, 30_000);

  it('clear the trenches and more of the garrison comes running over the bridge', () => {
    const w = createWorld(MAP, T);
    expect(squadOf(w, 'alarm-left')).toHaveLength(0);
    for (const s of [...squadOf(w, 'near-left'), ...squadOf(w, 'near-right')])
      damageSoldier(w, s, 1e6, undefined, 'rifle');
    run(w, 1);
    const men = ['alarm-left', 'alarm-right'].flatMap((id) => squadOf(w, id));
    expect(men).toHaveLength(8);
    run(w, 25);
    expect(men.every((s) => s.y > PEGASUS.canal[1] * cell)).toBe(true);
  }, 30_000);

  it('about fifty men hold the bridges, as in 1944', () => {
    const foot = MAP.squads!.filter((s) => !/foot|raid/.test(s.id))
      .flatMap((s) => s.members)
      .filter((m) => !['tank', 'truck', 'sidecar'].includes(m.role!));
    expect(foot.length).toBeGreaterThan(36);
    expect(foot.length).toBeLessThan(55);
  });

  it('lose the bridge and the waves wait; they do not pile up for when you take it back', () => {
    const w = createWorld(EMPTY, T);
    hold(w, 8, 'cp-canal');
    expect(tanks(w)).toHaveLength(2);
    for (const t of tanks(w)) damageSoldier(w, t, 99_999, undefined, 'rocket');
    for (let i = 0; i < 60 * 60; i++) {
      w.state.capturePoints.find((c) => c.id === 'cp-canal')!.stage = 'enemy';
      step(w, new Map());
    }
    expect(tanks(w)).toHaveLength(2);
    // 8 seconds were on the clock.
    hold(w, waveAt(2) - 8 - 5, 'cp-canal');
    expect(tanks(w)).toHaveLength(2);
    hold(w, 7, 'cp-canal');
    expect(tanks(w)).toHaveLength(4);
  }, 30_000);

  it('two rockets stop a tank', () => {
    const w = createWorld(EMPTY, T);
    take(w, 'cp-canal');
    while (!tanks(w).some((s) => s.y > 47 * cell) && w.state.tick < 60 * 60) step(w, new Map());
    const first = tanks(w).reduce((a, b) => (b.y > a.y ? b : a));
    const id = spawnSoldier(w, 'bridge', {
      roleId: 'bazooka',
      position: { x: PEGASUS.roadX - 60, y: first.y + 400 },
    });
    let shots = 0;
    for (let i = 0; i < 20 * 60 && first.alive; i++) {
      const me = w.state.soldiers.find((s) => s.id === id)!;
      me.hp = 99_999; // it lives to shoot again
      const aim = Math.atan2(first.y - me.y, first.x - me.x);
      const events = step(w, new Map([[id, { ...IDLE_INPUT, aim, fire: true }]]));
      shots += events.filter((e) => e.kind === 'rocketLaunched' && e.by === id).length;
    }
    expect(first.alive).toBe(false);
    expect(shots).toBeLessThanOrEqual(3); // one may miss
  }, 30_000);

  it('a wreck on the bridge does not stop the ones behind it', () => {
    const w = createWorld(EMPTY, T);
    take(w, 'cp-canal');
    const mid = ((PEGASUS.canal[0] + PEGASUS.canal[1]) / 2) * cell;
    while (!tanks(w).some((s) => s.y > mid) && w.state.tick < 60 * 60) step(w, new Map());
    const first = tanks(w).reduce((a, b) => (b.y > a.y ? b : a));
    damageSoldier(w, first, 99_999, undefined, 'rocket');
    run(w, 60);
    const over = tanks(w).filter((s) => s.alive && s.y > (PEGASUS.canal[1] + 1) * cell);
    expect(over.length).toBeGreaterThanOrEqual(3);
  }, 30_000);

  it('is won by holding both bridges with every tank dead, in either order', () => {
    const w = createWorld(EMPTY, T);
    const me = spawnSoldier(w, 'canal');
    take(w, 'cp-canal');
    take(w, 'cp-horsa');
    run(w, 1);
    expect(w.state.missionComplete).toBeNull(); // not before they've even come
    eachPair(w, ['cp-canal', 'cp-horsa'], () => expect(w.state.missionComplete).toBeNull());
    expect(tanks(w)).toHaveLength(12);
    const left = tanks(w).filter((t) => t.alive);
    expect(left).toHaveLength(2);
    for (const t of left) {
      take(w, 'cp-canal');
      take(w, 'cp-horsa');
      expect(w.state.missionComplete).toBeNull();
      damageSoldier(w, t, 99_999, me, 'rocket');
    }
    expect(w.state.missionComplete?.by).toBe(me);
  }, 30_000);

  it('with enemies off, the flags alone win it', () => {
    const w = createWorld(MAP, { ...T, ai: { ...T.ai, enabled: false } });
    expect(w.state.soldiers).toHaveLength(0);
    take(w, 'cp-canal');
    const me = spawnSoldier(w, 'river', {
      position: { x: PEGASUS.roadX, y: PEGASUS.horsaFlag * cell },
    });
    run(w, 60, new Map([[me, IDLE_INPUT]]));
    expect(w.state.missionComplete?.by).toBe(me);
  });

  it('taking the river bridge brings the half-track back over it', () => {
    const w = createWorld(MAP, T);
    take(w, 'cp-horsa');
    run(w, 11);
    expect(squadOf(w, 'halftrack')).toHaveLength(2);
    run(w, 25);
    expect(squadOf(w, 'halftrack')[0]!.y).toBeLessThan(PEGASUS.river[0] * cell);
  });

  it('runs the same twice, counterattack and all', () => {
    const play = () => {
      const w = createWorld(MAP, T);
      for (const [n, p] of landings('canal', 4).entries())
        spawnSoldier(w, 'canal', { id: `S${n + 1}`, position: p.at });
      take(w, 'cp-canal');
      run(w, 25);
      return hashState(w.state);
    };
    expect(play()).toBe(play());
  }, 30_000);

  /** Every wave called and every word said over `seconds`, with `flags` held and nobody fighting. */
  const listen = (w: World, seconds: number, ...flags: string[]) => {
    const said: { at: number; key: string }[] = [];
    const came: { at: number; id: string }[] = [];
    for (let i = 0; i < seconds * 60; i++) {
      for (const id of flags) take(w, id);
      for (const e of step(w, new Map())) {
        if (e.kind === 'said') said.push({ at: e.tick / 60, key: e.key });
        if (e.kind === 'reinforced' && /tanks|foot|half|raid/.test(e.id))
          came.push({ at: e.tick / 60, id: e.id });
      }
    }
    return { said, came };
  };
  const bothBridges = ['cp-canal', 'cp-horsa'];
  /** Nobody arrives to fight, so only the clock matters: the waves come as empty squads. */
  const CLOCK: MapDef = { ...EMPTY, squads: EMPTY.squads!.map((s) => ({ ...s, members: [] })) };

  it('the captured radio gives every wave away a few seconds ahead', () => {
    const { said, came } = listen(createWorld(CLOCK, T), 210, ...bothBridges);
    expect(came).toHaveLength(15); // six pairs, five squads, the half-track, three raids
    expect(said).toHaveLength(15);
    expect(said.every((s) => hasString(s.key))).toBe(true);
    for (const c of came) {
      const kind = c.id.match(/tanks|foot|halftrack|raid/)![0];
      const lead = said.filter((s) => s.key.includes(kind)).map((s) => c.at - s.at);
      expect(lead.some((l) => l > 4.5 && l < 5.5)).toBe(true);
    }
  });

  it('is silent once destroyed, and while the canal flag is not ours', () => {
    const broken = createWorld(CLOCK, T);
    damageCover(broken, 'peg-radio', 1e6, 'grenade', undefined);
    const heard = listen(broken, 50, ...bothBridges);
    expect(heard.said).toEqual([]);
    expect(heard.came.length).toBeGreaterThan(3);
    const without = listen(createWorld(CLOCK, T), 40, 'cp-horsa');
    expect(without.said).toEqual([]);
    expect(without.came).toHaveLength(2);
  });

  it('two grenades or a rocket silence the radio, a few stray bullets do not', () => {
    const hits = (n: number, amount: number, kind: string) => {
      const w = createWorld(MAP, T);
      for (let i = 0; i < n; i++) damageCover(w, 'peg-radio', amount, kind, undefined);
      return w.state.coverDestroyed?.includes('peg-radio') ?? false;
    };
    expect(hits(3, T.rifle.damage, 'rifle')).toBe(false);
    expect(hits(1, T.grenade.blastDamage, 'grenade')).toBe(false);
    expect(hits(2, T.grenade.blastDamage, 'grenade')).toBe(true);
    expect(hits(1, T.rocket.hazardDamage, 'rocket')).toBe(true);
  });

  it('holding a road stops its waves and says so; the other road goes on', () => {
    const w = createWorld(CLOCK, T);
    listen(w, 7, ...bothBridges); // the first pair is already here
    const cut = listen(w, 60, ...bothBridges, 'cp-west-road');
    expect(cut.came.map((c) => c.id)).toEqual(['peg-sq-halftrack', 'peg-sq-raid-1']);
    expect(cut.said.map((s) => s.key)).toEqual(
      expect.arrayContaining(['say.pegasus.westCut', 'say.pegasus.raid']),
    );
    expect(cut.said.some((s) => /tanks|foot/.test(s.key))).toBe(false);
    // Lost again: the clock goes on from where it stood.
    w.state.capturePoints.find((c) => c.id === 'cp-west-road')!.stage = 'enemy';
    const again = listen(w, 20, ...bothBridges);
    expect(again.came.map((c) => c.id)).toContain('peg-sq-foot-1');
  });

  it('with the tank road taken, the tanks already here are the last to destroy', () => {
    const w = createWorld(EMPTY, T);
    hold(w, 8, ...bothBridges);
    expect(tanks(w)).toHaveLength(2);
    hold(w, 1, ...bothBridges, 'cp-west-road');
    expect(w.state.missionComplete).toBeNull();
    const me = spawnSoldier(w, 'canal');
    for (const t of tanks(w)) damageSoldier(w, t, 99_999, me, 'rocket');
    expect(w.state.missionComplete?.by).toBe(me);
  });

  it('taking the tank road last wins it too, by really standing there', () => {
    const w = createWorld(EMPTY, T);
    hold(w, 8, ...bothBridges);
    for (const s of w.state.soldiers) damageSoldier(w, s, 99_999, undefined, 'rocket');
    expect(w.state.missionComplete).toBeNull();
    const me = spawnSoldier(w, 'canal', {
      position: { x: PEGASUS.roadX, y: PEGASUS.westRoad * cell },
    });
    run(w, 8, new Map([[me, IDLE_INPUT]]));
    expect(w.state.missionComplete?.by).toBe(me);
  });

  it('raiders come over the river and take that bridge back if nobody stops them', () => {
    const w = createWorld(EMPTY, T);
    take(w, 'cp-horsa');
    run(w, 80);
    expect(squadOf(w, 'raid-1').every((s) => s.y < PEGASUS.river[0] * cell)).toBe(true);
    expect(w.state.capturePoints.find((c) => c.id === 'cp-horsa')!.stage).toBe('enemy');
  }, 30_000);
});
