/**
 * ([D238]) The weapon lab's changed numbers, in localStorage. They count in every battle on this
 * device (like F2's sim tuning, and on top of it) until they're put back.
 */
import { cleanChanges, type StatChanges } from '../ui/weapon-lab/weapon-lab-model';

const KEY = 'army-of-one.weapon-stats.v1';
let current: StatChanges | null = null;

export function readWeaponStats(): StatChanges {
  if (current) return current;
  try {
    current = cleanChanges(JSON.parse(localStorage.getItem(KEY) ?? 'null'));
  } catch {
    current = {};
  }
  return current;
}

export function writeWeaponStats(changes: StatChanges): void {
  current = changes;
  try {
    if (Object.keys(changes).length) localStorage.setItem(KEY, JSON.stringify(changes));
    else localStorage.removeItem(KEY);
  } catch {
    // No storage (private mode): the numbers last this page only.
  }
}
