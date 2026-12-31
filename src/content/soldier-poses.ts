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

/**
 * Behind cover: one knee down, that boot out behind, the other foot kept off the
 * sandbags. Chest and hips stay
 * right above where standing has them, so the standing upper bodies fit.
 */
const BRACED: SoldierPose = {
  ...SOLDIER_POSES.standing,
  pelvis: { ...SOLDIER_POSES.standing.pelvis, at: [-0.1, 0.46, 0] },
  gun: { ...SOLDIER_POSES.standing.gun, at: [0.13, 0.92, 0.17] },
  legs: {
    left: {
      ankle: [0.14, 0.09, -0.24],
      knee: [0.8, 0.6, -0.3],
      toe: [1, -0.1, -0.1],
      instep: [0, 1, 0],
    },
    right: {
      ankle: [-0.44, 0.12, 0.2],
      knee: [0.6, -0.8, 0.2],
      toe: [-0.8, -0.5, 0.1],
      instep: [-0.5, 0.8, 0],
    },
  },
};
/** The pose part way (0 to 1) from standing to kneeling. */
export const kneelPose = (progress: number): SoldierPose =>
  blendPose(SOLDIER_POSES.standing, BRACED, progress);

/** Going prone: down on one knee, then forward onto the elbows. Standing up is the same, reversed. */
const KNEEL: SoldierPose = {
  ...SOLDIER_POSES.standing,
  pelvis: { at: [-0.2, 0.5, 0], up: [0.35, 1, 0], front: [0.95, -0.2, 0.3] },
  chest: { up: [0.55, 0.9, 0], front: [0.85, -0.45, 0.35] },
  head: { up: [0.2, 1, 0], front: [1, -0.15, 0] },
  gun: { at: [0.24, 0.9, 0.16], forward: [1, 0, 0] },
  legs: {
    left: {
      ankle: [0.12, 0.09, -0.16],
      knee: [1, 0.2, -0.2],
      toe: [1, -0.2, 0],
      instep: [0, 1, 0],
    },
    right: {
      ankle: [-0.6, 0.12, 0.15],
      knee: [0.7, -0.6, 0.2],
      toe: [-0.3, -1, 0.1],
      instep: [-1, 0.3, 0],
    },
  },
};
const DIVE: SoldierPose = {
  ...SOLDIER_POSES.prone,
  pelvis: { at: [-0.36, 0.32, -0.02], up: [1, 0.35, 0.04], front: [0.35, -1, 0.05] },
  chest: { up: [0.95, 0.4, 0.03], front: [0.4, -0.95, 0.05] },
  head: { up: [0.3, 1, 0], front: [1, -0.25, 0] },
  gun: { at: [0.34, 0.5, 0.11], forward: [1, 0, 0] },
  legs: {
    left: {
      ankle: [-0.8, 0.12, -0.2],
      knee: [0.5, -0.8, -0.3],
      toe: [-0.6, -0.8, -0.2],
      instep: [-0.4, -0.7, -0.2],
    },
    right: {
      ankle: [-0.95, 0.12, 0.18],
      knee: [0.3, -0.7, 0.6],
      toe: [-0.75, -0.5, 0.3],
      instep: [-0.3, -0.7, 0.3],
    },
  },
};
const DROP: readonly (readonly [at: number, pose: SoldierPose])[] = [
  [0, SOLDIER_POSES.standing],
  [0.4, KNEEL],
  [0.75, DIVE],
  [1, SOLDIER_POSES.prone],
];
/** How long going prone takes when nothing else sets the pace. */
/** Meters per second from which he runs flat out, leaning into it. */
export const SPRINT_PACE = 5.6; // TUNE
/** How far off his facing he can go before his legs no longer fit (cosines; two, so he doesn't flicker). */
export const SIDEWAYS = { start: 0.42, stop: 0.55 }; // TUNE

export const DROP_SECONDS = 0.6; // TUNE
/** Down behind cover, and up again. */
export const KNEEL_SECONDS = 0.25; // TUNE
export const CRAWL_SECONDS = 1; // TUNE: one loop, as the lab plays it

/** The pose part way (0 to 1) from standing to prone. */
export function dropPose(progress: number): SoldierPose {
  const at = Math.min(1, Math.max(0, progress));
  const next = Math.max(
    1,
    DROP.findIndex(([t]) => t >= at),
  );
  const [t0, a] = DROP[next - 1]!;
  const [t1, b] = DROP[next]!;
  return blendPose(a, b, (at - t0) / (t1 - t0));
}

function blendPose(a: SoldierPose, b: SoldierPose, blend: number): SoldierPose {
  if (blend <= 0) return a;
  if (blend >= 1) return b;
  const mix = (from: unknown, to: unknown): unknown => {
    if (typeof from === 'number') return from + ((to as number) - from) * blend;
    if (Array.isArray(from)) return from.map((v, i) => mix(v, (to as unknown[])[i]));
    return Object.fromEntries(
      Object.entries(from as object).map(([k, v]) => [
        k,
        mix(v, (to as Record<string, unknown>)[k]),
      ]),
    );
  };
  const parts = ({ pelvis, chest, head, gun, elbows, legs }: SoldierPose) => ({
    pelvis,
    chest,
    head,
    gun,
    elbows,
    legs,
  });
  const { canvas, pivot, layers } = blend < 0.5 ? a : b;
  return { canvas, pivot, layers, ...(mix(parts(a), parts(b)) as ReturnType<typeof parts>) };
}

/**
 * Crawling: the legs take turns hitching up, and the gun is pushed ahead and followed. The chest
 * stays put, so the vest and helmet are the prone ones. `phase` is 0 to 1 per loop.
 */
export function crawlPose(phase: number): SoldierPose {
  const prone = SOLDIER_POSES.prone;
  const flip = ([x, y, z]: Vec3): Vec3 => [x, y, -z];
  const mirror = (leg: LegPose): LegPose => ({
    ankle: flip(leg.ankle),
    knee: flip(leg.knee),
    toe: flip(leg.toe),
    instep: flip(leg.instep),
  });
  const { left, right } = prone.legs;
  const other: SoldierPose = { ...prone, legs: { left: mirror(right), right: mirror(left) } };
  const turn = phase * Math.PI * 2;
  const pose = blendPose(prone, other, (1 - Math.cos(turn)) / 2);
  const [x, y, z] = prone.gun.at;
  return { ...pose, gun: { ...prone.gun, at: [x + Math.sin(turn * 2) * 0.035, y, z] } };
}
