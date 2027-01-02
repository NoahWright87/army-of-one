import { cooldownOf } from '../content/cooldowns';
import { rosterKey } from '../content/loadouts';
import type { Tuning } from '../content/tuning';
import type { RoleId, SoldierRecord, SpawnOption } from '../contracts/mission';
import { compareIds } from '../sim/core/ids';
import type { MapDef } from '../sim/world/map';

/** Someone who was sent. Ids go up in the order of play, whenever in the battle they came. */
export type Sent = Pick<SoldierRecord, 'id' | 'spawnPointId' | 'roleId'>;

/** How a class stands at a spawn option. */
export interface RoleStatus {
  /** Its own arrival (a vehicle waits for a gap in the traffic); null: it can't come here. */
  option: Extract<SpawnOption, { kind: 'new' }> | null;
  /** How many others have to be sent first; 0: ready. */
  left: number;
  /** Its whole cooldown here. */
  cooldown: number;
}

/**
 * How many more soldiers have to be sent before `roleId` can come to this spawn point; 0: now.
 * Everyone sent anywhere counts, but only sending the class from here starts its cooldown here:
 * that's why a second spawn point brings more of them. Carrying on as an O sends nobody.
 */
export function cooldownLeft(
  map: MapDef,
  spawnPointId: string,
  sent: readonly Sent[],
  t: Tuning['cooldowns'],
  roleId: RoleId,
): number {
  const key = rosterKey(roleId);
  // A mission without infantry has nobody to fill in with: you'd be stuck.
  if (map.roles && !map.roles.some((r) => rosterKey(r) === 'infantry')) return 0;
  const sp = map.spawnPoints.find((p) => p.id === spawnPointId);
  let cooling = !(sp?.cooldowns?.startReady ?? map.cooldowns?.startReady ?? false);
  let since = 0;
  for (const s of [...sent].sort((a, b) => compareIds(a.id, b.id))) {
    if (s.spawnPointId === spawnPointId && rosterKey(s.roleId) === key) {
      cooling = true;
      since = 0;
    } else since++;
  }
  return cooling ? Math.max(0, cooldownOf(roleId, t, map, sp) - since) : 0;
}
