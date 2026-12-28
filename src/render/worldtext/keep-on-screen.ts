/** Where a line that must never leave the screen goes ([D292]). Pure; everything in screen pixels. */

/** The top right corner of the screen is taken (the minimap), this far in and down. */
export interface TakenCorner {
  width: number;
  bottom: number;
}

/** Room left at the screen's edges, and for the HUD along the top. */
const MARGIN = 12;
const HUD_TOP = 64;

/**
 * Moves a line's anchor so its `box` (relative to the anchor; it ends `gap` above it) stays on a
 * `width` × `height` screen, beside the taken corner or, if it's too wide for that, below it.
 */
export function keepOnScreen(
  at: { x: number; y: number },
  box: { minX: number; maxX: number; minY: number },
  gap: number,
  screen: { width: number; height: number },
  corner: TakenCorner | null = null,
  /** How far down the HUD's middle reaches now (0: just its usual rows). */
  hudBottom = 0,
): { x: number; y: number } {
  const lo = MARGIN - box.minX;
  const clampX = (right: number) => Math.max(lo, Math.min(at.x, Math.max(lo, right - box.maxX)));
  const clampY = (top: number) =>
    Math.max(top + MARGIN + gap - box.minY, Math.min(at.y, screen.height - MARGIN));
  const x = clampX(screen.width - MARGIN);
  const y = clampY(Math.max(HUD_TOP, hudBottom));
  if (!corner) return { x, y };
  const free = screen.width - corner.width - MARGIN;
  const covered = x + box.maxX > free && y - gap + box.minY < corner.bottom + MARGIN;
  if (!covered) return { x, y };
  return lo + box.maxX <= free ? { x: clampX(free), y } : { x, y: clampY(corner.bottom) };
}
