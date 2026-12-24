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

export const BLAST_PARTS = 7;

/** Each piece leaves the blast independently and keeps its own landing position and orientation. */
export function blastPartPose(
  s: SoldierView,
  x: number,
  y: number,
  tick: number,
  part: number,
  count = BLAST_PARTS,
) {
  const blast = s.blastRemains!;
  const salt = `${s.id}:${blast.tick}:${part}`;
  const spread = hash01(salt + ':angle');
  const speed = hash01(salt + ':speed');
  const force = blast.force ?? 130;
  const duration = 13 + Math.min(33, Math.sqrt(force)) * (0.4 + 0.9 * speed);
  const t = Math.min(1, Math.max(0, (tick - blast.tick) / duration));
  const direction = blast.direction + ((part + spread) / count - 0.5) * Math.PI * 2;
  const distance = Math.min(195, 48 + force * 0.22) * (0.55 + speed * 0.65) * (t * (2 - t));
  return {
    x: x + Math.cos(direction) * distance,
    y: y + Math.sin(direction) * distance,
    height: 4 * t * (1 - t) * Math.min(93, 18 + force * 0.22) * (0.5 + 0.6 * spread),
    rotation: direction + t * (3 + speed * 9),
    size: 0.85 + speed * 0.4,
  };
}
