/** The player's colors per class and vehicle: kept on this device, the same in every battle. */
import type { ArmyColors } from '../../content/army-colors';
import { parseClassColors, type ClassColors } from '../../content/class-colors';
import type { RosterKey } from '../../contracts/mission';

const KEY = 'army-of-one.class-colors.v1';
let colors: ClassColors | null = null;

function read(): ClassColors {
  if (!colors) {
    let saved: unknown = null;
    try {
      saved = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    } catch {
      // Blocked or damaged: the defaults.
    }
    colors = parseClassColors(saved);
  }
  return colors;
}

export const classColors = (id: RosterKey): ArmyColors => read()[id];

export function setClassColors(ids: readonly RosterKey[], next: ArmyColors): void {
  colors = { ...read(), ...Object.fromEntries(ids.map((id) => [id, { ...next }])) };
  try {
    localStorage.setItem(KEY, JSON.stringify(colors));
  } catch {
    // Still in use until the page closes.
  }
}
