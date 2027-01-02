/**
 * Cooldowns: how many others have to be sent before a class or vehicle can come to a spawn point
 * again. Counted in soldiers, not time, so nobody gets a tank by waiting for it.
 */
import type { RoleId } from '../contracts/mission';
import type { MapDef, SpawnPointDef } from '../sim/world/map';
import { parseKit, parseRig, rosterKey } from './loadouts';
import type { Tuning } from './tuning';

/** The class's whole cooldown: 7 means every 8th soldier can be one. */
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
  return Math.max(0, Math.round((spawns + equipment(roleId, t)) * scale));
}

function equipment(roleId: RoleId | undefined, t: Tuning['cooldowns']): number {
  const kit = parseKit(roleId);
  if (kit) return (t.weapon[kit.weapon] ?? 0) + (t.armor[kit.armor] ?? 0);
  const rig = parseRig(roleId);
  return rig ? (t.vehicleWeapon[rig.weapon] ?? 0) + (t.body[rig.body] ?? 0) : 0;
}
