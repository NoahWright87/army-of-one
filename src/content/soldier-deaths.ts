/**
 * How soldiers go down, and what a blast leaves of them. The falls are recorded from a ragdoll by
 * `npm run bake:soldiers` (3d-to-2d); the game picks one by where the shot came from. Pure.
 */
import type { PackArmor } from './soldier-pack';

/** Where he ends up, from his own point of view. */
export type FallWay = 'ahead' | 'back' | 'side';

/** The recorded falls, by their name in the 3d-to-2d tool (its `src/soldier/deaths.ts` has the shoves). */
export const FALLS = {
  /** Shot in the back: flat on his face. */
  faceDown: { way: 'ahead' },
  /** Stumbles a step, then down over one shoulder. */
  stumble: { way: 'ahead' },
  /** Shot from in front: over backwards. */
  onBack: { way: 'back' },
  /** Knocked off his feet. */
  thrownBack: { way: 'back' },
  /** Knees give way, then he tips forward, whichever way the shot came from. */
  crumple: { way: 'ahead' },
  /** Hit in the shoulder: spun around on the way down. */
  spin: { way: 'side' },
  /** Sideways ones fall to his right; the game also shows every fall mirrored. */
  sideways: { way: 'side' },
} as const satisfies Record<string, { way: FallWay }>;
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

/** What a blast takes apart. */
export type PieceId = string;
const LIMBS = ['upperArm', 'foreArm', 'thigh', 'shin'];
export const PIECE_IDS: readonly PieceId[] = [
  'chest',
  'hips',
  'head',
  ...['l', 'r'].flatMap((side) => LIMBS.map((limb) => `${limb}_${side}`)),
];
/** Rolls away on its own. */
export const HELMET_PIECE = 'helmet';
/** A raw end, bone pointing along +x. Goes under a piece wherever something tore. */
export const STUMP_PIECE = 'stump';

export const deathSheet = (armor: PackArmor): string => `death_${armor}`;
/** Apart from the falls, so blood gets colors of its own. */
export const piecesSheet = (armor: PackArmor): string => `pieces_${armor}`;
export const DROPPED_SHEET = 'dropped';
export const fallSet = (id: FallId): `fall.${FallId}` => `fall.${id}`;
/** Once he has landed: head ahead, his middle in the center. For bodies a blast throws around. */
export const lyingSet = (id: FallId): `lying.${FallId}` => `lying.${id}`;
export const pieceSet = (id: PieceId): `piece.${PieceId}` => `piece.${id}`;
