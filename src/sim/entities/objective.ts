import type { Tuning } from '../../content/tuning';
import type { ObjectiveDef } from '../world/map';

export interface ObjectiveEntity {
  id: string;
  hp: number;
  destroyed: boolean;
  /** (HQ range) Tick of the last damage, for regenerating targets. */
  hitAt?: number;
}

export function createObjectives(defs: readonly ObjectiveDef[], tuning: Tuning): ObjectiveEntity[] {
  return defs.map((d) => ({ id: d.id, hp: objectiveMaxHp(d, tuning), destroyed: false }));
}

export function objectiveMaxHp(def: ObjectiveDef, tuning: Tuning): number {
  return def.maxHp ?? tuning.objective.maxHp;
}

export function objectiveRadius(def: ObjectiveDef, tuning: Tuning): number {
  return def.radius ?? tuning.objective.radius;
}

/** Regenerating targets ([ObjectiveDef.regen]): wait, fill, then back to full. */
export function stepObjectiveRegen(
  defs: readonly ObjectiveDef[],
  objs: ObjectiveEntity[],
  tick: number,
  tuning: Tuning,
): void {
  const { waitSeconds, fillSeconds } = tuning.objective.regen;
  const done = Math.round((waitSeconds + fillSeconds) * 60);
  defs.forEach((d, i) => {
    const o = objs[i];
    if (!d.regen || !o || o.hitAt === undefined) return;
    if (tick - o.hitAt < done) return;
    o.hp = objectiveMaxHp(d, tuning);
    o.destroyed = false;
    delete o.hitAt;
  });
}

/** 0…1 while a regenerating target refills (shown as a ring), else null. */
export function objectiveRegenProgress(
  def: ObjectiveDef,
  o: ObjectiveEntity,
  tick: number,
  tuning: Tuning,
): number | null {
  if (!def.regen || o.hitAt === undefined) return null;
  const { waitSeconds, fillSeconds } = tuning.objective.regen;
  const t = (tick - o.hitAt) / 60 - waitSeconds;
  if (t <= 0) return null;
  return Math.min(1, t / fillSeconds);
}
