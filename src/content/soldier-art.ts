/**
 * What the game has to know about how its soldiers were drawn. The 3D soldier himself lives in the
 * 3d-to-2d repo; `npm run bake:soldiers` checks these against him and stops if they differ.
 */

/** One scale for every pose, so a helmet is the same size standing and prone. */
export const SPRITE_PX_PER_METER = 100;

export type SoldierLayer = 'body' | 'vest' | 'weapon' | 'helmet';

/** How long going prone takes, and getting on one knee. */
export const DROP_SECONDS = 0.6;
export const KNEEL_SECONDS = 0.25;

/** How long the moves of the arms take. */
export const ACTION_SECONDS = { fire: 0.34, reload: 2.1, throw: 0.85 } as const;
export type SoldierActionId = keyof typeof ACTION_SECONDS;
export const actionSeconds = (id: SoldierActionId): number => ACTION_SECONDS[id];
