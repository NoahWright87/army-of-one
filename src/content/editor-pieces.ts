/**
 * Fixed sizes of the map editor's pieces. Walls, cover, gates and ladders are drawn as lines:
 * the drag sets their length, never their thickness, so their art repeats along them as in the
 * game. Props and practice targets are stamps at the size the game shows them.
 */
import type { ImageKey } from './assets';
import type { CoverMaterial } from '../sim/world/map';

/** Thickness of line pieces, in tiles. */
export const LINE_THICKNESS = {
  wall: 0.5, // TUNE
  gate: 0.5, // TUNE
  ladder: 0.6, // TUNE
  cover: {
    sandbags: 0.5, // TUNE
    crate: 0.75, // TUNE (square crates, a row of them)
    drum: 0.5, // TUNE (round drums, a row of them)
    picketFence: 0.2, // TUNE
    tree: 0.6, // TUNE (a row of trunks)
    furniture: 0.6, // TUNE
    halfWall: 0.5, // TUNE
    fence: 0.5, // TUNE
    window: 0.5, // TUNE
    bunkerWindow: 0.5, // TUNE
  } satisfies Record<CoverMaterial, number>,
} as const;

/**
 * A prop's width in world units (its height follows the picture), as the HQ and basic training
 * place them. Anything not listed is a sign-sized prop.
 */
export const PROP_WIDTH: Partial<Record<ImageKey, number>> = {
  hub_banner: 440, // TUNE
  capture_base: 110, // TUNE
  lever_a: 32, // TUNE
  mine: 32, // TUNE
  target_dummy: 40, // TUNE (practice targets)
};
export const DEFAULT_PROP_WIDTH = 30; // TUNE (signs, as `sign.size` defaults)
