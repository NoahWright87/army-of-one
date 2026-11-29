import { expect, it } from 'vitest';
import { parseWorldMissionId, worldMissionId } from '../mission-id';
import { generateWeather, iceForLevel, weatherForLevel } from '../weather';

it('rolls all five campaign weather conditions deterministically', () => {
  const rolls = () => Array.from({ length: 100 }, (_, level) => weatherForLevel(39, level));
  expect(rolls()).toEqual(rolls());
  expect(new Set(rolls())).toEqual(new Set([undefined, 'fog', 'rain', 'thunderstorm', 'snow']));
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

it('keeps ice independent of snowfall and preserves either combination in mission IDs', () => {
  const levels = Array.from({ length: 100 }, (_, index) => index);
  expect(
    levels.some((level) => weatherForLevel(39, level) === 'snow' && iceForLevel(39, level)),
  ).toBe(true);
  expect(levels.some((level) => !weatherForLevel(39, level) && iceForLevel(39, level))).toBe(true);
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
