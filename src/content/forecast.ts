/** ([D267]) The look of the dotted lines ahead of echoes, and of the minimap round you. */
import { meters } from './units';

export const FORECAST_LOOK = {
  /** Only this many echoes, the nearest to you, get a line in battle (the pause map: all). */
  maxLines: 8, // TUNE
  /** Minimap: line strength, and dash / gap / width in CSS px. */
  mapAlpha: 0.6, // TUNE
  mapDash: 2, // TUNE
  mapGap: 2.5, // TUNE
  mapWidth: 1.2, // TUNE
  /** On the ground, in world units. */
  color: 0x9cc8ff,
  alpha: 0.38, // TUNE
  dash: meters(0.18), // TUNE
  gap: meters(0.27), // TUNE
  width: 3, // TUNE
  endRadius: meters(0.22), // TUNE
};

/** How much of the battlefield the minimap shows round you (its longest side). */
export const MINIMAP_SPAN = meters(64); // TUNE

/**
 * After you die the minimap ignores taps for this long, and for a while after each ignored tap:
 * you were shooting, not reading the map.
 */
export const MINIMAP_TAP_GRACE_MS = 1200; // TUNE
export const MINIMAP_TAP_AGAIN_MS = 600; // TUNE
