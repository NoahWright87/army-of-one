import { hasGear } from '../../content/roles';
import { secondsToTicks } from '../core/time';
import { distanceSq } from '../core/vec';
import { detonateMine } from '../combat/damage';
import type { World } from '../state';
import type { MineDef } from '../world/map';
import { isOurEligible } from './soldier';
import { simPerf } from '../perf';
import { hasLineOfSight } from '../combat/shots';
import { postActionGrid, type PointGrid } from '../world/soldier-grid';

export type MineMode = 'idle' | 'armed' | 'detonated';

export interface MineEntity {
  id: string;
  state: MineMode;
  /** Ticks until detonation while armed. */
  fuseTicks: number;
  /** (PHASE24, [D183]) An Engineer has seen it: shown to the whole team from now on. */
  spotted?: boolean;
}

export function createMines(defs: readonly MineDef[]): MineEntity[] {
  return defs.map((d) => ({ id: d.id, state: 'idle', fuseTicks: 0 }));
}

/** Arms the fuse (or shortens it, if already armed with a longer one). */
export function armMine(m: MineEntity, fuseTicks: number): void {
  if (m.state === 'detonated') return;
  const fuse = Math.max(1, fuseTicks);
  if (m.state === 'armed') {
    m.fuseTicks = Math.min(m.fuseTicks, fuse);
  } else {
    m.state = 'armed';
    m.fuseTicks = fuse;
  }
}

/** Proximity trigger → short fuse → blast. Mines are processed in map order. */
export function stepMines(world: World): void {
  spotMines(world);
  const mt = world.tuning.mine;
  const defs = world.map.mines ?? [];
  const trigger2 = mt.triggerRadius * mt.triggerRadius;
  const soldiers = world.state.soldiers;
  // (05-b) Spatial hash of soldiers (eligibility is re-checked at query time, since a blast
  // earlier in this loop may kill some). `some` is order-independent: same answer as a scan.
  let grid: PointGrid | null = null;
  const useGrid = simPerf.soldierGrid && soldiers.length > 24;
  world.state.mines.forEach((m, i) => {
    if (m.state === 'detonated') return;
    if (m.state === 'armed') {
      m.fuseTicks -= 1;
      if (m.fuseTicks <= 0) detonateMine(world, i, m.id);
      return;
    }
    const pos = defs[i]!.position;
    let near: boolean;
    if (useGrid) {
      grid ??= postActionGrid(world);
      const r = mt.triggerRadius;
      near = grid
        .query(pos.x - r, pos.y - r, pos.x + r, pos.y + r)
        .some((k) => isOurEligible(soldiers[k]!) && distanceSq(soldiers[k]!, pos) <= trigger2);
    } else {
      // (07-d) Enemy soldiers know where their mines are: only ours set them off.
      near = soldiers.some((s) => isOurEligible(s) && distanceSq(s, pos) <= trigger2);
    }
    if (near) {
      armMine(m, secondsToTicks(mt.fuseSeconds));
    }
  });
}

/**
 * (PHASE24, [D183]) Our Engineers spot the hidden mines they can see, within
 * `engineer.mineSightRange` × `ai.sightRange`, with nothing solid in between. Once spotted, a
 * mine stays shown to the whole team.
 */
export function spotMines(world: World): void {
  const { tuning, state } = world;
  if (!tuning.mine.hidden) return;
  const engineers = state.soldiers.filter(
    (s) => hasGear(s.roleId, 'mineDetector') && isOurEligible(s),
  );
  if (engineers.length === 0) return;
  const defs = world.map.mines ?? [];
  const reach = tuning.ai.sightRange * tuning.engineer.mineSightRange;
  state.mines.forEach((m, i) => {
    if (m.spotted || m.state === 'detonated') return;
    const pos = defs[i]!.position;
    for (const s of engineers) {
      const d = Math.hypot(pos.x - s.x, pos.y - s.y);
      if (d > reach) continue;
      // Stop just short of the mine: its own body would block the ray.
      const k = d > 0 ? Math.max(0, d - tuning.mine.radius - 1) / d : 0;
      const to = { x: s.x + (pos.x - s.x) * k, y: s.y + (pos.y - s.y) * k };
      if (!hasLineOfSight(world, s, to, 'player', s.id)) continue;
      m.spotted = true;
      return;
    }
  });
}

/**
 * (PHASE24, [D183]) Is this mine hidden from our side right now? Hidden mines are not drawn and
 * not aimed at: not spotted by an Engineer, still idle, and none of ours within `warnRadius`.
 */
export function mineHidden(world: World, i: number): boolean {
  const mt = world.tuning.mine;
  const m = world.state.mines[i]!;
  if (!mt.hidden || m.spotted || m.state !== 'idle') return false;
  const pos = (world.map.mines ?? [])[i]!.position;
  const r2 = mt.warnRadius * mt.warnRadius;
  return !world.state.soldiers.some((s) => isOurEligible(s) && distanceSq(s, pos) <= r2);
}
