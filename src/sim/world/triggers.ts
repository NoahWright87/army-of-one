/**
 * (PHASE18) Mission rules (`MapDef.triggers`): when a point is captured, targets are shot down or
 * a squad is wiped out or fires an alarm flare ([D294]), a gate opens, a reserve squad arrives ([D272]) or something speaks ([D292]). Checked at the end of
 * every tick; each fires once. A replayed life that did the deed does it again, so the gate opens again at the same moment.
 */
import { vehicleOf } from '../../content/loadouts';
import { emit, type World } from '../state';
import type { MapTrigger } from './map';
import { secondsToTicks } from '../core/time';

const isOurs = (world: World, pointId: string): boolean =>
  world.state.capturePoints.find((c) => c.id === pointId)?.stage === 'ours';

/** ([D293]) Held off by a point of ours, for as long as we have it. */
const heldOff = (world: World, t: MapTrigger): boolean =>
  !!t.unless && isOurs(world, t.unless.captured);

/** ([D293]) Nothing can bring this reserve squad now: every trigger that calls it is held off. */
export function isCutOff(world: World, squadId: string): boolean {
  const calls = (world.map.triggers ?? []).filter((t) => t.reinforce === squadId);
  return calls.length > 0 && calls.every((t) => heldOff(world, t));
}

/** ([D292]) The words, if whoever says them still can. */
function speak(world: World, { id, say }: MapTrigger): void {
  if (!say) return;
  const st = world.state;
  if (say.whileCaptured && !isOurs(world, say.whileCaptured)) return;
  if (st.coverDestroyed?.includes(say.from)) return;
  const r = world.map.cover?.find((c) => c.id === say.from)?.rect;
  const at = r
    ? { x: r.x + r.w / 2, y: r.y + r.h / 2 }
    : world.map.capturePoints?.find((c) => c.id === say.from)?.position;
  if (at) emit(world, { kind: 'said', tick: st.tick, id, key: say.key, x: at.x, y: at.y });
}

function met(world: World, t: MapTrigger): boolean {
  if (heldOff(world, t)) return false;
  const st = world.state;
  const w = t.when;
  if ('captured' in w) {
    const ids: readonly string[] = typeof w.captured === 'string' ? [w.captured] : w.captured;
    return ids.every((id) => isOurs(world, id));
  }
  if ('flare' in w) return !!st.flares?.some((f) => f.squad === w.flare);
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

/** ([D296]) The clock the HUD shows: the first countdown running, or standing still. */
export function countdownView(
  world: World,
): { key: string; ticks: number; paused: boolean } | undefined {
  const st = world.state;
  if (st.retreatSince !== undefined || st.missionComplete) return undefined;
  for (const t of world.map.triggers ?? []) {
    const since = st.triggerMet?.[t.id];
    if (!t.countdown || since === undefined || st.triggered?.includes(t.id)) continue;
    const paused = !met(world, t);
    return {
      key: paused ? t.countdown.pausedKey : t.countdown.key,
      ticks: Math.max(0, secondsToTicks(t.delaySeconds ?? 0) - (st.tick - since)),
      paused,
    };
  }
  return undefined;
}

/** `reinforce` puts a reserve squad on the map (`sim.ts`, which knows how to make soldiers). */
export function stepTriggers(world: World, reinforce: (squadId: string) => void): void {
  const triggers = world.map.triggers;
  const st = world.state;
  // ([D296]) They've given up: nothing more happens.
  if (!triggers?.length || st.retreatSince !== undefined) return;
  for (const t of triggers) {
    if (st.triggered?.includes(t.id)) continue;
    if (!met(world, t)) {
      // A flag lost again, or their road cut: the clock stands still meanwhile.
      if (st.triggerMet?.[t.id] !== undefined) st.triggerMet[t.id]!++;
      continue;
    }
    if (t.delaySeconds) {
      const met = (st.triggerMet ??= {});
      const since = met[t.id] ?? (met[t.id] = st.tick);
      if (st.tick - since < secondsToTicks(t.delaySeconds)) continue;
    }
    st.triggered = [...(st.triggered ?? []), t.id].sort();
    speak(world, t);
    if (t.theyRetreat) st.retreatSince = st.tick;
    const gate = st.gates.find((g) => g.id === t.openGate);
    if (gate && !gate.open) {
      gate.open = true;
      emit(world, { kind: 'gateChanged', tick: st.tick, id: gate.id, open: true });
    }
    // Two triggers may call the same squad: whichever comes first.
    if (t.reinforce && !st.soldiers.some((s) => s.spawnPointId === t.reinforce)) {
      reinforce(t.reinforce);
      const vehicles = st.soldiers.some(
        (s) =>
          s.team === 'enemy' && s.spawnPointId === t.reinforce && vehicleOf(s.roleId) === 'tank',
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
