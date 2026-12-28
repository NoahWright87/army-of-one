/** ([D299]) What the autopilot weighs when it picks a class, besides how the class has done so far. */
import type { RoleId } from '../contracts/mission';
import type { Vec2 } from '../sim/core/vec';
import { gunStats, isGun } from '../content/gun-stats';
import { baseRole, DEFAULT_ROLE, roleDef } from '../content/roles';
import type { AutopilotTuning, Tuning } from '../content/tuning';
import { rayRect } from '../sim/world/collision';
import type { MapDef } from '../sim/world/map';
import { wallGrid } from '../sim/world/rect-grid';

const RAYS = 16;

/** How far you can see, on average and up to `cap`, from the places this map is fought over. */
export function openGround(map: MapDef, cap: number): number {
  const places: Vec2[] = [
    ...(map.capturePoints ?? []).map((p) => p.position),
    ...(map.squads ?? []).flatMap((squad) => squad.members.map((m) => m.position)),
  ];
  if (!places.length) return cap;
  let sum = 0;
  for (const from of places) {
    for (let i = 0; i < RAYS; i++) {
      const angle = (i / RAYS) * Math.PI * 2;
      const dir = { x: Math.cos(angle), y: Math.sin(angle) };
      let clear = cap;
      for (const wall of wallGrid(map.walls).along(from, dir, cap)) {
        const hit = rayRect(from, dir, wall);
        if (hit !== null) clear = Math.min(clear, hit);
      }
      sum += clear;
    }
  }
  return sum / (places.length * RAYS);
}

/** 1 for a weapon that reaches across the ground here, less the shorter it falls. */
export function rangeFit(
  role: RoleId,
  open: number,
  tuning: Tuning,
  limits: AutopilotTuning,
): number {
  // A Shield walks in behind its shield: its pistol's range isn't what counts.
  if (baseRole(role) === 'shield') return 1;
  const weapon = roleDef(role).weapon;
  const reach = isGun(weapon)
    ? gunStats(tuning, weapon, role).range
    : weapon === 'flame'
      ? tuning.flame.range
      : Infinity;
  return Math.min(1, reach / Math.max(1, open)) ** limits.roleRangePower;
}

/** The classes of everyone sent so far, in the order they were sent. */
export const rolesSent = (soldiers: readonly { roleId?: RoleId }[]): RoleId[] =>
  soldiers.map((soldier) => soldier.roleId ?? DEFAULT_ROLE);
