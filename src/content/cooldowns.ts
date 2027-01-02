/**
 * Cooldowns: how many others have to be sent before a class or vehicle can come to a spawn point
 * again. Counted in soldiers, not time, so nobody gets a tank by waiting for it.
 */
import type { RoleId } from '../contracts/mission';
import type { MapDef, SpawnPointDef } from '../sim/world/map';
import {
  parseKit,
  parseRig,
  rosterKey,
  startLoadout,
  startRig,
  type Loadout,
  type Rig,
} from './loadouts';
import type { Tuning } from './tuning';

/** The class's whole cooldown: 3 means every 4th soldier can be one. */
export function cooldownOf(
  roleId: RoleId | undefined,
  t: Tuning['cooldowns'],
  map?: Pick<MapDef, 'cooldowns'>,
  sp?: Pick<SpawnPointDef, 'cooldowns'>,
): number {
  const key = rosterKey(roleId);
  // Infantry can always come, whatever they carry: there must be someone to send.
  if (key === 'infantry') return 0;
  const spawns = sp?.cooldowns?.spawns?.[key] ?? map?.cooldowns?.spawns?.[key] ?? t.spawns[key];
  const scale = (sp?.cooldowns?.scale ?? map?.cooldowns?.scale ?? 1) * t.scale;
  if (spawns * scale <= 0) return 0;
  // At least 1: light gear mustn't make a special class as free as infantry.
  return Math.max(1, Math.round((spawns + equipment(roleId, t)) * scale));
}

/** What it carries, compared with what the class starts with. */
function equipment(roleId: RoleId | undefined, t: Tuning['cooldowns']): number {
  const kit = parseKit(roleId);
  if (kit) {
    const extra = (l: Loadout) => (t.weapon[l.weapon] ?? 0) + (t.armor[l.armor] ?? 0);
    return extra(kit) - extra(startLoadout(kit.classId));
  }
  const rig = parseRig(roleId);
  if (!rig) return 0;
  const extra = (r: Rig) => (t.vehicleWeapon[r.weapon] ?? 0) + (t.body[r.body] ?? 0);
  return extra(rig) - extra(startRig(rig.vehicle));
}
