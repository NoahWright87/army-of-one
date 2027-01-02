/** Mounted guns: taken over, fired, overheated, wrecked, run back to, and what echoes make of them. */
import { describe, expect, it } from 'vitest';
import { DEFAULT_TUNING } from '../../content/tuning';
import { meters } from '../../content/units';
import type { SoldierRecord } from '../../contracts/mission';
import { HQ_DOCS } from '../../content/hq';
import { scenarioContent } from '../../gen/scenario';
import { startAttempt } from '../attempt/attempt';
import { damageHazards, damageSoldier } from '../combat/damage';
import { hashState } from '../core/hash';
import { crewOf, mountOf, seatOf } from '../entities/mounted-gun';
import { IDLE_INPUT, type SoldierInput } from '../entities/soldier';
import { addSegment } from '../recording/records';
import { createWorld, getSoldier, spawnSoldier, step } from '../sim';
import type { World } from '../state';
import type { MapDef, MountedGunDef, MountedGunKind, SquadDef } from '../world/map';

const T = DEFAULT_TUNING;
const DOWN = Math.PI / 2;
const AT = { x: 2000, y: 1000 };

const gun = (kind: MountedGunKind, extra: Partial<MountedGunDef> = {}): MountedGunDef => ({
  id: 'gun',
  kind,
  position: AT,
  facing: DOWN,
  ...extra,
});
const SEAT = seatOf(T, gun('hmg'));

const map = (kind: MountedGunKind, extra: Partial<MapDef> = {}): MapDef => ({
  id: 'guns',
  nameKey: 'map.breach.name',
  width: 4000,
  height: 4000,
  walls: [],
  water: [],
  mountedGuns: [gun(kind)],
  spawnPoints: [
    { id: 'a', nameKey: 'spawn.start', position: { x: 2020, y: 940 }, facing: 0, kind: 'initial' },
  ],
  ...extra,
});
const squad = (extra: Partial<SquadDef> = {}, gunId?: string, x = 2000, y = 960): SquadDef => ({
  id: 'them',
  members: [
    { role: 'rifleman', position: { x, y }, facing: DOWN, ...(gunId ? { gun: gunId } : {}) },
  ],
  order: { kind: 'guard' },
  ...extra,
});

const use: SoldierInput = { ...IDLE_INPUT, aim: DOWN, interact: true };
const fireDown: SoldierInput = { ...IDLE_INPUT, aim: DOWN, aimDistance: 1500, fire: true };
/** Plays `input` for `ticks`; everything that happened. */
function play(w: World, id: string, input: SoldierInput, ticks: number) {
  return Array.from({ length: ticks }, () => step(w, new Map([[id, input]]))).flat();
}
function manned(kind: MountedGunKind, extra: Partial<MapDef> = {}) {
  const w = createWorld(map(kind, extra), T);
  const id = spawnSoldier(w, 'a');
  play(w, id, use, 1);
  play(w, id, { ...IDLE_INPUT, aim: DOWN }, 60);
  return { w, id, me: getSoldier(w, id)!, gun: () => w.state.mountedGuns![0]! };
}

describe('manning a gun', () => {
  it('using it walks you round to it; you stay there until you use it again', () => {
    const { w, id, me } = manned('hmg');
    expect(crewOf(w, 'gun')).toBe(me);
    expect(me.x).toBeCloseTo(SEAT.x, 0);
    expect(me.y).toBeCloseTo(SEAT.y, 0);
    play(w, id, { ...IDLE_INPUT, move: { x: 1, y: 0 }, aim: DOWN }, 30);
    expect(me.x).toBeCloseTo(SEAT.x, 0);
    play(w, id, use, 1);
    expect(me.mount).toBeUndefined();
    play(w, id, { ...IDLE_INPUT, move: { x: 1, y: 0 } }, 30);
    expect(me.x).toBeGreaterThan(SEAT.x + 50);
  });

  it('is not for the taking through a wall, from further off, or while someone has it', () => {
    const wall = createWorld(map('hmg', { walls: [{ x: 1000, y: 945, w: 2000, h: 12 }] }), T);
    const id = spawnSoldier(wall, 'a', { position: { x: 2000, y: 930 } });
    play(wall, id, use, 1);
    expect(getSoldier(wall, id)!.mount).toBeUndefined();

    const far = createWorld(map('hmg'), T);
    const b = spawnSoldier(far, 'a', { position: { x: 2000, y: 800 } });
    play(far, b, use, 1);
    expect(getSoldier(far, b)!.mount).toBeUndefined();

    const { w, me } = manned('hmg');
    const c = spawnSoldier(w, 'a');
    play(w, c, use, 1);
    expect(getSoldier(w, c)!.mount).toBeUndefined();
    expect(crewOf(w, 'gun')).toBe(me);
  });

  it('points within its arc only, and comes round at its own pace', () => {
    const { w, id, me, gun: g } = manned('at');
    play(w, id, { ...IDLE_INPUT, aim: 0, aimDistance: 1500 }, 1);
    expect(DOWN - g().aim).toBeLessThan(0.01);
    play(w, id, { ...IDLE_INPUT, aim: 0, aimDistance: 1500 }, 600);
    const half = (T.mountedGuns.at.arcDegrees * Math.PI) / 360;
    expect(DOWN - g().aim).toBeCloseTo(half, 2);
    expect(me.facing).toBeCloseTo(g().aim, 3);
  });
});

