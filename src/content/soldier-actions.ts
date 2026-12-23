/**
 * Things a soldier does with the gun in his hands, played on top of any pose or animation. The
 * free animation pack has none for long guns, so these are keyframed here.
 */
export type HandPlace = 'support' | 'magazine' | 'pulled' | 'pouch';

export interface ActionKey {
  /** Seconds from the start. */
  at: number;
  /** The gun, relative to how it is held: metres back and down, degrees turned. */
  back?: number;
  down?: number;
  /** Muzzle toward the soldier's left, muzzle up, and rolled so the magazine points left. */
  left?: number;
  up?: number;
  roll?: number;
  /** Where the left hand is. */
  hand?: HandPlace;
  /** Where the magazine is from this key on. */
  magazine?: 'gun' | 'hand' | 'gone';
}

export interface SoldierAction {
  loop: boolean;
  keys: readonly ActionKey[];
}

const tilted = { back: 0.02, down: 0.05, left: 14, up: 6, roll: 58 };

export const SOLDIER_ACTIONS = {
  fire: {
    loop: true,
    keys: [
      { at: 0 },
      { at: 0.08, back: 0.055, up: 2.5 },
      { at: 0.18, back: 0.025, up: 1 },
      { at: 0.34 },
    ],
  },
  /** Starts with the arm coming over; he takes the next one from his belt on the way back. */
  throw: {
    loop: false,
    keys: [
      { at: 0, back: 0.3, down: -0.28, left: 0 },
      { at: 0.1, back: -0.2, down: -0.12, magazine: 'gone' },
      { at: 0.24, back: -0.12, down: 0.2, left: 30, magazine: 'gone' },
      { at: 0.45, back: 0.26, down: 0.34, magazine: 'gone' },
      { at: 0.6, back: 0.26, down: 0.34, magazine: 'gun' },
      { at: 0.85 },
    ],
  },
  reload: {
    loop: false,
    keys: [
      { at: 0 },
      { at: 0.25, ...tilted },
      { at: 0.5, ...tilted, hand: 'magazine', magazine: 'hand' },
      { at: 0.7, ...tilted, hand: 'pulled' },
      { at: 1, ...tilted, hand: 'pouch', magazine: 'gone' },
      { at: 1.2, ...tilted, hand: 'pouch', magazine: 'hand' },
      { at: 1.55, ...tilted, hand: 'pulled' },
      { at: 1.7, ...tilted, hand: 'magazine', magazine: 'gun' },
      { at: 1.8, ...tilted, back: 0, hand: 'magazine' },
      { at: 2 },
      { at: 2.1 },
    ],
  },
} as const satisfies Record<string, SoldierAction>;

export type SoldierActionId = keyof typeof SOLDIER_ACTIONS;
/** What the lab plays with any gun. Throwing needs something to throw. */
export const SOLDIER_ACTION_IDS = ['fire', 'reload'] as const satisfies readonly SoldierActionId[];

export function actionSeconds(id: SoldierActionId): number {
  return SOLDIER_ACTIONS[id].keys.at(-1)!.at;
}

export interface ActionMoment {
  back: number;
  down: number;
  left: number;
  up: number;
  roll: number;
  /** The left hand is `blend` of the way from one place to the other. */
  hand: { from: HandPlace; to: HandPlace; blend: number };
  magazine: 'gun' | 'hand' | 'gone';
}

/** Where everything is, `seconds` into an action. */
export function actionAt(id: SoldierActionId, seconds: number): ActionMoment {
  const keys: readonly ActionKey[] = SOLDIER_ACTIONS[id].keys;
  const next = keys.findIndex((k) => k.at > seconds);
  const i = next < 0 ? keys.length - 1 : Math.max(0, next - 1);
  const a = keys[i]!;
  const b = keys[i + 1] ?? a;
  const line = b === a ? 0 : (seconds - a.at) / (b.at - a.at);
  const blend = line * line * (3 - 2 * line);
  const mix = (part: 'back' | 'down' | 'left' | 'up' | 'roll'): number =>
    (a[part] ?? 0) + ((b[part] ?? 0) - (a[part] ?? 0)) * blend;
  return {
    back: mix('back'),
    down: mix('down'),
    left: mix('left'),
    up: mix('up'),
    roll: mix('roll'),
    hand: { from: a.hand ?? 'support', to: b.hand ?? 'support', blend },
    magazine:
      keys
        .slice(0, i + 1)
        .filter((k) => k.magazine)
        .at(-1)?.magazine ?? 'gun',
  };
}
