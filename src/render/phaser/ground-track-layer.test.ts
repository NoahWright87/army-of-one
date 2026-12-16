import { expect, it } from 'vitest';
import { secondsToTicks } from '../../sim/core/time';
import type { GroundTrackEvent } from '../../sim/events';
import type { MapDef } from '../../sim/world/map';
import { trackAlpha } from './ground-track-layer';

it('fades on the battle clock and expires sooner outdoors in rain or snow', () => {
  const map: MapDef = {
    id: 'track-test',
    nameKey: 'track-test',
    width: 100,
    height: 100,
    walls: [],
    water: [],
    spawnPoints: [],
  };
  const mark: GroundTrackEvent = {
    kind: 'groundTrack',
    tick: 12,
    by: 'S1',
    x: 50,
    y: 50,
    angle: 0,
    style: 'boot',
    surface: 'G',
  };
  const tick = mark.tick + secondsToTicks(8);
  const rain = { ...map, weather: { kind: 'rain' as const, seed: 0 } };
  const snow = { ...map, weather: { kind: 'snow' as const } };
  const clearAlpha = trackAlpha(map, mark, tick);
  expect(trackAlpha(map, mark, mark.tick)).toBeGreaterThan(clearAlpha);
  expect(trackAlpha(map, mark, mark.tick - 1)).toBe(0);
  expect(trackAlpha(rain, mark, tick)).toBeLessThan(clearAlpha);
  expect(trackAlpha(snow, mark, tick)).toBe(0);
  expect(trackAlpha({ ...rain, roofs: [{ x: 0, y: 0, w: 100, h: 100 }] }, mark, tick)).toBe(
    clearAlpha,
  );
});
