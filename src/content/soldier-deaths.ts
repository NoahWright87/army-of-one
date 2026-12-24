/**
 * How soldiers go down, and what a blast leaves of them. The falls are recorded from a ragdoll by
 * `npm run bake:soldiers`; the game picks one by where the shot came from. Pure.
 */
import type { PackArmor } from './soldier-pack';

/** Where he ends up, from his own point of view. */
export type FallWay = 'ahead' | 'back' | 'side';

export interface FallDef {
  way: FallWay;
  /** Seconds his legs hold him up. */
  stiff: number;
  /** What the hit does to him: meters per second ahead, up and to his right, per joint. */
  shoves: readonly { point: string; speed: readonly [number, number, number] }[];
}

/** One push for the whole upper body. */
const upper = (
  ahead: number,
  up: number,
  right: number,
  twist = 0,
): { point: string; speed: readonly [number, number, number] }[] => [
  ...['chest', 'chestF', 'chestU', 'neck', 'head', 'headF', 'headU'].map((point) => ({
    point,
    speed: [ahead, up, right] as const,
  })),
  { point: 'shoulderL', speed: [ahead + twist, up, right] as const },
  { point: 'shoulderR', speed: [ahead - twist, up, right] as const },
];

/** TUNE all of them. Sideways ones fall to his right; the game also shows every fall mirrored. */
export const FALLS = {
  /** Shot in the back: flat on his face. */
  faceDown: { way: 'ahead', stiff: 0.6, shoves: upper(2.6, 0, 0.2) },
  /** Stumbles a step, then down over one shoulder. */
  stumble: {
    way: 'ahead',
    stiff: 0.3,
    shoves: [
      ...upper(2.2, 0.2, 0.7, 1.6),
      { point: 'ankleR', speed: [3.4, 0.8, 0] },
      { point: 'kneeR', speed: [2.6, 0.4, 0] },
    ],
  },
  /** Shot from in front: over backwards. */
  onBack: { way: 'back', stiff: 0.45, shoves: upper(-2.7, 0, -0.2) },
  /** Knocked off his feet. */
  thrownBack: {
    way: 'back',
    stiff: 0.12,
    shoves: [
      ...upper(-3.6, 0.8, 0.5, -1.2),
      { point: 'pelvis', speed: [-2, 1, 0] },
      { point: 'ankleL', speed: [1.6, 1.4, -0.4] },
    ],
  },
  /** Knees give way, then he tips forward, whichever way the shot came from. */
  crumple: { way: 'ahead', stiff: 0.02, shoves: upper(0.9, 0, -0.5, 0.8) },
  /** Hit in the shoulder: spun around on the way down. */
  spin: { way: 'side', stiff: 0.35, shoves: upper(-0.6, 0, 1.6, -4.2) },
  sideways: { way: 'side', stiff: 0.4, shoves: upper(0.1, 0, 2.6) },
} as const satisfies Record<string, FallDef>;
export type FallId = keyof typeof FALLS;
export const FALL_IDS = Object.keys(FALLS) as FallId[];
export const FALL_SECONDS = 0.75;
/** Comes out even with frames skipped, like every other move. */
export const FALL_FRAMES = 19;

/** Falls for a shot that pushes him this way. A crumple fits them all. */
export const FALLS_BY_WAY: Record<FallWay, readonly FallId[]> = {
  ahead: ['faceDown', 'stumble', 'crumple'],
  back: ['onBack', 'thrownBack', 'onBack', 'crumple', 'spin'],
  side: ['sideways', 'spin', 'crumple'],
};

/** What comes apart, by the joints that go with it, and which end was torn (joint names). */
export interface PieceDef {
  bones: readonly string[];
  /** The way the piece lies: from this joint to that one, along the sprite's +x. */
  along: readonly [from: string, to: string];
  torn: readonly string[];
  /** How wide the wound is, in meters. */
  wound: number;
}
const TRUNK = ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'clavicle_l', 'clavicle_r'] as const;
const limb = (side: 'l' | 'r') => ({
  [`upperArm_${side}`]: {
    bones: [`upperarm_${side}`],
    along: [`upperarm_${side}`, `lowerarm_${side}`],
    torn: [`upperarm_${side}`, `lowerarm_${side}`],
    wound: 0.05,
  },
  [`foreArm_${side}`]: {
    bones: [`lowerarm_${side}`],
    along: [`lowerarm_${side}`, `hand_${side}`],
    torn: [`lowerarm_${side}`],
    wound: 0.045,
  },
  [`thigh_${side}`]: {
    bones: [`thigh_${side}`],
    along: [`thigh_${side}`, `calf_${side}`],
    torn: [`thigh_${side}`, `calf_${side}`],
    wound: 0.075,
  },
  [`shin_${side}`]: {
    bones: [`calf_${side}`],
    along: [`calf_${side}`, `foot_${side}`],
    torn: [`calf_${side}`],
    wound: 0.06,
  },
  [`leg_${side}`]: {
    bones: [`thigh_${side}`, `calf_${side}`],
    along: [`thigh_${side}`, `foot_${side}`],
    torn: [`thigh_${side}`],
    wound: 0.08,
  },
});
export const PIECES: Record<string, PieceDef> = {
  chest: {
    bones: ['spine_02', 'spine_03', 'clavicle_l', 'clavicle_r'],
    along: ['spine_02', 'neck_01'],
    torn: ['spine_02', 'neck_01', 'upperarm_l', 'upperarm_r'],
    wound: 0.075,
  },
  hips: {
    bones: ['pelvis', 'spine_01'],
    along: ['pelvis', 'spine_02'],
    torn: ['spine_02', 'thigh_l', 'thigh_r'],
    wound: 0.085,
  },
  head: { bones: ['neck_01', 'Head'], along: ['neck_01', 'Head'], torn: ['neck_01'], wound: 0.05 },
  /** All of him but the limbs. */
  trunk: {
    bones: [...TRUNK, 'neck_01', 'Head'],
    along: ['pelvis', 'Head'],
    torn: ['thigh_l', 'thigh_r', 'upperarm_l'],
    wound: 0.08,
  },
  ...limb('l'),
  ...limb('r'),
} as Record<string, PieceDef>;
export type PieceId = string;
export const PIECE_IDS: readonly PieceId[] = Object.keys(PIECES);
/** Rolls away on its own. */
export const HELMET_PIECE = 'helmet';

export const deathSheet = (armor: PackArmor): string => `death_${armor}`;
/** Apart from the falls, so blood gets colors of its own. */
export const piecesSheet = (armor: PackArmor): string => `pieces_${armor}`;
export const DROPPED_SHEET = 'dropped';
export const fallSet = (id: FallId): `fall.${FallId}` => `fall.${id}`;
/** Once he has landed: head ahead, his middle in the center. For bodies a blast throws around. */
export const lyingSet = (id: FallId): `lying.${FallId}` => `lying.${id}`;
export const pieceSet = (id: PieceId): `piece.${PieceId}` => `piece.${id}`;
