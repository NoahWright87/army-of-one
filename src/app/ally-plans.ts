/**
 * ([D303]) Where our recorded soldiers are about to go, as the autopilot sees it: the same
 * forecast as the player's dotted lines. Two soldiers in one line are one easy target.
 */
import type { LaneTruth, SoldierId, SoldierRecord } from '../contracts/mission';
import { isOurEligible } from '../sim/entities/soldier';
import { distance, type Vec2 } from '../sim/core/vec';
import type { World } from '../sim/state';
import { secondsToTicks } from '../sim/core/time';
import type { AutopilotTuning } from '../content/tuning';
import { Forecast } from '../timeline/forecast';

export class AllyPlans {
  private readonly forecast: Forecast;

  constructor(records: readonly SoldierRecord[], lanes: readonly LaneTruth[]) {
    this.forecast = new Forecast(records, lanes);
  }

  /**
   * How much a place is on a friend's way over the next `ticks`: 1 on the line, 0 from `radius`
   * away. Null when nobody (but `self`) is going anywhere.
   */
  crowding(
    world: World,
    self: SoldierId,
    ticks: number,
    radius: number,
  ): ((p: Vec2) => number) | null {
    if (radius <= 0) return null;
    const line: Vec2[] = [];
    for (const s of world.state.soldiers) {
      if (s.id === self || !isOurEligible(s)) continue;
      const path = this.forecast.path(s.id, world.state.tick, s, ticks);
      let last: Vec2 | undefined;
      for (const p of path?.points ?? []) {
        if (last && distance(last, p) < radius / 3) continue;
        line.push(p);
        last = p;
      }
    }
    if (!line.length) return null;
    return (p) => {
      let near = radius;
      for (const q of line) near = Math.min(near, distance(p, q));
      return 1 - near / radius;
    };
  }

  /**
   * What walking from `from` to `to` costs extra on friends' lines, for `findPath`. Nothing at
   * either end: those are shared anyway, and a path that starts on costly ground is smoothed
   * straight through more of it.
   */
  routeCost(
    world: World,
    self: SoldierId,
    from: Vec2,
    to: Vec2,
    limits: AutopilotTuning,
  ): ((p: Vec2) => number) | undefined {
    const radius = limits.crowdRadius;
    const crowd = this.crowding(world, self, secondsToTicks(limits.crowdRouteSeconds), radius);
    if (!crowd) return undefined;
    const start = { x: from.x, y: from.y };
    return (p) => {
      const inward = Math.min(distance(p, start), distance(p, to)) / radius;
      return limits.crowdRouteCost * Math.max(0, Math.min(1, inward - 0.5)) * crowd(p);
    };
  }
}
