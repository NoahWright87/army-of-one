/** ([Q94], prototype) How painted heights are drawn, over whatever the ground is. PLACEHOLDER look. */
export const RELIEF = {
  /** World units per pixel of the shading. */
  pixel: 2, // TUNE
  /**
   * Lighter for every step up, darker for every step down: each covers this share of what's left of
   * the ground's own colour. The main cue, so it's stronger than the light on slopes.
   */
  lightPerStep: 0.24, // TUNE
  darkPerStep: 0.42, // TUNE
  /** Slopes: the side facing the light (top left) is lit, the other in shade. */
  slopeLight: 0.22, // TUNE
  slopeDark: 0.2, // TUNE
  /** World units the light on slopes is smoothed over, or every tile would show. */
  slopeBlur: 30, // TUNE
  /** Cliffs: a band of rock at the foot (world units per step), a shadow away from the light. */
  facePerStep: 9, // TUNE
  shadowPerStep: 26, // TUNE
  shadow: 0.42, // TUNE
  /** A cliff's top edge. */
  rim: 0.55, // TUNE
  rock: 0x4a3d30,
  rockLit: 0x9a8468,
} as const;
