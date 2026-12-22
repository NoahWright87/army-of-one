/**
 * (PHASE26) The player's six loadouts, in localStorage: what the loadout screen edits, skirmishes
 * use, and a campaign copies at its first attack ([D227]).
 */
import { defaultLoadouts, kitsOf, parseLoadouts, type LoadoutSet } from '../content/loadouts';
import { rosterOf } from '../content/roles';
import type { MapDef } from '../sim/world/map';

const LOADOUTS_KEY = 'army-of-one.loadouts.v1';

/** The saved loadouts; anything missing, broken or no longer legal is made legal. */
export function readLoadouts(): LoadoutSet {
  try {
    return parseLoadouts(JSON.parse(localStorage.getItem(LOADOUTS_KEY) ?? 'null'));
  } catch {
    return defaultLoadouts();
  }
}

export function writeLoadouts(set: LoadoutSet): void {
  try {
    localStorage.setItem(LOADOUTS_KEY, JSON.stringify(kitsOf(set)));
  } catch {
    // No storage (private mode): the choice lasts this page only.
  }
}

/** A map to deploy on with your loadouts; one that brings its own roster keeps it. */
export function withRoster(map: MapDef, set: LoadoutSet = readLoadouts()): MapDef {
  return map.roles ? map : { ...map, roles: rosterOf(set) };
}
