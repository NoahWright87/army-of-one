import { expect, it } from 'vitest';
import { parseWorldMissionId, worldMissionId } from '../mission-id';
import { generateWeather, weatherForLevel } from '../weather';

it('rolls all four campaign weather conditions deterministically', () => {
  const rolls = () => Array.from({ length: 100 }, (_, level) => weatherForLevel(39, level));
  expect(rolls()).toEqual(rolls());
  expect(new Set(rolls())).toEqual(new Set([undefined, 'fog', 'rain', 'thunderstorm']));
});

it.each(['fog', 'rain', 'thunderstorm'] as const)('preserves %s in mission IDs', (weather) => {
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
});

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
