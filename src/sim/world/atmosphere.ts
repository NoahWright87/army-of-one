import { WEATHER_TUNING } from '../../content/tuning';
import { toMeters } from '../../content/units';
import { hash01 } from '../core/hash';
import { secondsToTicks, TICKS_PER_SECOND, type Tick } from '../core/time';
import type { Vec2 } from '../core/vec';
import { rayCircle, rayRect } from './collision';
import type { FogBank, MapDef, Weather } from './map';

/** Lightweight context shared by the renderer, aim assist and the simulation. */
export interface Atmosphere {
  map: Pick<MapDef, 'mist' | 'weather'>;
  tick: Tick;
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
  const crossed = (entry: number, reverse: number | null) =>
    reverse === null ? 0 : Math.max(0, distance - entry - reverse);

  let attenuation = isRaining(map.weather)
    ? WEATHER_TUNING.rainAttenuationPerMeter * toMeters(distance)
    : 0;
  for (const rect of map.mist ?? []) {
    const entry = rayRect(from, forward, rect);
    if (entry !== null && entry < distance) {
      attenuation += mistAttenuation * crossed(entry, rayRect(to, back, rect));
    }
  }
  for (const bank of fogBanksAt(map.weather, tick)) {
    const entry = rayCircle(from, forward, bank, bank.radius);
    if (entry !== null && entry < distance) {
      attenuation += fogAttenuation * crossed(entry, rayCircle(to, back, bank, bank.radius));
    }
  }
  return Math.exp(-attenuation);
}
