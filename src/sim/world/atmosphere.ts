import { WEATHER_TUNING } from '../../content/tuning';
import { toMeters } from '../../content/units';
import { hash01 } from '../core/hash';
import { secondsToTicks, TICKS_PER_SECOND, type Tick } from '../core/time';
import type { Vec2 } from '../core/vec';
import { rayCircle, rayRect } from './collision';
import { litAt, type FireScape } from './fire-view';
import { rectContains, type FogBank, type MapDef, type Rect, type Weather } from './map';

/** Lightweight context shared by the renderer, aim assist and the simulation. */
export interface Atmosphere {
  map: Pick<MapDef, 'mist' | 'weather' | 'roofs'>;
  tick: Tick;
  /** (PHASE26, [D225]) What's burning: it lights up fog and rain, and burnt bush hides nobody. */
  fire?: FireScape | undefined;
}

const fogCache = new WeakMap<Weather, { tick: Tick; banks: readonly FogBank[] }>();
const NO_BANKS: readonly FogBank[] = [];

/** Move slowly on the battle clock so a replay and the sim see the same banks. */
export function fogBanksAt(weather: Weather | undefined, tick: Tick): readonly FogBank[] {
  if (weather?.kind !== 'fog') return NO_BANKS;
  const cached = fogCache.get(weather);
  if (cached?.tick === tick) return cached.banks;
  const { driftRadius, driftSeconds } = WEATHER_TUNING;
  const angle = (2 * Math.PI * tick) / (driftSeconds * TICKS_PER_SECOND);
  const banks = weather.banks.map((bank, i) => ({
    x: bank.x + driftRadius * Math.sin(angle + i * 2.4),
    y: bank.y + driftRadius * 0.55 * Math.sin(angle * 0.87 + i * 1.7),
    radius: bank.radius,
  }));
  fogCache.set(weather, { tick, banks });
  return banks;
}

export function isRaining(weather: Weather | undefined): boolean {
  return weather?.kind === 'rain' || weather?.kind === 'thunderstorm';
}

const lightningInterval = secondsToTicks(WEATHER_TUNING.lightningIntervalSeconds);
const lightningFirst = secondsToTicks(WEATHER_TUNING.lightningFirstSeconds);
const lightningJitter = secondsToTicks(WEATHER_TUNING.lightningJitterSeconds);
const flashTicks = secondsToTicks(WEATHER_TUNING.lightningFlashSeconds);
const thunderTicks = secondsToTicks(WEATHER_TUNING.thunderMaskSeconds);
const strikeCache = new WeakMap<Weather, { slot: number; strike: Tick }>();

/** Each interval has one seeded strike. Only the latest interval can still have active effects. */
export function lightningAge(weather: Weather | undefined, tick: Tick): Tick {
  if (weather?.kind !== 'thunderstorm' || tick < 0) return Infinity;
  const slot = Math.floor(tick / lightningInterval);
  let cached = strikeCache.get(weather);
  if (cached?.slot !== slot) {
    const jitter = Math.floor(hash01(`lightning:${weather.seed}:${slot}`) * lightningJitter);
    const scheduled = slot * lightningInterval + lightningFirst + jitter;
    cached = { slot, strike: slot === 0 ? (weather.openingStrikeTick ?? scheduled) : scheduled };
    strikeCache.set(weather, cached);
  }
  return tick >= cached.strike ? tick - cached.strike : Infinity;
}

export function lightningLight(weather: Weather | undefined, tick: Tick): number {
  return Math.max(0, 1 - lightningAge(weather, tick) / flashTicks);
}

export function weatherSight(weather: Weather | undefined, tick: Tick): number {
  return 1 + (WEATHER_TUNING.lightningSight - 1) * lightningLight(weather, tick);
}

export function weatherHearing(weather: Weather | undefined, tick: Tick): number {
  if (lightningAge(weather, tick) < thunderTicks) return WEATHER_TUNING.thunderHearing;
  return isRaining(weather) ? WEATHER_TUNING.rainHearing : 1;
}

export function roofAt(map: Pick<MapDef, 'roofs'>, point: Vec2): Rect | undefined {
  return map.roofs?.find((roof) => rectContains(roof, point));
}

export function canSeeUnderRoof(map: Pick<MapDef, 'roofs'>, from: Vec2, to: Vec2): boolean {
  return (
    !roofAt(map, to) ||
    !!map.roofs?.some((roof) => rectContains(roof, from) && rectContains(roof, to))
  );
}

export function snowDepth(map: Pick<MapDef, 'weather'>, tick: Tick): number {
  if (map.weather?.kind !== 'snow') return 0;
  const { snowInitialDepth, snowFullSeconds } = WEATHER_TUNING;
  return (
    snowInitialDepth +
    (1 - snowInitialDepth) * Math.min(1, Math.max(0, tick) / secondsToTicks(snowFullSeconds))
  );
}

export function atmosphericTransmission(
  from: Vec2,
  to: Vec2,
  atmosphere: Atmosphere | undefined,
  mistAttenuation: number,
  fogAttenuation: number,
): number {
  if (!atmosphere) return 1;
  const { map, tick } = atmosphere;
  if (!map.mist?.length && !map.weather) return 1;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const distance = Math.hypot(dx, dy);
  if (distance === 0) return 1;
  const forward = { x: dx / distance, y: dy / distance };
  const back = { x: -forward.x, y: -forward.y };
  const roofSpans: [number, number][] = [];
  for (const roof of map.roofs ?? []) {
    const entry = rayRect(from, forward, roof);
    const reverse = rayRect(to, back, roof);
    if (entry !== null && reverse !== null && entry < distance - reverse) {
      roofSpans.push([entry, distance - reverse]);
    }
  }
  roofSpans.sort((a, b) => a[0] - b[0]);
  const exposed = (entry: number, reverse: number | null) => {
    if (reverse === null) return 0;
    const end = distance - reverse;
    let remaining = Math.max(0, end - entry);
    let start = entry;
    for (const [a, b] of roofSpans) {
      if (a >= end) break;
      const sheltered = Math.min(b, end) - Math.max(a, start);
      if (sheltered > 0) {
        remaining -= sheltered;
        start = Math.min(b, end);
      }
    }
    return Math.max(0, remaining);
  };

  const wet = isRaining(map.weather)
    ? WEATHER_TUNING.rainAttenuationPerMeter
    : map.weather?.kind === 'snow'
      ? WEATHER_TUNING.snowAttenuationPerMeter
      : 0;
  let attenuation = wet * toMeters(exposed(0, 0));
  for (const rect of map.mist ?? []) {
    const entry = rayRect(from, forward, rect);
    if (entry !== null && entry < distance) {
      attenuation += mistAttenuation * exposed(entry, rayRect(to, back, rect));
    }
  }
  for (const bank of fogBanksAt(map.weather, tick)) {
    const entry = rayCircle(from, forward, bank, bank.radius);
    if (entry !== null && entry < distance) {
      attenuation += fogAttenuation * exposed(entry, rayCircle(to, back, bank, bank.radius));
    }
  }
  // (PHASE26, [D225]) Someone lit up by a fire shows through most of it.
  const { fire } = atmosphere;
  if (fire && attenuation > 0) attenuation *= 1 - fire.view.light.clears * litAt(fire, to);
  return Math.exp(-attenuation);
}
