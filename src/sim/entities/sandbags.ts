/**
 * (PHASE24, [D183], [D189]) The Engineer's sandbags: Q swaps the gun for sandbags; fire builds a
 * short wall just in front, across the aim. It recharges like a reload: unlimited, not spammable.
 * A built wall is ordinary sandbag cover (`tuning.cover.materials.sandbags`): it stops shots,
 * blocks movement, can be braced on and broken. Kept in `state.built`, in build order.
 */
import { secondsToTicks, type Tick } from '../core/time';
import { emit, type World } from '../state';
import type { CoverPiece } from '../world/cover';
import { circleOverlapsRect, rectsOverlap } from '../world/collision';
import { currentSolids } from '../world/blockers';
import type { Rect } from '../world/map';
import { hitRadiusOf, type SoldierState } from './soldier';

export interface BuiltCover {
  id: string;
  rect: Rect;
  by: string;
  tick: Tick;
}

/** The wall a soldier at `from` facing `angle` would build (axis-aligned, across the aim). */
export function sandbagRect(world: World, from: { x: number; y: number }, angle: number): Rect {
  const e = world.tuning.engineer;
  const cx = from.x + Math.cos(angle) * e.buildDistance;
  const cy = from.y + Math.sin(angle) * e.buildDistance;
  // Aiming mostly left/right: the wall stands up and down, and the other way round.
  const across = Math.abs(Math.cos(angle)) >= Math.abs(Math.sin(angle));
  const w = across ? e.sandbagThickness : e.sandbagLength;
  const h = across ? e.sandbagLength : e.sandbagThickness;
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}

/** Whether a wall fits there: inside the map, clear of walls, blockers, cover and soldiers. */
export function sandbagFits(world: World, rect: Rect): boolean {
  const { map, tuning } = world;
  if (rect.x < 0 || rect.y < 0 || rect.x + rect.w > map.width || rect.y + rect.h > map.height)
    return false;
  if (currentSolids(world).some((r) => rectsOverlap(r, rect))) return false;
  if (builtPieces(world).some((c) => rectsOverlap(c.rect, rect))) return false;
  return !world.state.soldiers.some(
    (s) => s.alive && circleOverlapsRect(s, hitRadiusOf(tuning, s), rect),
  );
}

/**
 * Builds a wall in front of `s` at `angle` if it fits; returns it (null when blocked: no recharge
 * is spent). Emits `coverBuilt` (recorded, so echoes build the same wall).
 */
export function buildSandbags(world: World, s: SoldierState, angle: number): BuiltCover | null {
  const rect = sandbagRect(world, s, angle);
  if (!sandbagFits(world, rect)) return null;
  const st = world.state;
  const piece: BuiltCover = { id: `sb:${s.id}@${st.tick}`, rect, by: s.id, tick: st.tick };
  (st.built ??= []).push(piece);
  s.nextBuildTick =
    st.tick + Math.max(1, secondsToTicks(world.tuning.engineer.sandbagCooldownSeconds));
  emit(world, {
    kind: 'coverBuilt',
    tick: st.tick,
    id: piece.id,
    by: s.id,
    fromX: s.x,
    fromY: s.y,
    angle,
    x: rect.x + rect.w / 2,
    y: rect.y + rect.h / 2,
  });
  return piece;
}

/** One live tick of an Engineer holding sandbags. */
export function stepBuilder(world: World, s: SoldierState, fire: boolean, aim: number): void {
  if (!fire || world.state.tick < (s.nextBuildTick ?? 0)) return;
  buildSandbags(world, s, aim);
}

/** 0..1 recharge progress after a build; null when ready. */
export function buildRecharge(world: World, s: SoldierState): number | null {
  const left = (s.nextBuildTick ?? 0) - world.state.tick;
  if (left <= 0) return null;
  const total = Math.max(1, secondsToTicks(world.tuning.engineer.sandbagCooldownSeconds));
  return Math.max(0, Math.min(1, 1 - left / total));
}

const cache = new WeakMap<readonly BuiltCover[], { n: number; pieces: CoverPiece[] }>();

/** Built walls as cover pieces (sandbag numbers), cached per build. */
export function builtPieces(world: World): readonly CoverPiece[] {
  const built = world.state.built;
  if (!built || built.length === 0) return NONE;
  const hit = cache.get(built);
  if (hit && hit.n === built.length) return hit.pieces;
  const m = world.tuning.cover.materials.sandbags;
  const pieces = built.map((b) => ({
    id: b.id,
    rect: b.rect,
    material: 'sandbags',
    bullet: m.bullet,
    lobbed: m.lobbed,
    hp: m.hp,
    armor: m.armor,
  }));
  cache.set(built, { n: built.length, pieces });
  return pieces;
}
const NONE: readonly CoverPiece[] = [];
