import {
  DEFAULT_SOLDIER_PALETTE,
  SOLDIER_COLORS,
  type SoldierColor,
  type SoldierPalette,
} from '../content/loadout-art';
import type { ClassId } from '../contracts/mission';

const KEY = 'aoo:soldier-palettes';
let stored: Partial<Record<ClassId, SoldierPalette>> | undefined;

function isColor(value: unknown): value is SoldierColor {
  return SOLDIER_COLORS.some((color) => color === value);
}

function palettes(): Partial<Record<ClassId, SoldierPalette>> {
  if (!stored) {
    try {
      const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
      stored = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    } catch {
      stored = {};
    }
  }
  return stored;
}

export function soldierPalette(id?: ClassId): SoldierPalette {
  const value = id && palettes()[id];
  return Array.isArray(value) && isColor(value[0]) && isColor(value[1])
    ? value
    : DEFAULT_SOLDIER_PALETTE;
}

export function setSoldierPalette(id: ClassId, palette: SoldierPalette): void {
  palettes()[id] = palette;
  try {
    localStorage.setItem(KEY, JSON.stringify(palettes()));
  } catch {
    // Keep the choices for the current session when storage is unavailable.
  }
}
