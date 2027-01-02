import { cooldownOf } from '../content/cooldowns';
import { rosterKey, veteranOf } from '../content/loadouts';
import type { Tuning } from '../content/tuning';
import type {
  CaptureTruth,
  MissionState,
  RoleId,
  SoldierRecord,
  SpawnOption,
} from '../contracts/mission';
import { compareIds } from '../sim/core/ids';
import type { MapDef } from '../sim/world/map';
import { oursTicks } from './captures';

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
 * The first of each class comes sooner. On a captured point that count starts when it's taken
 * (`taken`), or whoever takes one late could send everything there at once.
 */
export function cooldownLeft(
  map: MapDef,
  spawnPointId: string,
  sent: readonly Sent[],
  t: Tuning['cooldowns'],
  roleId: RoleId,
  taken: MissionState['takenAfter'],
): number {
  // A veteran is always ready, once: whoever asks knows who has been sent already.
  if (veteranOf(roleId)) return 0;
  const key = rosterKey(roleId);
  // A mission without infantry has nobody to fill in with: you'd be stuck.
  if (map.roles && !map.roles.some((r) => rosterKey(r) === 'infantry')) return 0;
  const sp = map.spawnPoints.find((p) => p.id === spawnPointId);
  const whole = cooldownOf(roleId, t, map, sp);
  const first = sp?.cooldowns?.first ?? map.cooldowns?.first ?? t.first;
  const captured = sp?.kind === 'capture' && sp.capturePointId !== undefined;
  // Not in `taken`: it was taken just now, in this very life.
  const since = captured ? taken?.[sp.capturePointId!] : undefined;
  let need = Math.ceil(whole * first);
  let count = 0;
  for (const s of [...sent].sort((a, b) => compareIds(a.id, b.id))) {
    if (captured && (since === undefined || compareIds(s.id, since) <= 0)) continue;
    if (s.spawnPointId === spawnPointId && rosterKey(s.roleId) === key) {
      need = whole;
      count = 0;
    } else count++;
  }
  return Math.max(0, need - count);
}

/** `takenAfter` once the captures have changed: a point keeps its start until it's lost again. */
export function takenAfter(
  before: MissionState['takenAfter'],
  captures: readonly CaptureTruth[],
  soldiers: readonly Pick<SoldierRecord, 'id'>[],
): NonNullable<MissionState['takenAfter']> {
  const last = soldiers
    .map((s) => s.id)
    .sort(compareIds)
    .at(-1);
  const out: NonNullable<MissionState['takenAfter']> = {};
  for (const pointId of oursTicks(captures).keys()) {
    const from = before?.[pointId] ?? last;
    if (from !== undefined) out[pointId] = from;
  }
  return out;
}
