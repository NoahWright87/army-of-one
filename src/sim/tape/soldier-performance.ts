import type { RoleId } from '../../contracts/mission';
import { distance } from '../core/vec';
import type { TapeFrame } from './tape';
import type { SoldierView } from '../view';

export interface SoldierPerformance {
  id: string;
  role: RoleId;
  team: 'player' | 'enemy';
  damageDone: number;
  damageTaken: number;
  shots: number;
  resolvedShots: number;
  hits: number;
  distance: number;
  kills: number;
  interactions: number;
}

/** Measures the current battle tape, counting each event once, including echoes. */
export function soldierPerformance(
  frames: readonly TapeFrame[],
  onlyId?: string,
): SoldierPerformance[] {
  const rows = new Map<string, SoldierPerformance>();
  const previous = new Map<string, SoldierView>();
  for (const { view } of frames) {
    const soldiers = onlyId ? view.soldiers.filter((s) => s.id === onlyId) : view.soldiers;
    for (const s of soldiers) {
      if (!rows.has(s.id)) {
        rows.set(s.id, {
          id: s.id,
          role: s.roleId ?? 'rifleman',
          team: s.role === 'enemy' ? 'enemy' : 'player',
          damageDone: 0,
          damageTaken: 0,
          shots: 0,
          resolvedShots: 0,
          hits: 0,
          distance: 0,
          kills: 0,
          interactions: 0,
        });
      }
      const last = previous.get(s.id);
      if (last?.alive && s.alive && !s.leadIn && !last.leadIn) {
        rows.get(s.id)!.distance += distance(last, s);
      }
    }
    previous.clear();
    for (const s of soldiers) previous.set(s.id, s);
    for (const e of view.events) {
      const source = 'by' in e && e.by ? rows.get(e.by) : undefined;
      if (e.kind === 'damaged') {
        if (source) source.damageDone += e.amount;
        const target = rows.get(e.target);
        if (target) target.damageTaken += e.amount;
      } else if (source && e.kind === 'soldierDied') {
        const victim = view.soldiers.find((s) => s.id === e.id);
        if (victim && (victim.role === 'enemy' ? 'enemy' : 'player') !== source.team)
          source.kills++;
      } else if (source && e.kind === 'interacted') source.interactions++;
      else if (source && e.kind === 'shotFired') {
        source.shots++;
        if (!e.flying) {
          source.resolvedShots++;
          if (e.accuracyHit ?? !!e.hitId) source.hits++;
        }
      } else if (source && e.kind === 'bulletStopped' && e.accuracyHit !== undefined) {
        source.resolvedShots++;
        if (e.accuracyHit) source.hits++;
      } else if (source && (e.kind === 'grenadeThrown' || e.kind === 'rocketLaunched'))
        source.shots++;
    }
  }
  return [...rows.values()];
}
