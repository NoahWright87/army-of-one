/**
 * How a won campaign level went, from its final truth: who spawned, who died and who survived.
 * Pure.
 */
import { rosterKey } from '../content/loadouts';
import type { MissionState } from '../contracts/mission';
import type { LevelResult, RoleCounts } from './campaign';

export interface LevelResultInput {
  level: number;
  mission: MissionState;
}

/** The result of a completed mission (null if it isn't complete). */
export function levelResult({ level, mission }: LevelResultInput): LevelResult | null {
  const win = mission.completed?.tick;
  if (win === undefined) return null;
  // Every soldier who spawned by the win and wasn't dead by then survives, O's included.
  const lanes = new Map(mission.lanes.map((l) => [l.soldierId, l]));
  const survivors: RoleCounts = {};
  let spawned = 0;
  let lost = 0;
  for (const s of mission.soldiers) {
    const lane = lanes.get(s.id);
    if (lane?.end.kind === 'neverSpawned' || s.spawnTick > win) continue;
    spawned++;
    if (lane?.end.kind === 'death' && lane.end.tick <= win) {
      lost++;
      continue;
    }
    const key = rosterKey(s.roleId);
    survivors[key] = (survivors[key] ?? 0) + 1;
  }
  return { level, battleTicks: win, spawned, lost, survivors };
}
