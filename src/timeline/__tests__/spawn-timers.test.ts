import { describe, expect, it } from 'vitest';
import { kitId, rigId, startLoadout, startRig } from '../../content/loadouts';
import { timerSeconds } from '../../content/spawn-timers';
import { DEFAULT_TUNING } from '../../content/tuning';
import type { CaptureTruth, LossTruth, RoleId, SoldierRecord } from '../../contracts/mission';
import { arena } from '../../sim/__tests__/helpers';
import type { MapDef, SpawnPointDef } from '../../sim/world/map';
import { deriveSpawnOptions, optionForRole, roleTimer, type SpawnRules } from '../spawn-options';

const S = 60;
const T = {
  ...DEFAULT_TUNING.spawnTimers,
  seconds: { ...DEFAULT_TUNING.spawnTimers.seconds, heavy: 15, truck: 30, tank: 60 },
};
const RULES: SpawnRules = { spawnIntervalTicks: 2 * S, leadInTicks: 2 * S, timers: T };

const point = (id: string, over: Partial<SpawnPointDef> = {}): SpawnPointDef => ({
  id,
  nameKey: id,
  position: { x: 500, y: 500 },
  facing: 0,
  kind: 'initial',
  arrival: { kind: 'run' },
  ...over,
});
const flag = { id: 'cp', nameKey: 'cp', position: { x: 500, y: 500 } };
const field = (points: SpawnPointDef[], over: Partial<MapDef> = {}): MapDef =>
  arena({ spawnPoints: points, capturePoints: [flag], ...over });
const ours = (tick: number): CaptureTruth[] => [
  { pointId: 'cp', stage: 'ours', tick, by: [], observedInAttempt: 1 },
];

/** Sends roles one after another from a point, as a player would; returns everyone so far. */
function send(
  map: MapDef,
  at: string,
  roles: RoleId[],
  before: SoldierRecord[] = [],
  captures: CaptureTruth[] = [],
): SoldierRecord[] {
  const out = [...before];
  for (const roleId of roles) {
    const o = front(map, at, out, captures)!;
    const own = optionForRole(map, o, out, RULES, roleId, captures)!;
    const n = out.length + 1;
    out.push({
      id: `S${n}`,
      ordinal: n,
      spawnPointId: at,
      spawnTick: own.entryTick,
      roleId,
      ...(own.arrival ? { arrival: own.arrival } : {}),
      segments: [],
    });
  }
  return out;
}
function front(map: MapDef, at: string, sent: SoldierRecord[], captures: CaptureTruth[] = []) {
  const o = deriveSpawnOptions(map, sent, [], RULES, captures).find(
    (x) => x.kind === 'new' && x.spawnPointId === at,
  );
  return o?.kind === 'new' ? o : undefined;
}
const seconds = (soldiers: SoldierRecord[]) => soldiers.map((s) => s.spawnTick / S);

describe('spawn timers', () => {
  const map = field([point('a'), point('b')]);

  it('start fresh on a new map: nobody has a tank right away', () => {
    expect(seconds(send(map, 'a', ['tank']))).toEqual([60]);
    expect(seconds(send(map, 'a', ['gunner']))).toEqual([15]);
    expect(seconds(send(map, 'a', ['rifleman']))).toEqual([0]);
  });

  it('a tank sent later leaves the slots before it to infantry', () => {
    const sent = send(map, 'a', ['tank', 'rifleman', 'rifleman']);
    expect(seconds(sent)).toEqual([60, 0, 2]);
    // They fill the time up to it, then go on behind it.
    const many = send(map, 'a', Array<RoleId>(30).fill('rifleman'), sent);
    const ticks = seconds(many).sort((a, b) => a - b);
    expect(ticks).toEqual(Array.from({ length: 33 }, (_, i) => i * 2));
  });

  it('a class waits at one ready unit: what you skipped doesn’t pile up', () => {
    // Infantry has taken every slot until long after the tank was ready.
    const sent = send(map, 'a', Array<RoleId>(100).fill('rifleman'));
    const tanks = send(map, 'a', ['tank', 'tank'], sent).slice(100);
    expect(seconds(tanks)).toEqual([200, 260]);
  });

  it('every spawn point has its own', () => {
    const sent = send(map, 'a', ['tank']);
    expect(seconds(send(map, 'b', ['tank'], sent))).toEqual([60, 60]);
    expect(seconds(send(map, 'a', ['tank'], sent))).toEqual([60, 120]);
  });

  it('a new soldier never makes a later echo come too soon', () => {
    const echo = send(map, 'a', ['gunner']).map((s) => ({ ...s, spawnTick: 20 * S }));
    // 15 s would be up, but the echo's own timer needs 15 s before 0:20.
    expect(seconds(send(map, 'a', ['gunner'], echo))).toEqual([20, 35]);
  });
});

