import { isBridgeWalkable } from '../entities/bridge';
import { objectiveRadius } from '../entities/objective';
import { laneInfo, vehicleRect } from '../entities/traffic';
import { driveOf } from '../entities/soldier';
import type { World } from '../state';
import { squareAround, type Rect } from './map';
import { destroyedCoverRects } from './cover';

/** A piece of world-state geometry that currently blocks movement. */
export interface Blocker {
  id: string;
  rect: Rect;
  /** Also stops shots/LOS as plain cover (damageable entities are handled by the ray cast). */
  blocksShots: boolean;
  metal?: true;
}

/**
 * Movement blockers that come and go with world state, in a stable order: closed gates,
 * non-walkable bridges, live turrets, halted vehicles (stopped or wrecked), live objectives.
 * Moving vehicles don't block: they kill. Destroyed turrets are non-blocking wrecks.
 */
export function dynamicBlockers(world: World): Blocker[] {
  const { map, state: st, tuning } = world;
  const out: Blocker[] = [];
  (map.gates ?? []).forEach((def, i) => {
    if (!st.gates[i]!.open)
      out.push({ id: def.id, rect: def.rect, blocksShots: true, metal: true });
  });
  (map.bridges ?? []).forEach((def, i) => {
    const b = st.bridges[i]!;
    if (isBridgeWalkable(b)) return;
    const blocksShots = b.state !== 'destroyed' && tuning.bridge.raisedBlocksShots;
    out.push({ id: def.id, rect: def.rect, blocksShots });
  });
  (map.turrets ?? []).forEach((def, i) => {
    if (st.turrets[i]!.mode !== 'destroyed') {
      out.push({
        id: def.id,
        rect: squareAround(def.position, tuning.turret.radius),
        blocksShots: false,
      });
    }
  });
  const lanes = (map.trafficLanes ?? []).map((d) => laneInfo(d, tuning));
  for (const v of st.vehicles) {
    if (v.state === 'moving') continue;
    const blocksShots = v.state === 'wreck' && tuning.vehicle.wreckBlocksShots;
    out.push({ id: v.id, rect: vehicleRect(v, lanes[v.lane]!), blocksShots, metal: true });
  }
  // (PHASE12-b) Destroyed vehicles leave wrecks that block movement and shots ([D67]).
  for (const s of st.soldiers) {
    if (s.alive || !s.drive) continue;
    const d = driveOf(tuning, s.roleId);
    if (d)
      out.push({
        id: `wreck:${s.id}`,
        rect: squareAround(s, d.bodyRadius),
        blocksShots: true,
        metal: true,
      });
  }
  // (PHASE24, [D183]) Standing sandbags (shots are handled as cover).
  const down = st.coverDestroyed;
  for (const b of st.built ?? []) {
    if (!down?.includes(b.id)) out.push({ id: b.id, rect: b.rect, blocksShots: false });
  }
  (map.objectives ?? []).forEach((def, i) => {
    if (!st.objectives[i]!.destroyed) {
      out.push({
        id: def.id,
        rect: squareAround(def.position, objectiveRadius(def, tuning)),
        blocksShots: false,
      });
    }
  });
  return out;
}

/** Everything that blocks soldier movement right now: static walls/water + dynamic blockers. */
export function currentSolids(world: World, blockers = dynamicBlockers(world)): Rect[] {
  // (PHASE12-b) Destroyed cover no longer blocks ([Q40]).
  const gone = destroyedCoverRects(world);
  const base = gone.size === 0 ? world.solids : world.solids.filter((r) => !gone.has(r));
  return [...base, ...blockers.map((b) => b.rect)];
}
