import { vehicleOf } from '../../content/loadouts';
import { GROUND, isGroundKind, type GroundKind } from '../../content/ground';
import { GROUND_MARKS, TERRAIN_SPEED } from '../../content/tuning';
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

export function terrainSpeed(map: MapDef | undefined, p: Vec2, vehicle: boolean): number {
  if (!map) return 1;
  const tile = groundAt(map, p);
  // Solid rock tiles stay solid. Walkable rocky outcrops have their own speed.
  const key = tile === 'R' ? tile : roofAt(map, p) ? 'indoor' : tile;
  const profile: Partial<Record<GroundKind | 'indoor', readonly [number, number]>> = TERRAIN_SPEED;
  return (key && profile[key]?.[vehicle ? 1 : 0]) || 1;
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
  if (!s.alive || s.minHp > 0 || s.ladderClimb) return;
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
