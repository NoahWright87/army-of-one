/**
 * How far you are in the WW2 campaign: the battles won since it was last started. Best times are
 * kept elsewhere, so restarting doesn't touch them.
 */
import { WW2_CAMPAIGN } from '../content/campaigns';
import { clearMissions } from '../persistence/mission-store';
import { parseBests } from '../ui/results/results-model';
import { browserStorage } from './storage';
import { openBestStore } from './storage/indexeddb-store';

const KEY = 'army-of-one.ww2.v1';
const inCampaign = (id: string) => WW2_CAMPAIGN.missions.some((m) => m.id === id);

export type ProgressStorage = Pick<Storage, 'getItem' | 'setItem'>;

export function readWw2Won(storage: ProgressStorage = browserStorage()): string[] {
  try {
    const raw = storage.getItem(KEY);
    if (raw !== null) {
      const won = (JSON.parse(raw) as { won?: unknown }).won;
      return Array.isArray(won) ? won.filter((x): x is string => typeof x === 'string') : [];
    }
    // Battles won before there was a campaign count.
    return WW2_CAMPAIGN.missions
      .map((m) => m.id)
      .filter((id) => parseBests(storage.getItem(`aoo:bests:${id}`)).fastestTicks !== undefined);
  } catch {
    return [];
  }
}

function write(won: readonly string[], storage: ProgressStorage): void {
  try {
    storage.setItem(KEY, JSON.stringify({ won }));
  } catch {
    // No storage (private mode): just this page.
  }
}

export function winWw2Mission(id: string, storage: ProgressStorage = browserStorage()): void {
  if (inCampaign(id)) write([...new Set([...readWw2Won(storage), id])], storage);
}

export async function restartWw2(storage: ProgressStorage = browserStorage()): Promise<void> {
  write([], storage);
  await clearMissions(await openBestStore(), inCampaign);
}
