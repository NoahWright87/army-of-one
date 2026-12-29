/** Every map the game knows, by id (PHASE05-a). Pure data, shared by the app, workers and tools. */
import type { MapDef } from '../../sim/world/map';
import { MISSION_03 } from './mission-03';
import { MISSION_04 } from './mission-04';
import { MISSION_05 } from './mission-05';
import { MISSION_NORMANDY } from './normandy';
import { MISSION_OMAHA } from './omaha';
import { MISSION_PEGASUS } from './pegasus';
import { TEST_RANGE } from './test-range';
import { BASIC_TRAINING } from './basic-training';
import { ARRIVALS_TEST } from './arrivals-test';
import { FIRE_RANGE } from './fire-range';
import { ELEVATION_LOOK } from './elevation-look';
import { SNIPER_RANGE } from './sniper-range';
import { SUBURB } from './suburb';

/**
 * Playable missions, in title-screen order. [D31]: Breach is the template and the default;
 * mission-01/02 were removed. (07-c) Compound is a proof of concept for indoor cover ([D38]).
 * (PHASE12-b) Armored Push: the long vehicle mission ([D69]). Normandy: Utah Beach, the first
 * mission after a real battle ([D255]). Omaha Beach: the first of the
 * D-Day series ([D270]). Pegasus Bridge: gliders, then tanks ([D273]).
 */
export const MISSIONS: readonly MapDef[] = [
  MISSION_03,
  MISSION_04,
  MISSION_05,
  MISSION_NORMANDY,
  MISSION_OMAHA,
  MISSION_PEGASUS,
];

/** (06-a) The mission a fresh game plays ([D27], [D28], [D31]). */
export const DEFAULT_MISSION: MapDef = MISSION_03;

/**
 * (PHASE18) Basic training: playable by id, not listed with the missions. (PHASE25) Arrivals: one
 * spawn of each arrival kind, for testing (`?mission=arrivals&go=1`). (PHASE26) Fire range:
 * ground, bushes and drums to burn (`?mission=fire-range&go=1`). Sniper range: a hill, and
 * foes behind cover to shoot from it (`?mission=sniper-range&go=1`). Elevation: what painted
 * heights look like (`?mission=elevation&go=1`). Suburb: houses
 * from real floor plans (`?mission=suburb&go=1`).
 */
const HIDDEN: readonly MapDef[] = [
  BASIC_TRAINING,
  ARRIVALS_TEST,
  FIRE_RANGE,
  SNIPER_RANGE,
  ELEVATION_LOOK,
  SUBURB,
];

const ALL: readonly MapDef[] = [...MISSIONS, ...HIDDEN, TEST_RANGE];

/**
 * (PHASE13-a) Maps made at runtime, e.g. the block editor's Play map. The app registers them
 * before the game starts; the same code then finds them like any other map.
 */
const RUNTIME: MapDef[] = [];

export function registerMap(map: MapDef): void {
  const i = RUNTIME.findIndex((m) => m.id === map.id);
  if (i >= 0) RUNTIME[i] = map;
  else RUNTIME.push(map);
}

export function findMap(id: string): MapDef | undefined {
  return ALL.find((m) => m.id === id) ?? RUNTIME.find((m) => m.id === id);
}

/**
 * The mission to play: `id` if it names a playable mission, else the default (mission-03). A
 * remembered or linked id of a removed mission (mission-01/02) falls back here too ([D31]).
 */
export function missionOrDefault(id: string | null | undefined): MapDef {
  return (
    MISSIONS.find((m) => m.id === id) ??
    HIDDEN.find((m) => m.id === id) ??
    RUNTIME.find((m) => m.id === id) ??
    DEFAULT_MISSION
  );
}
