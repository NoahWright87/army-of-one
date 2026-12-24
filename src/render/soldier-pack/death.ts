/**
 * Which recorded fall a dead soldier shows, and where his gun goes. Blasts: `dismember.ts`. Pure, and worked out from the view alone: the same death looks the same in every replay, and
 * plays backwards when time does.
 */
import { UNITS_PER_METER } from '../../content/units';
import {
  FALLS_BY_WAY,
  FALL_SECONDS,
  type FallId,
  type FallWay,
} from '../../content/soldier-deaths';
import { hash01 } from '../../sim/core/hash';
import { TICKS_PER_SECOND } from '../../sim/core/time';
import { wrapAngle } from '../../sim/core/vec';
import type { SoldierView } from '../../sim/view';

type Dead = Pick<SoldierView, 'id' | 'facing' | 'deathDirection' | 'deathTick'>;

const luck = (s: Pick<Dead, 'id' | 'deathTick'>, what: string): number =>
  hash01(`${s.id}:${s.deathTick ?? 0}:${what}`);
const pickOne = <T>(from: readonly T[], at: number): T =>
  from[Math.min(from.length - 1, Math.floor(at * from.length))]!;

/** `flip`: mirrored, so a fall to his right becomes one to his left. */
export function fallOf(s: Dead): { fall: FallId; flip: boolean } {
  const push = wrapAngle((s.deathDirection ?? s.facing) - s.facing);
  const way: FallWay =
    Math.abs(push) < Math.PI / 3 ? 'ahead' : Math.abs(push) > (Math.PI * 2) / 3 ? 'back' : 'side';
  return {
    fall: pickOne(FALLS_BY_WAY[way], luck(s, 'fall')),
    // Angles grow to his right.
    flip: way === 'side' ? push < 0 : luck(s, 'flip') < 0.5,
  };
}

/** How far through his fall he is, 0 to 1. */
export function fallProgress(s: Dead, tick: number): number {
  if (s.deathTick === undefined) return 1;
  return Math.min(1, Math.max(0, (tick - s.deathTick) / TICKS_PER_SECOND / FALL_SECONDS));
}

/** His gun, after it left his hands. */
export function droppedGun(s: SoldierView, tick: number): { x: number; y: number; turn: number } {
  const from = s.blastRemains?.tick === s.deathTick ? (s.blastRemains?.force ?? 0) : 0;
  const direction = (s.deathDirection ?? s.facing) + (luck(s, 'gun') - 0.5) * (from ? 3 : 2.4);
  const far = (0.45 + luck(s, 'gunFar') * 0.5 + Math.min(5, from / 60)) * UNITS_PER_METER;
  const t = Math.min(1, fallProgress(s, tick) * 1.9);
  const slid = t * (2 - t);
  const held = 0.3 * UNITS_PER_METER;
  return {
    x: s.x + Math.cos(s.facing) * held + Math.cos(direction) * far * slid,
    y: s.y + Math.sin(s.facing) * held + Math.sin(direction) * far * slid,
    turn: s.facing + (luck(s, 'gunTurn') - 0.5) * 9 * slid,
  };
}
