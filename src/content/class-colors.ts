/** What colors each class wears. Pure; `ui/settings/class-colors-store.ts` remembers the picks. */
import type { ClassId, RoleId } from '../contracts/mission';
import { ARMY_PRESETS, PAINT_SLOTS, type ArmyColors } from './army-colors';
import { CLASSES, parseKit } from './loadouts';

export type ClassColors = Record<ClassId, ArmyColors>;

export const DEFAULT_COLORS: ArmyColors = ARMY_PRESETS.olive;

/** Reads saved picks. Anything missing or damaged falls back to the default for that class. */
export function parseClassColors(saved: unknown): ClassColors {
  const all = (typeof saved === 'object' && saved ? saved : {}) as Record<string, unknown>;
  return Object.fromEntries(
    CLASSES.map(({ id }) => {
      const own = all[id] as Partial<ArmyColors> | null | undefined;
      const good = PAINT_SLOTS.every((slot) => {
        const c = own?.[slot];
        return Number.isInteger(c) && c! >= 0 && c! <= 0xffffff;
      });
      return [id, good ? { ...(own as ArmyColors) } : { ...DEFAULT_COLORS }];
    }),
  ) as ClassColors;
}

/** Soldiers without a class (basic training, the arena) dress as Infantry. */
export const classOf = (roleId: RoleId | undefined): ClassId =>
  parseKit(roleId)?.classId ?? 'infantry';

export const sameColors = (a: ArmyColors, b: ArmyColors): boolean =>
  PAINT_SLOTS.every((slot) => a[slot] === b[slot]);
