import { GENERATED_MAP_REV } from '../gen/assemble';
import { parseGenMissionId } from '../gen/mission-id';
import { MISSIONS } from '../content/maps';
import { str, strDynamic } from '../content/strings';
import { missionsInProgress } from '../persistence/mission-store';
import { openBestStore } from './storage/indexeddb-store';

/** ([D269]) A mission with a saved run you could carry on with. */
export interface MissionRun {
  id: string;
  label: string;
}

/** Every such mission, the one played last first. */
export async function readMissionRuns(storage: Storage | null): Promise<MissionRun[]> {
  const saves = await missionsInProgress(await openBestStore());
  const last = storage?.getItem('army-of-one.mission');
  const own = (id: string, rev: number) =>
    saves.some((s) => s.missionId === id && s.mapRev === rev);
  const runs = MISSIONS.filter((m) => own(m.id, m.rev ?? 0)).map((m) => ({
    id: m.id,
    label: strDynamic(m.nameKey),
  }));
  // A random mission isn't on the list, so only the latest one can be carried on.
  if (last && parseGenMissionId(last) && own(last, GENERATED_MAP_REV)) {
    runs.push({ id: last, label: str('hub.btn.random') });
  }
  return runs.sort((a, b) => Number(b.id === last) - Number(a.id === last));
}
