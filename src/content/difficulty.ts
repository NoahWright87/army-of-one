/**
 * (PHASE16) Difficulty presets, chosen per campaign ([D134]): how rich the enemy is (it shapes
 * the generated levels, so it's fixed once a campaign starts), the money you start with, and
 * tuning on top of the defaults (AI handicaps [D132], regeneration [D133]). Normal is the
 * defaults. All numbers are tuning.
 */
import type { StringKey } from './strings';
import type { DeepPartial, Tuning } from './tuning';

export type Difficulty = 'easy' | 'normal' | 'hard';

export const DIFFICULTIES: readonly Difficulty[] = ['easy', 'normal', 'hard'];

export interface DifficultyDef {
  nameKey: StringKey;
  blurbKey: StringKey;
  /** Enemy budgets × this (still capped at a level's full budget). */
  budget: number;
  /** Money the campaign starts with. */
  startMoney: number;
  /** On top of DEFAULT_TUNING for the campaign's battles (your F2 settings still win). */
  tuning: DeepPartial<Tuning>;
}

export const DIFFICULTY: Readonly<Record<Difficulty, DifficultyDef>> = {
  easy: {
    nameKey: 'difficulty.easy',
    blurbKey: 'difficulty.easy.blurb',
    budget: 0.6, // TUNE
    startMoney: 150, // TUNE
    tuning: {
      soldier: { regen: { perSecond: 4, delaySeconds: 3 } }, // TUNE
      ai: {
        sightRange: 520, // TUNE: your rifle's range
        reactionSeconds: 0.55, // TUNE
        // [D195]/[D196]: rattled longer, barely leads, wide grouping: hits you when it's lucky.
        shake: {
          aimError: 0.28, // TUNE
          switchSeconds: 0.9, // TUNE
          nearMissSeconds: 0.9, // TUNE
          hitSeconds: 1.4, // TUNE
          maxSeconds: 2.5, // TUNE
        },
        leadShare: 0.2, // TUNE
        aimError: 0.08, // TUNE
        distanceAimError: 0.05, // TUNE
        rushRatio: 3, // TUNE: they need more of an edge to rush
        // (Prototype, [Q73]) Easy hunkers but bunches up and comes straight at you.
        tactics: {
          spacing: 0,
          flank: 0,
          coordinate: false,
          lobUnseen: false,
          supportFire: false,
          // [D202] Easy reads the field slowly and short-sightedly: it bunches, walks through
          // danger, treats guns' arcs as circles and doesn't focus fire.
          field: {
            repickSeconds: 1.5,
            searchMeters: 6,
            routeWeight: 0,
            claims: false,
            cones: false,
            focus: 0,
            // [D203] …takes the straight way, and doesn't go looking.
            pathDanger: 0,
            investigate: false,
          },
        },
      },
    },
  },
  normal: {
    nameKey: 'difficulty.normal',
    blurbKey: 'difficulty.normal.blurb',
    budget: 1,
    startMoney: 100, // TUNE [D51]
    tuning: {},
  },
  hard: {
    nameKey: 'difficulty.hard',
    blurbKey: 'difficulty.hard.blurb',
    budget: 1.4, // TUNE
    startMoney: 100, // TUNE
    tuning: {
      soldier: { regen: { perSecond: 0 } }, // [D133]: off on Hard
      ai: {
        sightRange: 650, // TUNE
        reactionSeconds: 0.25, // TUNE
        // [D195]/[D196]: steady under fire, leads well.
        shake: {
          aimError: 0.14, // TUNE
          switchSeconds: 0.35, // TUNE
          nearMissSeconds: 0.35, // TUNE
          hitSeconds: 0.6, // TUNE
          maxSeconds: 1.5, // TUNE
        },
        leadShare: 0.9, // TUNE
        aimError: 0.05, // TUNE
        distanceAimError: 0.01, // TUNE
        burstPauseSeconds: 0.25, // TUNE
        rushRatio: 1.5, // TUNE
        // (Prototype, [Q73]) Hard spreads wider and flanks hardest.
        tactics: {
          spacing: 2.5,
          flank: 1,
          zigzag: 1,
          // [D202] Hard re-reads the field often and looks further.
          field: {
            repickSeconds: 0.4,
            searchMeters: 20,
            routeWeight: 1,
            focus: 1,
            // [D203] …keeps to cover more, and hunts what it senses.
            pathDanger: 3,
            investigateCourage: 3,
          },
        },
      },
    },
  },
};

/** A training course's enemies fight like Easy's. Only the AI: everyone's stats stay the game's. */
export const TRAINING_TUNING: DeepPartial<Tuning> = { ai: DIFFICULTY.easy.tuning.ai };

export function isDifficulty(v: unknown): v is Difficulty {
  return v === 'easy' || v === 'normal' || v === 'hard';
}
