/**
 * How the fog of war looks ([D219]). Display only: what is seen is decided by `tuning.vision`
 * (src/sim/world/vision.ts).
 */
export const FOG_LOOK = {
  /** The dark itself. */
  color: '#05070a',
  /** How dark, 0..1: never seen; seen before but not now; seen dimly, or by an ally. */
  unseen: 1, // TUNE [D219]
  remembered: 0.8, // TUNE [D219]
  dim: 0.4, // TUNE [D219]
  /** Rays across the cone: yours, and your allies' (degrees apart). */
  liveRayDegrees: 0.5,
  allyRayDegrees: 2.5,
  /** Allies whose sight is worked out per frame at most (a big army takes turns). */
  alliesPerFrame: 12,
  /** An ally's sight is worked out again after moving or turning this much (units, radians). */
  allyMove: 3,
  allyTurn: 0.03,
  /** …and this often (ticks) while smoke or weather drift past. */
  allyRefreshTicks: 12,
  /** Seconds an enemy takes to appear, and to fade once out of sight. */
  appearSeconds: 0.08, // TUNE
  vanishSeconds: 0.3, // TUNE
  /** Seconds the whole fog takes to lift (the setting) and settle. */
  liftSeconds: 0.45, // TUNE
  /** The respawn view's wash over the fogged field (CSS filter). */
  pickingFilter: 'saturate(.6) brightness(1.7)', // TUNE
  /** The picture: texels along the screen's longer side (it's stretched, which softens edges). */
  texels: 360,
  /** ([D253]) The same for roofs, which have lines on them. */
  roofTexels: 720, // TUNE
  /** The map remembered: world units per texel. */
  memoryCell: 12,
  /** Lit ground round yourself, and round an enemy you see where the ground itself is murky. */
  selfRadius: 34,
  bodyRadius: 26,
  /** Remembering earlier lives after a reload: a look every this many ticks of the tape. */
  recallTicks: 20,
} as const;

/** A building's roof from above: sheet metal with seams this far apart (world units). */
export const ROOF_LOOK = { color: '#354050', seam: '#4b5969', edge: '#17202a', seams: 18 } as const;