describe('firing one', () => {
  it('a heavy machine gun fires until it is red hot, then has to cool down', () => {
    const { w, id, gun: g } = manned('hmg');
    const shots = (ticks: number) =>
      play(w, id, fireDown, ticks).filter((e) => e.kind === 'shotFired').length;
    let t = 0;
    while (!g().overheated && t++ < 1200) shots(1);
    expect(t / 60).toBeGreaterThan(3);
    expect(t / 60).toBeLessThan(12);
    expect(shots(60)).toBe(0);
    while (g().overheated && t++ < 2400) shots(1);
    expect(shots(60)).toBeGreaterThan(5);
  });

  it('whoever mans it, the reach is the gun’s: a mortar, and a shell that flies like one', () => {
    for (const [kind, what] of [
      ['mortar', 'grenadeThrown'],
      ['at', 'rocketLaunched'],
    ] as const) {
      const { w, id } = manned(kind);
      const fired = play(w, id, { ...fireDown, aimDistance: meters(42) }, 60 * 12).filter(
        (e) => e.kind === what,
      );
      expect(fired.length, kind).toBeGreaterThan(1);
      expect(fired.length, kind).toBeLessThan(5);
      if (fired[0]!.kind === 'grenadeThrown') {
        expect(fired[0]!.distance).toBeGreaterThan(T.mortar.maxRange);
      }
    }
  });
});

describe('the HQ’s outdoor range', () => {
  it('the machine gun fires over its sandbags, wherever it points', () => {
    const range = scenarioContent(HQ_DOCS.vehicles, 'hq-vehicles');
    const def = range.mountedGuns!.find((g) => g.kind === 'hmg')!;
    const w = createWorld(range, T);
    const id = spawnSoldier(w, range.spawnPoints[0]!.id, { position: seatOf(T, def) });
    play(w, id, use, 1);
    for (const off of [-0.9, 0, 0.9]) {
      play(w, id, { ...IDLE_INPUT, aim: DOWN + off }, 120);
      const events = play(w, id, { ...fireDown, aim: DOWN + off }, 90);
      expect(events.some((e) => e.kind === 'shotFired')).toBe(true);
      expect(w.state.coverHp?.['cover-1']).toBeUndefined();
    }
  });
});

describe('losing one', () => {
  it('only explosives wreck it; then its crew is on its feet and nobody can use it', () => {
    const { w, id, me, gun: g } = manned('hmg');
    const other = spawnSoldier(w, 'a', { position: { x: 2000, y: 1200 } });
    play(w, other, { ...IDLE_INPUT, aim: -DOWN, fire: true }, 120);
    expect(g().hp).toBe(T.mountedGuns.hp);
    damageHazards(w, AT, 60, T.grenade.hazardDamage, 'x');
    expect(g().hp).toBe(0);
    expect(me.mount).toBeUndefined();
    play(w, id, use, 1);
    expect(me.mount).toBeUndefined();
  });

  it('a dead crew leaves it to the next man: theirs becomes ours', () => {
    const w = createWorld(map('hmg', { squads: [squad({ hold: true }, 'gun')] }), T);
    const them = crewOf(w, 'gun')!;
    expect(them.team).toBe('enemy');
    const id = spawnSoldier(w, 'a');
    damageSoldier(w, them, 1e4, id, 'rifle');
    play(w, id, use, 2);
    expect(crewOf(w, 'gun')!.id).toBe(id);
  });
});

