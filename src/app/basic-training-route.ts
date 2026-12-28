import { BOOT_CAMP_ID } from '../content/basic-training-id';
import { packedFromHash } from './share-route';

export const BT_DONE_KEY = 'aoo:bt:done';
export const BT_SENT_KEY = 'aoo:bt:sent';

/** Send a new player through Basic Training before loading the game or setting up HQ. */
export function firstVisitTraining(
  url: URL,
  storage: () => Pick<Storage, 'getItem' | 'setItem'>,
): URL | null {
  const params = url.searchParams;
  if (
    params.has('scene') ||
    (params.has('mission') && params.get('mission') !== BOOT_CAMP_ID) ||
    params.has('autoplay') ||
    params.has('stress') ||
    packedFromHash(url.hash)
  ) {
    return null;
  }
  try {
    const store = storage();
    if (store.getItem(BT_DONE_KEY) === '1' || store.getItem(BT_SENT_KEY) === '1') return null;
    store.setItem(BT_SENT_KEY, '1');
    // Came by a link to it: that was the first visit (or "Report to HQ" would lead back here).
    if (params.has('mission')) return null;
  } catch {
    return null;
  }
  const target = new URL(url);
  target.searchParams.set('mission', BOOT_CAMP_ID);
  target.searchParams.set('go', '1');
  return target;
}
