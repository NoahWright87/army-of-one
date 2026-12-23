/**
 * Poses for the 3D soldier that sprites are rendered from (`?scene=soldier-lab`).
 *
 * A pose says where things *go* (feet, gun, which way the chest faces); the rig works out the
 * joints. That keeps poses readable, lets hands follow whichever gun is held, and gives a pose
 * editor something to drag.
 *
 * Soldier space, in metres: +x is forward (where the gun points), +y is up, +z is the soldier's
 * right. Seen from the game's camera, +x is right on the sprite and +z is down.
 */
export type Vec3 = readonly [number, number, number];

/** Which way a body part faces: `up` runs toward the crown, `front` out of the chest or face. */
export interface Facing {
  up: Vec3;
  front: Vec3;
}

export interface LegPose {
  ankle: Vec3;
  /** The way the knee points. */
  knee: Vec3;
  /** Heel to toe, and out of the top of the foot. */
  toe: Vec3;
  instep: Vec3;
}

export interface SoldierPose {
  /** Sprite size in px, and the ground point (x, z) that lands on its center. */
  canvas: number;
  pivot: readonly [number, number];
  pelvis: Facing & { at: Vec3 };
  chest: Facing;
  head: Facing;
  /** The gun's trigger, and its direction. Hands go to the gun's own grips. */
  gun: { at: Vec3; forward: Vec3 };
  /** The way each elbow points. */
  elbows: { left: Vec3; right: Vec3 };
  legs: { left: LegPose; right: LegPose };
  /** Bottom to top. */
  layers: readonly SoldierLayer[];
}

export const SOLDIER_LAYERS = ['body', 'vest', 'weapon', 'helmet'] as const;
export type SoldierLayer = (typeof SOLDIER_LAYERS)[number];

/** One scale for every pose, so a helmet is the same size standing and prone. */
export const SPRITE_PX_PER_METER = 100; // TUNE

export const SOLDIER_POSE_IDS = ['standing', 'prone'] as const;
export type SoldierPoseId = (typeof SOLDIER_POSE_IDS)[number];

export const SOLDIER_POSES: Record<SoldierPoseId, SoldierPose> = {
  standing: {
    canvas: 128,
    pivot: [0, 0],
    pelvis: { at: [-0.1, 0.87, 0], up: [0.05, 1, 0], front: [0.9, 0, 0.4] },
    chest: { up: [0.16, 1, 0], front: [0.86, -0.14, 0.5] },
    head: { up: [0.05, 1, 0], front: [1, 0, 0] },
    gun: { at: [0.13, 1.33, 0.17], forward: [1, 0, 0] },
    elbows: { left: [-0.1, -0.8, -0.6], right: [-0.4, -0.5, 0.75] },
    legs: {
      left: { ankle: [0.1, 0.09, -0.16], knee: [1, 0, -0.1], toe: [1, -0.3, 0], instep: [0, 1, 0] },
      right: {
        ankle: [-0.24, 0.09, 0.14],
        knee: [0.8, 0, 0.5],
        toe: [0.8, -0.3, 0.55],
        instep: [0, 1, 0],
      },
    },
    layers: ['body', 'vest', 'weapon', 'helmet'],
  },
  prone: {
    canvas: 256,
    pivot: [-0.3, 0],
    pelvis: { at: [-0.42, 0.13, -0.05], up: [1, 0.05, 0.08], front: [0.05, -1, 0] },
    chest: { up: [0.96, 0.28, 0.06], front: [0.28, -0.96, 0] },
    head: { up: [0.3, 0.95, 0], front: [0.95, -0.3, 0] },
    gun: { at: [0.36, 0.3, 0.09], forward: [1, 0, 0] },
    elbows: { left: [0, -0.5, -0.9], right: [-0.1, -0.5, 0.9] },
    legs: {
      // One leg straight back; the other hitched out at the knee, its boot tucked back in.
      left: {
        ankle: [-1.22, 0.1, -0.22],
        knee: [0, -1, -0.2],
        toe: [-0.85, -0.2, -0.45],
        instep: [0, -1, -0.3],
      },
      right: {
        ankle: [-0.95, 0.09, 0.2],
        knee: [0.3, 0, 1],
        toe: [-0.75, -0.1, 0.55],
        instep: [0.4, -0.5, 0.6],
      },
    },
    layers: ['weapon', 'body', 'vest', 'helmet'],
  },
};
