/**
 * (PHASE18) Mission rules (`MapDef.triggers`): when a point is captured, targets are shot down or
 * a squad is wiped out, a gate opens or a reserve squad arrives ([D272]). Checked at the end of every tick; each fires once. A
 * replayed life that did the deed does it again, so the gate opens again at the same moment.
 */
import { vehicleOf } from '../../content/loadouts';
import { emit, type World } from '../state';
import type { MapTrigger } from './map';
import { secondsToTicks } from '../core/time';

function met(world: World, t: MapTrigger): boolean {
  const st = world.state;
  const w = t.when;
  if ('captured' in w) {
    return st.capturePoints.find((c) => c.id === w.captured)?.stage === 'ours';
  }
  if ('destroyed' in w) {
    const defs = world.map.objectives ?? [];
    return w.destroyed.every((id) => {
      const i = defs.findIndex((d) => d.id === id);
      return i >= 0 && !!st.objectives[i]?.destroyed;
    });
  }
  const ids: readonly string[] = typeof w.squadDead === 'string' ? [w.squadDead] : w.squadDead;
  const squad = st.soldiers.filter((s) => s.team === 'enemy' && ids.includes(s.spawnPointId));
  return squad.length > 0 && squad.every((s) => !s.alive);
}

/** `reinforce` puts a reserve squad on the map (`sim.ts`, which knows how to make soldiers). */
export function stepTriggers(world: World, reinforce: (squadId: string) => void): void {
  const triggers = world.map.triggers;
  if (!triggers?.length) return;
  const st = world.state;
  for (const t of triggers) {
    if (st.triggered?.includes(t.id)) continue;
    if (!met(world, t)) {
      // A flag lost again: the clock stands still until it's retaken.
      if (st.triggerMet?.[t.id] !== undefined) st.triggerMet[t.id]!++;
      continue;
    }
    if (t.delaySeconds) {
      const met = (st.triggerMet ??= {});
      const since = met[t.id] ?? (met[t.id] = st.tick);
      if (st.tick - since < secondsToTicks(t.delaySeconds)) continue;
    }
    st.triggered = [...(st.triggered ?? []), t.id].sort();
    const gate = st.gates.find((g) => g.id === t.openGate);
    if (gate && !gate.open) {
      gate.open = true;
      emit(world, { kind: 'gateChanged', tick: st.tick, id: gate.id, open: true });
    }
    // Two triggers may call the same squad: whichever comes first.
    if (t.reinforce && !st.soldiers.some((s) => s.spawnPointId === t.reinforce)) {
      reinforce(t.reinforce);
      const vehicles = st.soldiers.some(
        (s) => s.spawnPointId === t.reinforce && vehicleOf(s.roleId) === 'tank',
      );
      emit(world, {
        kind: 'reinforced',
        tick: st.tick,
        id: t.reinforce,
        ...(vehicles ? { vehicles } : {}),
      });
    }
  }
}
