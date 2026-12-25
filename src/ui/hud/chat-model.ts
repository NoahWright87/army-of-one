/**
 * ([D264]) The chat radial's rules: what you can say, where the options sit, and which one a drag
 * picks. DOM-free; `ChatRadial` draws it.
 */
import type { EmoteId } from '../../contracts/mission';
import type { Vec2 } from '../../sim/core/vec';

export const CHAT_OPTIONS = [
  'countdown',
  'cover',
  'hold',
  'medic',
  'move',
] as const satisfies readonly EmoteId[];

/** Less drag than this (px) picks nothing: letting go there cancels. */
export const CHAT_DEAD_ZONE = 28; // TUNE

/** Over the bubble at the bottom of the screen: a fan, wide enough for the words. */
export const CHAT_FAN: readonly Vec2[] = [
  { x: -112, y: -26 },
  { x: -88, y: -80 },
  { x: 0, y: -124 },
  { x: 88, y: -80 },
  { x: 112, y: -26 },
];

/** Round your soldier (mouse and keyboard): all the way round, first one on top. */
export const CHAT_RING: readonly Vec2[] = CHAT_OPTIONS.map((_, i) => {
  const a = -Math.PI / 2 + (i / CHAT_OPTIONS.length) * Math.PI * 2;
  return { x: Math.cos(a) * 118, y: Math.sin(a) * 92 };
});

/** The option a drag from the middle points at (its index), or null in the middle. */
export function pickOption(drag: Vec2, spots: readonly Vec2[]): number | null {
  const d = Math.hypot(drag.x, drag.y);
  if (d < CHAT_DEAD_ZONE) return null;
  let best = 0;
  let bestDot = -Infinity;
  spots.forEach((p, i) => {
    const dot = (p.x * drag.x + p.y * drag.y) / (Math.hypot(p.x, p.y) * d);
    if (dot > bestDot) {
      bestDot = dot;
      best = i;
    }
  });
  // Straight down from the fan points at none of it.
  return bestDot > 0.5 ? best : null;
}
