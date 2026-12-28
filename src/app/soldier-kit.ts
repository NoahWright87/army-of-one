/** The soldier our sprites are made from: a page of the 3d-to-2d tool, in a new tab. */
import { SOLDIER_KIT_URL } from '../content/links';

export function openSoldierKit(): void {
  window.open(SOLDIER_KIT_URL, '_blank', 'noopener');
}
