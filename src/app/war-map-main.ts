/** `?scene=map`: the campaign map as a page of its own, where a battle picked on it leads back to. */
import { WW2_CAMPAIGN } from '../content/campaigns';
import { str } from '../content/strings';
import { genMissionId } from '../gen/mission-id';
import { parseBests } from '../ui/results/results-model';
import { openWarMap } from '../ui/warmap/war-map';
import { warMapModel, type WarMapModel } from '../ui/warmap/war-map-model';
import { openMainMenu, openMissionBattle } from './campaign-storage';
import { readMissionRuns, type MissionRun } from './mission-runs';

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function currentWarMap(runs: readonly MissionRun[]): WarMapModel {
  return warMapModel(
    WW2_CAMPAIGN,
    (id) => parseBests(storage()?.getItem(`aoo:bests:${id}`) ?? null).fastestTicks,
    runs.map((r) => r.id),
  );
}

export async function startWarMap(host: HTMLElement): Promise<void> {
  document.title = str(WW2_CAMPAIGN.nameKey);
  const runs = await readMissionRuns(storage());
  openWarMap(host, {
    campaign: WW2_CAMPAIGN,
    model: currentWarMap(runs),
    backLabel: str('hub.back'),
    onBack: openMainMenu,
    onPlay: (m, fresh) => openMissionBattle(m.id, fresh),
    onRandom: () => openMissionBattle(genMissionId(Math.floor(Math.random() * 1e9)), true),
  });
}
