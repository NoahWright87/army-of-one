/**
 * The guard with the flare gun ([D294]): once it sees one of us close by, it stands
 * still, gets the gun out and fires. Kill it before that and there is no alarm.
 */
import { secondsToTicks, type Tick } from '../core/time';
import { distance, type Vec2 } from '../core/vec';
import { IDLE_INPUT, teamOf, type SoldierInput, type SoldierState } from '../entities/soldier';
import { emit, type World } from '../state';
import { lookAngle } from '../world/vision';
import type { AiState } from './brain';
import { addHeat } from './senses';

/** On a soldier who still has its flare. `since`: getting it out from this tick. */
export interface FlareGun {
  since?: Tick;
  /** Where it last saw whom it's for: it still goes up there if they have died since. */
  over?: Vec2;
}

/** This tick's input while it's busy with the flare; null: it does what it would do anyway. */
export function stepFlareGun(world: World, s: SoldierState, ai: AiState): SoldierInput | null {
  const gun = ai.flareGun;
  if (!gun) return null;
  const { tick } = world.state;
  if (gun.since === undefined) {
    const near = ai.lastSeen && distance(s, ai.lastSeen) <= world.tuning.flare.spotRange;
    if (!near || !ai.targetId || ai.lost || tick < ai.reactAt) return null;
    gun.since = tick;
    emit(world, { kind: 'flareDrawn', tick, by: s.id });
  }
  if (ai.lastSeen) gun.over = { x: ai.lastSeen.x, y: ai.lastSeen.y };
  const over = gun.over ?? s;
  if (tick - gun.since >= secondsToTicks(world.tuning.flare.drawSeconds)) {
    delete ai.flareGun;
    fire(world, s, ai, over);
  }
  return { ...IDLE_INPUT, aim: over === s ? lookAngle(s) : Math.atan2(over.y - s.y, over.x - s.x) };
}

/** How far it is with getting the flare out, 0..1; undefined: it has none, or has seen nobody. */
export function flareDraw(world: World, ai: AiState | undefined): number | undefined {
  const since = ai?.flareGun?.since;
  if (since === undefined) return undefined;
  const all = Math.max(1, secondsToTicks(world.tuning.flare.drawSeconds));
  return Math.min(1, (world.state.tick - since) / all);
}

function fire(world: World, s: SoldierState, ai: AiState, over: Vec2): void {
  const st = world.state;
  const t = world.tuning.flare;
  const d = distance(s, over);
  const share = d > t.range ? t.range / d : 1;
  const at = { x: s.x + (over.x - s.x) * share, y: s.y + (over.y - s.y) * share };
  const flare = {
    by: s.id,
    squad: ai.origSquad ?? ai.squad,
    from: { x: s.x, y: s.y },
    ...at,
    tick: st.tick,
    end: st.tick + secondsToTicks(t.burnSeconds),
  };
  st.flares = [...(st.flares ?? []), flare];
  emit(world, {
    kind: 'flareFired',
    tick: st.tick,
    by: s.id,
    x: s.x,
    y: s.y,
    atX: at.x,
    atY: at.y,
  });
  if (!world.tuning.senses.enabled) return;
  for (const o of st.soldiers) {
    if (!o.ai || !o.alive || teamOf(o) !== teamOf(s) || distance(o, s) > t.wakeRadius) continue;
    // Enough to wake it, whatever it had heard before; not a sighting, so it keeps its post.
    addHeat(world, o.ai, t.wakeHeat, st.tick);
  }
}
