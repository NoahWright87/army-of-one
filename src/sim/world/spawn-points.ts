import { DEFAULT_TUNING, type Tuning } from '../../content/tuning';
import type { Vec2 } from '../core/vec';
import { movementSolids } from '../entities/soldier';
import { circleOverlapsRect } from './collision';
import { cellCenter, createNavGrid, nearestOpenCell } from './nav';
import type { MapDef, SpawnPointDef } from './map';
import type { Tick } from '../core/time';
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

/** Keep forward arrivals on the playable side of their captured flag. */
export function legalCaptureArrival(
  map: MapDef,
  point: SpawnPointDef,
  tuning = DEFAULT_TUNING,
  radius = tuning.soldier.wallRadius,
  vehicle = false,
): Vec2 {
  if (point.kind !== 'capture') return point.position;
  const solids = movementSolids(map, vehicle);
  const clear = (pos: Vec2) => !solids.some((rect) => circleOverlapsRect(pos, radius, rect));
  if (clear(point.position)) return point.position;
  const anchor = map.capturePoints?.find((flag) => flag.id === point.capturePointId)?.position;
  if (anchor && clear(anchor)) return anchor;
  const grid = createNavGrid(map.width, map.height, solids, {
    ...tuning,
    soldier: { ...tuning.soldier, wallRadius: radius },
  } satisfies Tuning);
  const cell = nearestOpenCell(
    grid,
    anchor ?? point.position,
    Math.ceil(tuning.capture.radius / grid.cellSize),
  );
  return cell >= 0
    ? cellCenter(grid, cell % grid.cols, Math.floor(cell / grid.cols))
    : point.position;
}

/** Repair generated capture arrivals while keeping their ids and captured flags unchanged. */
export function repairCaptureArrivals(map: MapDef): MapDef {
  for (const point of map.spawnPoints) {
    const position = legalCaptureArrival(map, point);
    if (position === point.position) continue;
    point.position = position;
    if (point.approach?.length) point.approach = [...point.approach.slice(0, -1), position];
  }
  return map;
}