describe('captured points', () => {
  const map = field([point('a'), point('fwd', { kind: 'capture', capturePointId: 'cp' })]);

  it('start ready', () => {
    expect(seconds(send(map, 'fwd', ['tank', 'tank'], [], ours(100 * S)))).toEqual([100, 160]);
  });

  it('lost and taken back later: ready again, whoever came the first time', () => {
    const first = send(map, 'fwd', ['tank'], [], ours(100 * S));
    const again = send(map, 'fwd', ['tank'], first, ours(130 * S));
    expect(seconds(again)).toEqual([100, 130]);
  });

  it('a class that isn’t ready before the point falls can’t come at all', () => {
    const sent = send(map, 'fwd', ['tank'], [], ours(100 * S));
    const losses: LossTruth = {
      enemies: [],
      points: [{ pointId: 'cp', tick: 130 * S, observedInAttempt: 1 }],
    };
    const caps = ours(100 * S);
    const o = front(map, 'fwd', sent, caps)!;
    expect(roleTimer(map, o, sent, RULES, 'tank', caps, losses).option).toBeNull();
    expect(roleTimer(map, o, sent, RULES, 'rifleman', caps, losses).ready).toBe(true);
    const gone = { ...losses, points: [{ ...losses.points[0]!, tick: 100 * S }] };
    const left = deriveSpawnOptions(map, [], [], RULES, caps, gone);
    expect(left.some((x) => x.kind === 'new' && x.spawnPointId === 'fwd')).toBe(false);
  });
});

describe('trucks and boats', () => {
  const map = field([point('road', { arrival: { kind: 'road' } })]);

  it('infantry still shares a truck', () => {
    const sent = send(map, 'road', Array<RoleId>(5).fill('rifleman'));
    expect(seconds(sent)).toEqual([0, 0.5, 1, 1.5, 2]);
    expect(sent.map((s) => s.arrival?.ride)).toEqual([0, 0, 0, 0, 1]);
  });

  it('someone who wasn’t ready for the last truck takes a later one, and infantry fills up before', () => {
    const sent = send(map, 'road', ['rifleman', 'gunner', 'rifleman', 'tank', 'rifleman']);
    expect(seconds(sent)).toEqual([0, 15, 0.5, 60, 1]);
    expect(sent.map((s) => s.arrival?.ride)).toEqual([0, 1, 0, 2, 0]);
  });

  it('boats too, a vehicle on its own', () => {
    const beach = field([point('beach', { arrival: { kind: 'beach' } })]);
    const sent = send(beach, 'beach', ['truck', ...Array<RoleId>(7).fill('rifleman')]);
    expect(seconds(sent)).toEqual([30, 0, 0.5, 1, 1.5, 2, 2.5, 2]);
  });
});

describe('what changes a timer', () => {
  const s = (roleId: RoleId, map: Partial<MapDef> = {}, sp?: Partial<SpawnPointDef>) =>
    timerSeconds(roleId, T, map, sp);

  it('equipment makes it longer or shorter, never negative', () => {
    const recon = startLoadout('recon');
    const plain = s(kitId(recon));
    expect(s(kitId({ ...recon, weapon: 'antiTankRifle' }))).toBeGreaterThan(plain);
    expect(s(kitId({ ...recon, weapon: 'scopedRifle' }))).toBeLessThan(plain);
    const infantry = startLoadout('infantry');
    expect(s(kitId(infantry))).toBe(0);
    expect(s(kitId({ ...infantry, armor: 'heavy' }))).toBeGreaterThan(0);
    expect(s(kitId({ ...infantry, armor: 'light' }))).toBe(0);
    const tank = startRig('tank');
    expect(s(rigId({ ...tank, weapon: 'lightCannon' }))).toBeLessThan(s(rigId(tank)));
  });

  it('a spawn point’s own rules win over the mission’s', () => {
    const mission = { spawnTimers: { scale: 2, seconds: { tank: 40 } } };
    expect(s('tank', mission)).toBe(80);
    expect(s('tank', mission, { timers: { scale: 1, seconds: { tank: 10 } } })).toBe(10);
    expect(s('gunner', mission)).toBe(30);
    expect(s('tank', { spawnTimers: { scale: 0 } })).toBe(0);
    const ready = field([point('a', { timers: { startReady: true } }), point('b')]);
    expect(seconds(send(ready, 'a', ['tank']))).toEqual([0]);
    expect(seconds(send(ready, 'b', ['tank']))).toEqual([60]);
  });
});

it('tells who is ready at a spawn point, and how long the others take', () => {
  const map = field([point('road', { arrival: { kind: 'road' } })]);
  const sent = send(map, 'road', Array<RoleId>(41).fill('rifleman'));
  const at = (r: RoleId, soldiers = sent) =>
    roleTimer(map, front(map, 'road', soldiers)!, soldiers, RULES, r);
  // 41 soldiers in: 0:20.5. The Heavy is ready, the tank at 1:00.
  expect(at('gunner')).toMatchObject({ ready: true, waitTicks: 0 });
  expect(at('tank')).toMatchObject({ ready: false, waitTicks: 39.5 * S, timerTicks: 60 * S });
  // Ready, but it has to let the truck in front go first: still ready.
  const late = send(map, 'road', Array<RoleId>(161).fill('rifleman'));
  expect(at('tank', late)).toMatchObject({ ready: true, waitTicks: 0 });
});
