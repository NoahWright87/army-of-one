import { describe, expect, it } from 'vitest';
import { cooldownOf } from '../../content/cooldowns';
import { kitId, rigId, startLoadout, startRig } from '../../content/loadouts';
import { DEFAULT_TUNING } from '../../content/tuning';
import type { CaptureTruth, RoleId } from '../../contracts/mission';
import { arena } from '../../sim/__tests__/helpers';
import type { MapDef, SpawnPointDef } from '../../sim/world/map';
import { cooldownLeft, takenAfter, type Sent } from '../cooldowns';

const T = {
  ...DEFAULT_TUNING.cooldowns,
  first: 1,
  spawns: { ...DEFAULT_TUNING.cooldowns.spawns, heavy: 5, support: 2, tank: 10 },
};
const point = (id: string, over: Partial<SpawnPointDef> = {}): SpawnPointDef => ({
  id,
  nameKey: id,
  position: { x: 500, y: 500 },
  facing: 0,
  kind: 'initial',
  ...over,
});
const field = (over: Partial<MapDef> = {}, a: Partial<SpawnPointDef> = {}): MapDef =>
  arena({ spawnPoints: [point('a', a), point('b')], ...over });
const map = field();

/** "a:gunner" etc., in the order they were sent. */
const sent = (...who: string[]): Sent[] =>
  who.map((w, i) => {
    return { id: `S${i + 1}`, spawnPointId: w[0]!, roleId: w.slice(2) as RoleId };
  });
const some = (n: number, who = 'a:rifleman') => Array<string>(n).fill(who);
const left = (role: RoleId, who: Sent[], at = 'a', m = map) =>
  cooldownLeft(m, at, who, T, role, undefined);

describe('cooldowns', () => {
  it('start full, and infantry never has one', () => {
    expect(left('gunner', [])).toBe(5);
    expect(left('tank', [])).toBe(10);
    expect(left('rifleman', sent('a:rifleman'))).toBe(0);
  });

  it('let every 6th soldier be a Heavy with a cooldown of 5', () => {
    const who: string[] = [];
    for (let i = 0; i < 18; i++) who.push(left('gunner', sent(...who)) ? 'a:rifleman' : 'a:gunner');
    expect(who.flatMap((w, i) => (w === 'a:gunner' ? [i + 1] : []))).toEqual([6, 12, 18]);
  });

  it('go down with everyone sent, special ones too, from anywhere', () => {
    expect(left('gunner', sent('a:gunner', 'a:medic', 'b:rifleman', 'b:sniper'))).toBe(2);
  });

  it('are each spawn point’s own: two places, two Heavies', () => {
    const both = sent(...some(5), 'a:gunner');
    expect(left('gunner', both, 'a')).toBe(5);
    expect(left('gunner', both, 'b')).toBe(0);
    // And the one from b brings a's closer.
    expect(left('gunner', [...both, { id: 'S7', spawnPointId: 'b', roleId: 'gunner' }])).toBe(4);
  });

  it('don’t pile up, and go by the order of play, not of the list', () => {
    const who = sent(...some(30), 'a:gunner');
    expect(left('gunner', who)).toBe(5);
    expect(left('gunner', [...who].reverse())).toBe(5);
  });

  it('a class shares one, whatever it carries', () => {
    const flamer = kitId({ ...startLoadout('heavy'), weapon: 'flamethrower' });
    expect(left('gunner', sent(...some(5), `a:${flamer}`))).toBe(5);
  });

  it('a mission or a spawn point may have its own', () => {
    expect(left('tank', [], 'a', field({ cooldowns: { scale: 0 } }))).toBe(0);
    const own = field(
      { cooldowns: { spawns: { tank: 8 } } },
      { cooldowns: { spawns: { tank: 3 } } },
    );
    expect(left('tank', [], 'a', own)).toBe(3);
    expect(left('tank', [], 'b', own)).toBe(8);
    const ready = field({}, { cooldowns: { first: 0 } });
    expect(left('tank', [], 'a', ready)).toBe(0);
    expect(left('tank', sent('a:tank'), 'a', ready)).toBe(10);
  });

  it('there is always someone to send: none where a mission has no infantry', () => {
    expect(left('gunner', sent('a:gunner'), 'a', field({ roles: ['gunner', 'tank'] }))).toBe(0);
    expect(left('gunner', [], 'a', field({ roles: ['gunner', 'rifleman'] }))).toBe(5);
  });
});

it('equipment makes it longer or shorter', () => {
  const recon = startLoadout('recon');
  const plain = cooldownOf(kitId(recon), T);
  expect(cooldownOf(kitId({ ...recon, weapon: 'antiTankRifle' }), T)).toBeGreaterThan(plain);
  expect(cooldownOf(kitId({ ...recon, weapon: 'scopedRifle' }), T)).toBeLessThan(plain);
  const tank = startRig('tank');
  expect(cooldownOf(rigId({ ...tank, weapon: 'lightCannon' }), T)).toBeLessThan(
    cooldownOf(rigId(tank), T),
  );
});

describe('the first of each class', () => {
  const HALF = { ...T, first: 0.5 };
  const fwd = field({
    spawnPoints: [point('a'), point('f', { kind: 'capture', capturePointId: 'cp' })],
  });
  const at = (spot: string, role: RoleId, who: Sent[], taken?: Record<string, string>) =>
    cooldownLeft(fwd, spot, who, HALF, role, taken);

  it('takes half as long, rounded up; after that, the whole cooldown', () => {
    expect(at('a', 'gunner', [])).toBe(3);
    expect(at('a', 'gunner', sent(...some(3)))).toBe(0);
    expect(at('a', 'gunner', sent(...some(3), 'a:gunner'))).toBe(5);
  });

  it('with the game’s numbers the second soldier can be an Engineer, the third a Medic', () => {
    const t = DEFAULT_TUNING.cooldowns;
    const real = (role: RoleId, who: Sent[]) => cooldownLeft(map, 'a', who, t, role, undefined);
    expect(real('engineer', [])).toBe(1);
    expect(real('engineer', sent('a:rifleman'))).toBe(0);
    expect(real('medic', sent('a:rifleman', 'a:engineer'))).toBe(0);
  });

  it('counts from when a point was taken, however late that was', () => {
    const who = sent(...some(40));
    expect(at('f', 'tank', who, { cp: 'S40' })).toBe(5);
    expect(at('f', 'tank', who, { cp: 'S38' })).toBe(3);
    // Taken in the life being played.
    expect(at('f', 'tank', who)).toBe(5);
    expect(at('f', 'rifleman', who)).toBe(0);
  });

  it('a point starts over only when it was lost and taken again', () => {
    const ours: CaptureTruth[] = [
      { pointId: 'cp', stage: 'ours', tick: 900, by: ['S1'], observedInAttempt: 1 },
    ];
    const first = takenAfter(undefined, ours, sent(...some(10)));
    expect(first).toEqual({ cp: 'S10' });
    expect(takenAfter(first, ours, sent(...some(12)))).toEqual(first);
    const lost = takenAfter(first, [], sent(...some(13)));
    expect(takenAfter(lost, ours, sent(...some(14)))).toEqual({ cp: 'S14' });
  });
});
