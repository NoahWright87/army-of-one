import { SOUND_METERS_PER_SECOND } from './tuning';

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
  /** Allies whose sight is worked out per look (`everyMs`) at most (a big army takes turns). */
  alliesPerFrame: 18,
  /** An ally's sight is worked out again after moving or turning this much (units, radians). */
  allyMove: 3,
  allyTurn: 0.03,
  /** …and this often (ticks) while smoke or weather drift past. */
  allyRefreshTicks: 12,
  /** Seconds an enemy takes to appear, and to fade once out of sight. */
  appearSeconds: 0.08, // TUNE
  vanishSeconds: 1.2, // TUNE [D242]
  /** ([D242]) Seconds the ground takes to light up, and to go dark once nobody looks. */
  lightSeconds: 0.15, // TUNE
  darkenSeconds: 1.2, // TUNE
  /** ([D242]) How dark known ground is that only smoke hides: not a hard black shadow. */
  veiled: 0.6, // TUNE
  /** Milliseconds between looks at who sees what (30 a second: the fading hides the steps). */
  everyMs: 25,
  /** Seconds the whole fog takes to lift (the setting) and settle. */
  liftSeconds: 0.45, // TUNE
  /** The respawn view's wash over the fogged field (CSS filter). */
  pickingFilter: 'saturate(.6) brightness(1.7)', // TUNE
  /** The picture: texels along the screen's longer side (it's stretched, which softens edges)… */
  texels: 256,
  /** …and edges softened over this many of them each way. */
  blur: 2, // TUNE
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
export const ROOF_LOOK = {
  color: '#354050',
  seam: '#4b5969',
  edge: '#17202a',
  seams: 18,
  /** Roofs coming off as you step inside, and back on. */
  liftSeconds: 0.25, // TUNE
} as const;
/**
 * ([D245]) A distant blast: the same sound without its highs (Hz), slower and so deeper, then
 * overdriven: the crackle that adds is what a phone's speaker can play of it.
 */
export const MUFFLE = {
  cutoffHz: 650, // TUNE
  drive: 3, // TUNE
  crackleHz: 900, // TUNE
  rate: 0.8, // TUNE
} as const;

/** Rings round noises in the dark ([D243]). How far each sound carries is `tuning.senses.sounds`. */
export const SOUND_RIPPLES = {
  /** Guns, engines, footsteps: a ring this share of how far the sound carries, and at least… */
  sizeShare: 0.12, // TUNE: a tank 5.4 m, a rifle 4.8 m, a runner 1.4 m, a walker 0.8 m
  minMeters: 0.6, // TUNE
  lifeSeconds: 0.7, // TUNE
  /** Opacity right next to you, and what's left of that at the edge of hearing. */
  strength: 0.75, // TUNE
  farShare: 0.3, // TUNE
  /** Quieter sounds are fainter: at full strength when they carry about this far. */
  quietShare: 0.15, // TUNE
  fullMeters: 25, // TUNE: a walker 40%, a runner 63%
  /** One ring per noise-maker this often at most. */
  everySeconds: 0.3, // TUNE
  /** Slower than this (units per second) makes no sound. */
  stillSpeed: 20, // TUNE
  color: 0xffb8a6,
  width: 2,
  /** Explosions and launches: a wave that travels to you and fades a little past you. */
  waveCarry: 2, // TUNE: heard from this × as far as the AI hears it (an explosion: 140 m)
  waveMetersPerSecond: SOUND_METERS_PER_SECOND,
  wavePastMeters: 12, // TUNE
  waveStrength: 0.35, // TUNE
  /** ([D245]) The sound the wave brings: this × the usual volume close by, and from furthest off. */
  farGain: 0.6, // TUNE
  farGainMin: 0.15, // TUNE
  waveEverySeconds: 0.2, // TUNE: a barrage is a pulse, not a wall
  waveColor: 0xdfe8ee,
  waveWidth: 5,
  /** At most this many at a time; circles are drawn as this many lines, or one per so many units. */
  maxRings: 24,
  maxWaves: 8,
  segments: 40,
  segmentUnits: 14,
} as const;
