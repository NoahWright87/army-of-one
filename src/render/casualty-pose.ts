import { hash01 } from '../sim/core/hash';
import { wrapAngle } from '../sim/core/vec';
import type { SoldierView } from '../sim/view';
import { corpsePose } from './pilot-miniatures';

export function casualtyPose(s: SoldierView, x: number, y: number, radius: number, tick: number) {
  const direction = s.deathDirection ?? s.facing;
  const blast = s.blastRemains && s.blastRemains.tick <= tick ? s.blastRemains : undefined;
  const age = Math.max(0, tick - (blast?.tick ?? s.deathTick ?? -Infinity));
  const normal = corpsePose(x, y, direction, radius);
  const force = blast?.force ?? 0;
  if (force > 0 && blast) {
    const t = Math.min(1, age / Math.min(51, 16 + Math.sqrt(force) * 1.35));
    const distance = Math.min(155, 14 + force * 0.27) * t;
    const height = Math.sin(t * Math.PI) * Math.min(72, force * 0.18);
    const from = blast.tick === s.deathTick ? { x, y } : normal;
    return {
      x: from.x + Math.cos(blast.direction) * distance,
      y: from.y + Math.sin(blast.direction) * distance,
      height,
      facing: blast.direction + (1 - t) * 2.4,
      scaleY: 1,
      severity: blast.severity ?? 2,
      progress: t,
    };
  }
  const t = Math.min(1, age / 13);
  const variant = hash01(s.id + ':fall') - 0.5;
  const heading = direction + variant * 1.45;
  return {
    x: x + (normal.x - x) * t,
    y: y + (normal.y - y) * t,
    height: 0,
    facing: s.facing + wrapAngle(heading - s.facing) * t,
    scaleY: 0.67 + 0.33 * t,
    severity: blast ? 2 : 0,
    progress: t,
  };
}
