/** ([D299]) What the autopilot weighs when it picks a class, besides how the class has done so far. */
import type { RoleId } from '../contracts/mission';
import type { Vec2 } from '../sim/core/vec';
import { gunStats, isGun } from '../content/gun-stats';
import { rosterKey, vehicleOf } from '../content/loadouts';
import { baseRole, DEFAULT_ROLE, roleDef } from '../content/roles';
import type { AutopilotTuning, Tuning } from '../content/tuning';
import { TICKS_PER_SECOND } from '../sim/core/time';
import type { Tape } from '../sim/tape/tape';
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

/** Launchers are for armor and strongpoints: against infantry they mostly wreck our own cover. */
export const isForHeavy = (role: RoleId): boolean => rosterKey(role) === 'demolitions';

/** How far apart (ticks) to look for heavy targets on the tape: they don't come and go in a second. */
const LOOK_EVERY = TICKS_PER_SECOND;

/**
 * Is there anything to blow up from `tick` on, as far as the battle so far shows: an enemy vehicle,
 * a turret, an objective to destroy? What only comes later in the battle counts once it was seen.
 */
export function heavyTargets(map: MapDef, tape: Pick<Tape, 'viewAt'>, tick: number): boolean {
  let known = false;
  for (let t = tick, view; (view = tape.viewAt(t)); t += LOOK_EVERY) {
    known = true;
    if (
      view.soldiers.some((s) => s.role === 'enemy' && s.alive && vehicleOf(s.roleId)) ||
      view.turrets.some((x) => x.state !== 'destroyed') ||
      view.objectives.some((x) => !x.destroyed && !x.target)
    )
      return true;
  }
  // Nothing on tape yet: what the map starts with.
  return (
    !known &&
    (!!map.turrets?.length ||
      !!map.objectives?.some((x) => !x.target) ||
      !!map.squads?.some((q) => !q.reserve && q.members.some((m) => vehicleOf(m.role))))
  );
}
