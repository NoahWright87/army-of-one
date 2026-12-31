import { goingOver } from './cover-climb';
import { vehicleOf } from '../../content/loadouts';
import { GROUND, isGroundKind, type GroundKind } from '../../content/ground';
import { GROUND_MARKS, TERRAIN_SPEED } from '../../content/tuning';
import type { RoleId } from '../../contracts/mission';
import type { Tick } from '../core/time';
import type { Vec2 } from '../core/vec';
import type { SoldierState } from '../entities/soldier';
import type { SimEvent } from '../events';
import { roofAt } from './atmosphere';
import { rectContains, type MapDef } from './map';

export function groundAt(map: MapDef, p: Vec2): GroundKind | undefined {
  const ground = map.ground;
  const tile = ground?.rows[Math.floor(p.y / ground.cellSize)]?.[Math.floor(p.x / ground.cellSize)];
  return tile && isGroundKind(tile) ? tile : undefined;
}

/** How a soldier or vehicle gets about: a column of `TERRAIN_SPEED`. */
export type Footing = 'foot' | 'wheels' | 'tracks';
const FOOTING: Readonly<Record<Footing, 0 | 1 | 2>> = { foot: 0, wheels: 1, tracks: 2 };

export function footingOf(roleId: RoleId | undefined): Footing {
  const vehicle = vehicleOf(roleId);
  return !vehicle ? 'foot' : vehicle === 'tank' ? 'tracks' : 'wheels';
}

export function terrainSpeed(map: MapDef | undefined, p: Vec2, footing: Footing): number {
  if (!map) return 1;
  const tile = groundAt(map, p);
  // Solid rock tiles stay solid. Walkable rocky outcrops have their own speed.
  const key = tile === 'R' ? tile : roofAt(map, p) ? 'indoor' : tile;
  return kindSpeed(key, footing);
}

function kindSpeed(key: GroundKind | 'indoor' | undefined, footing: Footing): number {
  const profile: Partial<Record<GroundKind | 'indoor', readonly [number, number, number]>> =
    TERRAIN_SPEED;
  return (key && profile[key]?.[FOOTING[footing]]) || 1;
}

interface GroundCost {
  extra: (p: Vec2) => number;
  extraCap: number;
  extraFixed: true;
}

/** Per map (its ground and roofs never change): the answer, `null` when all ground is the same. */
const groundCosts = new WeakMap<MapDef, Partial<Record<Footing, GroundCost | null>>>();

/**
 * (Issue #67) What driving at `p` costs on top of the distance, for `findPath`: 0 on the map's
 * fastest ground, 1 where it takes twice as long. Undefined when all its ground is the same.
 */
export function groundCost(map: MapDef, footing: Footing): GroundCost | undefined {
  let known = groundCosts.get(map);
  if (!known) groundCosts.set(map, (known = {}));
  let cost = known[footing];
  if (cost === undefined) known[footing] = cost = makeGroundCost(map, footing);
  return cost ?? undefined;
}

function makeGroundCost(map: MapDef, footing: Footing): GroundCost | null {
  if (!map.ground) return null;
  const speeds = [...new Set(map.ground.rows.join(''))].flatMap((k) =>
    isGroundKind(k) && GROUND[k].passable ? [kindSpeed(k, footing)] : [],
  );
  if (map.roofs?.length) speeds.push(kindSpeed('indoor', footing));
  const best = Math.max(...speeds);
  const worst = Math.min(...speeds);
  if (!(best > worst)) return null;
  return {
    extra: (p) => Math.max(0, best / terrainSpeed(map, p, footing) - 1),
    extraCap: best / worst - 1,
    extraFixed: true,
  };
}

export function isPaved(surface: GroundKind): boolean {
  return surface === 'R' || surface === 'C' || surface === 'B';
}

export function recordGroundTracks(
  map: MapDef,
  s: SoldierState,
  fromX: number,
  fromY: number,
  tick: Tick,
  events: SimEvent[],
): void {
  if (!s.alive || s.minHp > 0 || s.ladderClimb || s.ledgeClimb || goingOver(s) || s.deck) return;
  const dx = s.x - fromX;
  const dy = s.y - fromY;
  const distance = Math.hypot(dx, dy);
  if (distance === 0) return;
  if (distance > GROUND_MARKS.maxStep) {
    delete s.groundStride;
    return;
  }
  const style = vehicleOf(s.roleId) === 'tank' ? 'tread' : s.drive ? 'tire' : 'boot';
  const angle = Math.atan2(dy, dx);
  const atStart =
    groundAt(map, { x: fromX, y: fromY }) ?? (roofAt(map, { x: fromX, y: fromY }) ? 'C' : 'G');
  const spacing =
    style === 'boot'
      ? GROUND_MARKS.footSpacing
      : isPaved(atStart)
        ? GROUND_MARKS.pavedSpacing
        : GROUND_MARKS.vehicleSpacing;
  // Infantry progress through two strides to alternate feet across surface changes.
  const progress = s.groundStride ?? 0;
  const end = progress + distance / spacing;
  s.groundStride = end % 2;
  for (let stride = Math.floor(progress) + 1; stride <= end; stride++) {
    const fraction = ((stride - progress) * spacing) / distance;
    const x = fromX + dx * fraction;
    const y = fromY + dy * fraction;
    const offset =
      style === 'boot'
        ? (stride % 2 === 0 ? 1 : -1) * GROUND_MARKS.footOffset
        : style === 'tire'
          ? vehicleOf(s.roleId) === 'sidecar'
            ? GROUND_MARKS.sidecarOffset
            : GROUND_MARKS.truckOffset
          : GROUND_MARKS.tankOffset;
    const mark = (side: number) => {
      const p = { x: x - Math.sin(angle) * side, y: y + Math.cos(angle) * side };
      if (p.x < 0 || p.y < 0 || p.x >= map.width || p.y >= map.height) return;
      const tile = groundAt(map, p) ?? (roofAt(map, p) ? 'C' : 'G');
      if (!GROUND[tile].passable || tile === 'I' || (style === 'boot' && isPaved(tile))) return;
      if (
        map.water.some((rect) => rectContains(rect, p)) ||
        map.bounds?.some((rect) => rectContains(rect, p))
      )
        return;
      events.push({ kind: 'groundTrack', by: s.id, tick, ...p, angle, style, surface: tile });
    };
    mark(offset);
    if (style !== 'boot') mark(-offset);
  }
}
