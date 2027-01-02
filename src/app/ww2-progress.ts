/**
 * How far you are in the WW2 campaign: the battles won since it was last started. Best times are
 * kept elsewhere, so restarting doesn't touch them.
 */
import { WW2_CAMPAIGN } from '../content/campaigns';
import { clearMissions } from '../persistence/mission-store';
import { EMPTY_ROSTER, parseRoster, type Roster } from '../timeline/veterans';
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

/** Everyone who lived through a won battle of this campaign. */
export function readWw2Roster(storage: ProgressStorage = browserStorage()): Roster {
  try {
    const raw = storage.getItem(KEY);
    return parseRoster((JSON.parse(raw ?? '{}') as { veterans?: unknown }).veterans);
  } catch {
    return EMPTY_ROSTER;
  }
}

/** Whether this battle still counts: one you've won is a skirmish when played again. */
export function countsForWw2(id: string, storage: ProgressStorage = browserStorage()): boolean {
  return inCampaign(id) && !readWw2Won(storage).includes(id);
}

function write(won: readonly string[], veterans: Roster, storage: ProgressStorage): void {
  try {
    storage.setItem(KEY, JSON.stringify({ won, veterans }));
  } catch {
    // No storage (private mode): just this page.
  }
}

export function winWw2Mission(
  id: string,
  storage: ProgressStorage = browserStorage(),
  veterans: Roster = readWw2Roster(storage),
): void {
  if (countsForWw2(id, storage)) write([...readWw2Won(storage), id], veterans, storage);
}

export async function restartWw2(storage: ProgressStorage = browserStorage()): Promise<void> {
  write([], EMPTY_ROSTER, storage);
  await clearMissions(await openBestStore(), inCampaign);
}
