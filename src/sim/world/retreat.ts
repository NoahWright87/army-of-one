/**
 * The end of a holding mission ([D296]): a trigger with `theyRetreat` fires, nothing more comes, and
 * the enemies left run for the way out they came by (`MapDef.exits`) and leave the map. The mission is
 * won once they're all dead or gone. The running itself is the AI's (`fallBack` in `ai/brain.ts`).
 */
import { secondsToTicks } from '../core/time';
import { distance, distanceSq, type Vec2 } from '../core/vec';
import { allObjectivesDone } from '../entities/capture-point';
import { isOurEligible, type SoldierState } from '../entities/soldier';
import type { World } from '../state';

/** The way out nearest to where its squad came from, or undefined on a map without any. */
export function wayOut(world: World, s: SoldierState): readonly Vec2[] | undefined {
  const from = world.map.squads?.find((q) => q.id === s.spawnPointId)?.members[0]?.position ?? s;
  let best: { way: readonly Vec2[]; d: number } | undefined;
  for (const way of world.map.exits ?? []) {
    const d = distanceSq(way.at(-1)!, from);
    if (!best || d < best.d) best = { way, d };
  }
  return best?.way;
}

/** Who gets the credit when no one in particular won it: whoever plays, else an echo of ours. */
function winner(world: World): string | undefined {
  const ours = world.state.soldiers.filter((s) => isOurEligible(s) && s.viewRole !== 'ally');
  return (ours.find((s) => s.controllable) ?? ours[0])?.id;
}

/** Off the map: not dead, but no longer in this battle. */
function leave(world: World, s: SoldierState): void {
  s.alive = false;
  s.gone = true;
  s.deathTick = world.state.tick;
}

export function stepRetreat(world: World): void {
  const st = world.state;
  if (st.missionComplete) return;
  if (st.retreatSince === undefined) {
    // Our squads can do the last deed as well; whoever plays gets the credit.
    if (!st.soldiers.some((s) => s.viewRole === 'ally') || !allObjectivesDone(world)) return;
  } else {
    const t = world.tuning.retreat;
    const late = st.tick - st.retreatSince >= secondsToTicks(t.giveUpSeconds);
    const ours = st.soldiers.filter(isOurEligible);
    let left = 0;
    for (const s of st.soldiers) {
      if (s.team !== 'enemy' || !s.alive) continue;
      const end = s.deck ? undefined : wayOut(world, s)?.at(-1);
      const out = !!end && distance(s, end) <= (s.drive ? t.vehicleExitRadius : t.exitRadius);
      // Stuck somewhere: it slips away as soon as nobody is near enough to see it go.
      const slips = late && !s.deck && !ours.some((o) => distance(o, s) < t.unseenDistance);
      if (out || slips) leave(world, s);
      else left++;
    }
    if (left > 0) return;
  }
  // Nobody of ours to win it: the next life does.
  const by = winner(world);
  if (by) st.missionComplete = { tick: st.tick, by };
}
