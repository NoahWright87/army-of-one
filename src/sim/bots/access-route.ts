import { gunStats, launcherStats } from '../../content/gun-stats';
import { compareIds } from '../core/ids';
import { distance, type Vec2 } from '../core/vec';
import { roleDef } from '../../content/roles';
import { CAMPAIGN_AUTOPILOT } from '../../content/tuning';
import { gunOf } from '../combat/guns';
import { castRay } from '../combat/shots';
import { isLeverOn } from '../entities/lever';
import type { SoldierState } from '../entities/soldier';
import type { World } from '../state';
import type { LeverDef } from '../world/map';
import { findPath, isWalkable, pathLength } from '../world/nav';

export interface AccessRoute {
  path: Vec2[] | null;
  destination: Vec2;
  lever?: LeverDef;
}

/** Work out whether to take a direct route or detour through an accessible closed gate's lever. */
export function accessRoute(
  world: World,
  soldier: SoldierState,
  goal: Vec2,
  /** What a place costs on top of the walk (× the distance). */
  extra?: (p: Vec2) => number,
): AccessRoute {
  const options = { vehicle: !!soldier.drive, ...(extra ? { extra } : {}) };
  const direct = findPath(world, soldier, goal, options);
  let best: AccessRoute = { path: direct, destination: goal };
  let cost = direct ? pathLength(direct) : Infinity;
  for (const lever of world.map.levers ?? []) {
    if (isLeverOn(world, lever)) continue;
    const bridge = world.state.bridges.find((b) => b.id === lever.targetId);
    if (bridge?.state === 'destroyed') continue;
    const path = findPath(world, soldier, lever.position, options);
    if (!path) continue;
    const estimate = pathLength(path) + distance(lever.position, goal);
    if (estimate >= cost) continue;
    cost = estimate;
    best = { path, destination: lever.position, lever };
  }
  return best;
}

export function pilotWeaponRange(world: World, soldier: SoldierState): number {
  const gun = gunOf(soldier, world.tuning);
  const weapon = roleDef(soldier.roleId).weapon;
  return gun
    ? gunStats(world.tuning, gun, soldier.roleId).range
    : weapon === 'grenade'
      ? world.tuning.grenade.maxRange
      : weapon === 'rocket' || weapon === 'shell'
        ? launcherStats(world.tuning, weapon, soldier.roleId).range
        : 0;
}

/** A solid objective's centre may be outside every walkable nav cell. Find a firing position. */
export function attackRoute(
  world: World,
  soldier: SoldierState,
  target: { id: string; position: Vec2 },
  extra?: (p: Vec2) => number,
): AccessRoute {
  const limits = world.tuning.autopilot ?? CAMPAIGN_AUTOPILOT;
  const range = pilotWeaponRange(world, soldier);
  const direction = Math.atan2(soldier.y - target.position.y, soldier.x - target.position.x);
  const candidates: Vec2[] = [];
  for (const share of limits.firingDistanceShares) {
    for (let step = 0; step < limits.firingSampleCount; step++) {
      const angle = direction + (step * Math.PI * 2) / limits.firingSampleCount;
      const point = {
        x: target.position.x + Math.cos(angle) * range * share,
        y: target.position.y + Math.sin(angle) * range * share,
      };
      if (!isWalkable(world, point, !!soldier.drive)) continue;
      const hit = castRay(world, point, angle + Math.PI, range * share, 'player', {
        ignoreId: soldier.id,
        ignoreSoldiers: true,
      }).target;
      if (hit && 'id' in hit && hit.id === target.id) candidates.push(point);
    }
  }
  candidates.sort((a, b) => distance(soldier, a) - distance(soldier, b));
  for (const candidate of candidates) {
    const route = accessRoute(world, soldier, candidate, extra);
    if (route.path) return route;
  }
  return accessRoute(world, soldier, target.position, extra);
}

/** The ordinary interact input activates the nearest lever. Never accidentally close one. */
export function shouldOpenLever(world: World, soldier: SoldierState, desired?: LeverDef): boolean {
  if (!desired || soldier.interactHeld || isLeverOn(world, desired)) return false;
  const nearest = (world.map.levers ?? [])
    .filter((lever) => distance(soldier, lever.position) <= world.tuning.interact.reach)
    .sort(
      (a, b) =>
        distance(soldier, a.position) - distance(soldier, b.position) || compareIds(a.id, b.id),
    )[0];
  return nearest?.id === desired.id;
}

export function accessRevision(world: World): string {
  return (
    world.state.gates.map((g) => (g.open ? '1' : '0')).join('') +
    ':' +
    world.state.bridges.map((b) => b.state).join(',')
  );
}
