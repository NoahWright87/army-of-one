import type { ArrivalTicket, RoleId } from '../../contracts/mission';
import { roleDef } from '../../content/roles';
import type { Tick } from '../core/time';
import type { Vec2 } from '../core/vec';
import { arrivalSpot } from './arrivals';
import { cellCenter, isWalkable, nearestOpenCell, syncNav } from './nav';
import { isPointOurs } from '../entities/capture-point';
import type { World } from '../state';
import type { SpawnPointId } from './map';

/**
 * Spawn eligibility ([D26]): a recorded soldier spawns at its recorded spawn tick only if its
 * spawn point is ours at that tick in the current world. Initial points are always open ([D8]).
 * (05-a) A capture spawn point is open while its capture point is ours. Callers ask at the
 * current tick (the world is at `_tick` when soldiers spawn).
 */
export function isSpawnPointOpen(world: World, pointId: SpawnPointId, _tick: Tick): boolean {
  const p = world.map.spawnPoints.find((sp) => sp.id === pointId);
  if (!p) return false;
  if (p.kind === 'initial') return true;
  return p.capturePointId !== undefined && isPointOurs(world, p.capturePointId);
}

/**
 * (PHASE25, [D213]) Where a new soldier with this arrival ticket appears and faces: their spot,
 * or the spawn point itself when the spot isn't walkable (a wall in the drop circle, say).
 */
export function arrivalPlacement(
  world: World,
  pointId: SpawnPointId,
  ticket: ArrivalTicket | undefined,
  roleId: RoleId | undefined,
): { position?: Vec2; facing?: number } {
  const p = world.map.spawnPoints.find((sp) => sp.id === pointId);
  if (!p || !ticket) return {};
  const spot = arrivalSpot(p, ticket, roleId);
  const vehicle = !!roleDef(roleId).vehicle;
  if (isWalkable(world, spot.pos, vehicle)) return { position: spot.pos, facing: spot.facing };
  // Against a wall or in the water: the nearest open ground close by, else the spawn point.
  const nav = syncNav(world, vehicle);
  const i = nearestOpenCell(nav, spot.pos, 3);
  if (i < 0) return {};
  return {
    position: cellCenter(nav, i % nav.cols, Math.floor(i / nav.cols)),
    facing: spot.facing,
  };
}
