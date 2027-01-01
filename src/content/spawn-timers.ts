/**
 * Spawn timers: how long a class or vehicle is away from a spawn point after one of it was sent
 * from there. Every spawn point keeps its own, so holding more places means sending more.
 * Equipment makes the wait longer or shorter.
 */
import type { RoleId } from '../contracts/mission';
import type { MapDef, SpawnPointDef } from '../sim/world/map';
import { parseKit, parseRig, rosterKey } from './loadouts';
import type { Tuning } from './tuning';

/** The seconds the role's timer runs for, before any map's own rules. */
export function baseTimerSeconds(roleId: RoleId | undefined, t: Tuning['spawnTimers']): number {
  return Math.max(0, t.seconds[rosterKey(roleId)] + equipmentSeconds(roleId, t));
}

function equipmentSeconds(roleId: RoleId | undefined, t: Tuning['spawnTimers']): number {
  const kit = parseKit(roleId);
  if (kit) {
    return (
      (t.weapon[kit.weapon] ?? 0) +
      (t.armor[kit.armor] ?? 0) +
      kit.gear.reduce((sum, g) => sum + (t.gear[g] ?? 0), 0)
    );
  }
  const rig = parseRig(roleId);
  return rig ? (t.vehicleWeapon[rig.weapon] ?? 0) + (t.body[rig.body] ?? 0) : 0;
}

/** The seconds it runs for here: the spawn point's own rules win over the mission's. */
export function timerSeconds(
  roleId: RoleId | undefined,
  t: Tuning['spawnTimers'],
  map: Pick<MapDef, 'spawnTimers'>,
  sp?: Pick<SpawnPointDef, 'timers'>,
): number {
  const key = rosterKey(roleId);
  const own = sp?.timers?.seconds?.[key] ?? map.spawnTimers?.seconds?.[key];
  const seconds =
    own === undefined
      ? baseTimerSeconds(roleId, t)
      : Math.max(0, own + equipmentSeconds(roleId, t));
  return seconds * (sp?.timers?.scale ?? map.spawnTimers?.scale ?? 1) * t.scale;
}

/** Whether everyone can be sent the moment the point opens, or has to wait a full timer first. */
export function startsReady(
  map: Pick<MapDef, 'spawnTimers'>,
  sp: Pick<SpawnPointDef, 'timers' | 'kind'>,
): boolean {
  return sp.timers?.startReady ?? map.spawnTimers?.startReady ?? sp.kind === 'capture';
}
