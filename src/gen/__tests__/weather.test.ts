import { expect, it } from 'vitest';
import { parseWorldMissionId, worldMissionId } from '../mission-id';
import { climatesForRegions, conditionsForLevel, generateWeather } from '../weather';

it('classifies owned ground without treating a sandy temperate shore as desert', () => {
  const ground = ['HHSSNNISSGDGSSSS', 'SHGGNIISSGGGWWWW'];
  const owner = Int16Array.from('0000111222223333000011122222....', (c) =>
    c === '.' ? -1 : Number(c),
  );
  expect(climatesForRegions(ground, 16, owner, 4)).toEqual([
    'desert',
    'winter',
    'temperate',
    'desert',
  ]);
  expect(climatesForRegions(['HN'], 2, Int16Array.of(0, 0), 1)).toEqual(['desert']);
});

const climateWeather = [
  { climate: 'desert', allowed: [undefined, 'rain', 'thunderstorm'] },
  { climate: 'temperate', allowed: [undefined, 'fog', 'rain', 'thunderstorm'] },
  { climate: 'winter', allowed: [undefined, 'fog', 'snow'] },
] as const;

it.each(climateWeather)('rolls only $climate weather deterministically', ({ climate, allowed }) => {
  const rolls = () =>
    Array.from({ length: 200 }, (_, level) => conditionsForLevel(39, level, climate));
  const outcomes = rolls();
  expect(outcomes).toEqual(rolls());
  expect(new Set(outcomes.map(({ weather }) => weather))).toEqual(new Set(allowed));
  expect(outcomes.some(({ ice }) => ice)).toBe(climate === 'winter');
  expect(outcomes.some(({ weather, ice }) => weather === 'fog' && ice)).toBe(false);
});

it.each(['fog', 'rain', 'thunderstorm', 'snow'] as const)(
  'preserves %s in mission IDs',
  (weather) => {
    const id = worldMissionId(39, 2, 500, { turns: 1, held: [1], weather });
    expect(parseWorldMissionId(id)).toEqual({
      seed: 39,
      level: 2,
      turns: 1,
      held: [1],
      budget: 500,
      weather,
    });
    expect(parseWorldMissionId('world-39-2')?.weather).toBeUndefined();
  },
);

it('generates deterministic fog banks and seeds storms per level', () => {
  const fog = generateWeather('fog', '39:2', 1000, 1500);
  expect(fog).toEqual(generateWeather('fog', '39:2', 1000, 1500));
  expect(fog.kind === 'fog' && fog.banks.length).toBeGreaterThan(4);
  expect(generateWeather('rain', '39:2', 1000, 1500)).toEqual({ kind: 'rain' });
  expect(generateWeather('thunderstorm', '39:2', 1000, 1500)).toEqual({
    kind: 'thunderstorm',
    seed: '39:2',
  });
});

it('freezes on clear and snowy winter days and preserves the mission IDs', () => {
  const winter = Array.from({ length: 200 }, (_, level) => conditionsForLevel(39, level, 'winter'));
  expect(winter.some(({ weather, ice }) => weather === 'snow' && ice)).toBe(true);
  expect(winter.some(({ weather, ice }) => weather === undefined && ice)).toBe(true);
  expect(
    parseWorldMissionId(worldMissionId(39, 2, undefined, { weather: 'snow', ice: true })),
  ).toEqual({
    seed: 39,
    level: 2,
    weather: 'snow',
    ice: true,
  });
  expect(parseWorldMissionId('world-39-2-ice')).toEqual({ seed: 39, level: 2, ice: true });
});