describe('the enemy and guns', () => {
  const sturdy = { ...T, soldier: { ...T.soldier, maxHp: 1e5 } };

  it.each(['hmg', 'mortar', 'at'] as const)('a crew fires its %s at who it sees', (kind) => {
    const lookout = { ...squad({ id: 'eyes', hold: true }), members: [] as SquadDef['members'] };
    lookout.members.push({ position: { x: 2300, y: 1000 + meters(30) }, facing: DOWN });
    const squads = [squad({ hold: true }, 'gun'), ...(kind === 'mortar' ? [lookout] : [])];
    const w = createWorld(map(kind, { squads }), sturdy);
    const far = { x: 2100, y: 1000 + meters(kind === 'mortar' ? 40 : 25) };
    const id = spawnSoldier(w, 'a', { position: far });
    const e1 = crewOf(w, 'gun')!.id;
    const fired = play(w, id, IDLE_INPUT, 600).filter(
      (e) =>
        (e.kind === 'shotFired' || e.kind === 'rocketLaunched' || e.kind === 'grenadeThrown') &&
        e.by === e1,
    );
    expect(fired.length).toBeGreaterThan(0);
  });

  it('runs to an empty gun nearby, not to one far off', () => {
    const crew = (x: number) => {
      const w = createWorld(map('hmg', { squads: [squad({}, undefined, x, 900)] }), sturdy);
      const id = spawnSoldier(w, 'a', { position: { x: 2000, y: 1000 + meters(14) } });
      let took = false;
      for (let t = 0; t < 60 * 6 && !took; t++) {
        play(w, id, IDLE_INPUT, 1);
        took = !!crewOf(w, 'gun');
      }
      return took;
    };
    expect(crew(2000 + meters(8))).toBe(true);
    expect(crew(2000 + meters(30))).toBe(false);
  });

  it('lets go of it for a foe at its side', () => {
    const w = createWorld(map('hmg', { squads: [squad({}, 'gun')] }), sturdy);
    const them = crewOf(w, 'gun')!;
    const id = spawnSoldier(w, 'a', { position: { x: 2150, y: 900 } });
    play(w, id, { ...IDLE_INPUT, aim: Math.atan2(70, -150), fire: true }, 90);
    expect(them.mount).toBeUndefined();
  });

  it('goes the same way every time', () => {
    const run = () => {
      const w = createWorld(map('at', { squads: [squad({}, undefined, 2200, 900)] }), sturdy);
      const id = spawnSoldier(w, 'a', { position: { x: 2000, y: 1900 } });
      play(w, id, { ...IDLE_INPUT, aim: -DOWN, fire: true }, 600);
      return hashState(w.state);
    };
    expect(run()).toBe(run());
  });
});

describe('echoes and guns', () => {
  const setup = (kind: MountedGunKind) => ({
    map: map(kind),
    tuning: T,
    from: { kind: 'start' } as const,
  });
  const live = (soldierId: string) =>
    ({ mode: 'new', soldierId, spawnPointId: 'a', entryTick: 0 }) as const;

  /** S1 gets on, fires, gets off and walks away. */
  function life(kind: MountedGunKind) {
    const run = startAttempt({ ...setup(kind), soldiers: [], attempt: 1, live: live('S1') });
    const shots: string[] = [];
    const go = (input: SoldierInput, ticks: number) => {
      for (let t = 0; t < ticks; t++) shots.push(...fired(run.step(input).events));
    };
    go(use, 1);
    go(IDLE_INPUT, 60);
    go({ ...fireDown, aim: DOWN + 0.2, aimDistance: meters(40) }, 240);
    go(use, 1);
    go({ ...IDLE_INPUT, move: { x: -1, y: 0 } }, 60);
    const segment = run.finish('stepOut').liveSegment!;
    return { shots, records: addSegment([], live('S1'), segment) };
  }
  const fired = (events: readonly { kind: string }[]) =>
    events
      .filter((e) => ['shotFired', 'rocketLaunched', 'grenadeThrown'].includes(e.kind))
      .map((e) => JSON.stringify(e));
  const echo = (kind: MountedGunKind, soldiers: SoldierRecord[], before: (w: World) => void) => {
    const run = startAttempt({
      ...setup(kind),
      soldiers,
      attempt: 2,
      live: live('S2'),
    });
    before(run.world);
    const shots: string[] = [];
    for (let t = 0; t < 363; t++) shots.push(...fired(run.step().events));
    return { shots, me: getSoldier(run.world, 'S1')!, end: run };
  };

  it.each(['hmg', 'mortar', 'at'] as const)('fires the same shots from the %s again', (kind) => {
    const { shots, records } = life(kind);
    expect(shots.length).toBeGreaterThan(0);
    const again = echo(kind, records, () => {});
    expect(again.shots).toEqual(shots);
    expect(again.me.mount).toBeUndefined();
  });

  it('has nothing to fire when the gun is a wreck or somebody else has it, and carries on', () => {
    const { records } = life('hmg');
    const end = records[0]!.segments.at(-1)!.waypoints.at(-1)!;
    const wrecked = echo('hmg', records, (w) => damageHazards(w, AT, 60, 500, 'x'));
    expect(wrecked.shots).toEqual([]);
    expect(wrecked.me).toMatchObject({ x: end.x, y: end.y, alive: true });

    const taken = echo('hmg', records, (w) => {
      const mate = getSoldier(w, 'S2')!;
      Object.assign(mate, SEAT, { mount: 'gun' });
    });
    expect(taken.shots).toEqual([]);
    expect(mountOf(taken.end.world, taken.me)).toBeNull();
    expect(taken.me).toMatchObject({ x: end.x, y: end.y, alive: true });
  });
});
