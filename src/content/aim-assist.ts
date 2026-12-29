/**
 * ([D310]) Aiming by hand, whatever the class: the reticle goes red on someone the next shot would
 * hit, brighter with a dot in the middle when lined up for a headshot (`tuning.critical`), and holds
 * on to them a little. Render/input-side numbers: the sim never reads them.
 */
import { meters } from './units';

export const AIM_CUE = {
  /** Lined up for a headshot: at least this chance of one with the gun as steady as it is now. */
  headshotChance: 0.85, // TUNE
  /** Red out to where a bullet still has this share of its power (past its range it slows). */
  power: 0.7, // TUNE
  /** Reticle colors. */
  enemy: 0xe0554a, // TUNE
  headshot: 0xff1414, // TUNE
  /** Thickness of the reticle's line, usually and lined up for a headshot. */
  line: 2, // TUNE
  headshotLine: 3.5, // TUNE
  headshotDot: 4, // TUNE
} as const;

export const AIM_GRIP = {
  /**
   * Mouse, aim stick, finger: an aim line passing this close to an enemy's middle bends toward it.
   * At `strength` 0 not at all; at 1 it would hold still there.
   */
  reach: meters(0.7), // TUNE
  strength: 0.5, // TUNE
  /** Up close that reach is a big angle: never more than this share of the distance. */
  maxShare: 0.15, // TUNE
  /** Scope: with the reticle this close to an enemy, dragging moves it × `slow`… */
  scopeReach: meters(0.9), // TUNE
  slow: 0.45, // TUNE
  /** …and it goes along with this share of their movement. */
  follow: 0.6, // TUNE
} as const;
