import { WEATHER_TUNING } from '../content/tuning';
import { hash01 } from '../sim/core/hash';
import type { Weather, WeatherKind } from '../sim/world/map';

export type Climate = 'desert' | 'temperate' | 'winter';

export interface LevelConditions {
  weather?: WeatherKind;
  ice: boolean;
}

const CLIMATES: Record<Climate, { weather: readonly WeatherKind[]; canFreeze: boolean }> = {
  desert: { weather: ['rain', 'thunderstorm'], canFreeze: false },
  temperate: { weather: ['fog', 'rain', 'thunderstorm'], canFreeze: false },
  winter: { weather: ['fog', 'snow'], canFreeze: true },
};

const WEATHER_WEIGHTS: readonly (readonly [WeatherKind, number])[] = [
  ['fog', WEATHER_TUNING.fogChance],
  ['rain', WEATHER_TUNING.rainChance],
  ['thunderstorm', WEATHER_TUNING.thunderstormChance],
  ['snow', WEATHER_TUNING.snowChance],
];

/** Only count the tiles each region owns. Baked earth marks a desert, and snow or ice
 * marks a winter region. Sand alone qualifies when it covers most of the region. */
export function climatesForRegions(
  rows: readonly string[],
  width: number,
  owner: Int16Array,
  regions: number,
): Climate[] {
  const counts = Array.from({ length: regions }, () => ({ dry: 0, sand: 0, cold: 0, total: 0 }));
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const count = counts[owner[y * width + x]!];
      if (!count) continue;
      count.total++;
      const kind = row[x];
      if (kind === 'H') count.dry++;
      if (kind === 'S') count.sand++;
      if (kind === 'N' || kind === 'I') count.cold++;
    }
  });
  return counts.map(({ dry, sand, cold, total }) => {
    const desert = dry > 0 || sand * 2 > total ? dry + sand : 0;
    if (desert > 0 && desert >= cold) return 'desert';
    return cold > 0 ? 'winter' : 'temperate';
  });
}

/** Use independent hashes so weather and freezing do not affect map generation. */
export function conditionsForLevel(seed: number, level: number, climate: Climate): LevelConditions {
  const profile = CLIMATES[climate];
  let roll = hash01(`weather:${seed}:${level}`);
  let weather: WeatherKind | undefined;
  for (const [kind, weight] of WEATHER_WEIGHTS) {
    if (!profile.weather.includes(kind)) continue;
    if (roll < weight) {
      weather = kind;
      break;
    }
    roll -= weight;
  }
  const ice =
    profile.canFreeze &&
    (weather === undefined || weather === 'snow') &&
    hash01(`ice:${seed}:${level}`) < WEATHER_TUNING.iceChance;
  return { weather, ice };
}

export function generateWeather(kind: WeatherKind, key: string, w: number, h: number): Weather {
  if (kind === 'rain' || kind === 'snow') return { kind };
  if (kind === 'thunderstorm') return { kind, seed: key };
  const { bankSpacing, bankRadius } = WEATHER_TUNING;
  const cols = Math.max(1, Math.ceil(w / bankSpacing));
  const rows = Math.max(1, Math.ceil(h / bankSpacing));
  const banks = [];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const id = `${key}:${x}:${y}`;
      banks.push({
        x: ((x + 0.23 + 0.54 * hash01(`${id}:x`)) * w) / cols,
        y: ((y + 0.23 + 0.54 * hash01(`${id}:y`)) * h) / rows,
        radius: bankRadius * (0.8 + 0.4 * hash01(`${id}:size`)),
      });
    }
  }
  return { kind, banks };
}
