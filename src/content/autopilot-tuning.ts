import { CAMPAIGN_AUTOPILOT, type AutopilotTuning } from './tuning';
import { meters, toMeters } from './units';

type NumericKey = Exclude<keyof AutopilotTuning, 'tactics' | 'firingDistanceShares'>;
type TacticKey = keyof AutopilotTuning['tactics'];

export interface AutopilotKnob {
  key: string;
  min: number;
  max: number;
  step: number;
  unit?: 'm' | 's' | 'ms';
  get(tuning: AutopilotTuning): number;
  set(tuning: AutopilotTuning, value: number): void;
}

function knob(
  key: NumericKey,
  min = 0,
  max = 100,
  step = 0.05,
  unit?: AutopilotKnob['unit'],
): AutopilotKnob {
  return {
    key,
    min,
    max,
    step,
    unit,
    get: (tuning) => (unit === 'm' ? toMeters(tuning[key]) : tuning[key]),
    set: (tuning, value) => {
      tuning[key] = unit === 'm' ? meters(value) : value;
    },
  };
}

function tactic(key: TacticKey): AutopilotKnob {
  return {
    key,
    min: key === 'allyOpportunityBase' || key === 'allyOpportunityScale' ? 0 : 0.01,
    max: 20,
    step: 0.05,
    get: (tuning) => tuning.tactics[key],
    set: (tuning, value) => {
      tuning.tactics[key] = value;
    },
  };
}

function firingShare(index: number): AutopilotKnob {
  return {
    key: `firingDistanceShares[${index}]`,
    min: 0.05,
    max: 1,
    step: 0.05,
    get: (tuning) => tuning.firingDistanceShares[index]!,
    set: (tuning, value) => {
      tuning.firingDistanceShares[index] = value;
    },
  };
}

export const AUTOPILOT_KNOB_GROUPS = [
  {
    id: 'combat',
    knobs: [
      ...Object.keys(CAMPAIGN_AUTOPILOT.tactics).map((key) => tactic(key as TacticKey)),
      knob('woundedFocus', 0, 1),
    ],
  },
  {
    id: 'formation',
    knobs: [
      knob('fallbackHp', 0, 1),
      knob('regroupHp', 0, 1),
      knob('idleAimDistance', 0.1, 30, 0.1, 'm'),
      firingShare(0),
      firingShare(1),
      knob('firingSampleCount', 1, 64, 1),
      knob('rallySpacing', 0.25, 40, 0.25, 'm'),
      knob('firstRallySpacing', 0.25, 40, 0.25, 'm'),
      knob('rallyArrival', 0.05, 10, 0.05, 'm'),
      knob('gunnerRallyArrival', 0.05, 10, 0.05, 'm'),
      knob('rallyCoverSearch', 0, 20, 0.1, 'm'),
      knob('rallySeconds', 0, 60, 0.25, 's'),
      knob('rallyWithCompanySeconds', 0, 60, 0.25, 's'),
      knob('supportSeconds', 0, 60, 0.25, 's'),
      knob('catchUpDistance', 0.1, 40, 0.1, 'm'),
      knob('formationDistance', 0.1, 20, 0.1, 'm'),
      knob('infantryPace', 0.05, 1),
      knob('formationLeadPace', 0.05, 1),
      knob('shieldLeadPace', 0.05, 1),
      knob('livesPerApproach', 1, 30, 1),
      knob('approachThreatMargin', 0, 100, 1),
      knob('rescueSeconds', 0, 120, 1, 's'),
      knob('rescueSpeedShare', 0, 2),
      knob('rescueReach', 0, 40, 0.5, 'm'),
      knob('waitForFriendsSeconds', 0, 60, 0.5, 's'),
      knob('crowdRadius', 0, 20, 0.5, 'm'),
      knob('crowdRouteSeconds', 0, 120, 1, 's'),
      knob('crowdRouteCost', 0, 4, 0.1),
      knob('crowdSeconds', 0, 60, 0.5, 's'),
      knob('crowdOpportunity', 0, 1),
      knob('breachCost', 0, 10, 0.1),
      knob('breachMaxSeconds', 0, 300, 1, 's'),
      knob('breachClearShare', 0, 1),
      knob('breachReach', 0, 1),
      knob('breachUnderFireSeconds', 0, 60, 0.5, 's'),
      knob('tradeRadius', 0, 30, 0.5, 'm'),
      knob('tradeClearShare', 0, 1),
      knob('tradeGain', 0, 5),
      knob('tradeMaxCost', 0, 10, 0.05),
      knob('tradeFalloff', 0, 1),
      knob('tradeMovingHits', 0, 1),
      knob('tradeSlowTurnSeconds', 0, 10, 0.1, 's'),
      knob('tradeMemorySeconds', 0, 60, 0.5, 's'),
      knob('quietRelief', 0, 1),
      knob('quietDelaySeconds', 0.1, 10, 0.1, 's'),
      knob('ordnanceSeconds', 0, 20, 0.1, 's'),
      knob('ordnanceGain', 0, 10, 0.05),
      knob('ordnanceMinDamage', 0, 100, 1),
      knob('ordnanceFriend', 0, 10, 0.1),
      knob('ordnanceCalm', 0, 1),
      knob('ordnanceMoving', 0, 1),
      knob('musterRatio', 0.5, 20, 0.1),
      knob('overwhelmedRatio', 0.5, 50, 0.1),
      knob('musterMemorySeconds', 0, 60, 0.5, 's'),
      knob('musterAgainSeconds', 0, 300, 1, 's'),
      knob('musterMax', 0, 20, 1),
      knob('musterRadius', 0, 40, 0.5, 'm'),
      knob('musterQuietSeconds', 0, 30, 0.5, 's'),
      knob('musterSlackSeconds', 0, 60, 0.5, 's'),
    ],
  },
  {
    id: 'deployment',
    knobs: [
      knob('maxDeployments', 1, 10000, 1),
      knob('stalledSeconds', 1, 600, 1, 's'),
      knob('guardRadius', 0.5, 40, 0.5, 'm'),
      knob('quietSeconds', 1, 1800, 1, 's'),
      knob('progressDistance', 0.05, 10, 0.05, 'm'),
      knob('safeEnemyDistance', 0, 100, 0.1, 'm'),
      knob('safeProjectileDistance', 0, 30, 0.1, 'm'),
      knob('safeDamageLookbackSeconds', 0, 30, 0.1, 's'),
      knob('failedResumesBeforeFresh', 1, 50, 1),
      knob('quickDeathSeconds', 0, 60, 0.5, 's'),
      knob('resumeRescueSeconds', 0, 300, 1, 's'),
      knob('resumeHealthSeconds', 0, 300, 1, 's'),
      knob('resumeLowHp', 0, 1),
      knob('resumeHpPerThreat', 0, 1, 0.01),
      knob('resumeHpCap', 0, 1),
      knob('resumeAllySupport', 0, 5),
      knob('stalledResumeCooldown', 0, 100, 1),
      knob('rolePriorLives', 1, 100, 1),
      knob('roleExplorationWeight'),
      knob('rolePerformanceFloor', 0.01),
      knob('rolePerformanceCeiling', 0.01),
      knob('roleKillCredit', 0, 1000, 1),
      knob('roleInteractionCredit', 0, 1000, 1),
      knob('roleSavingsCostMultiple', 0.1, 100, 0.1),
      knob('roleRepeatLives', 0, 50, 1),
      knob('roleRepeatWeight', 0.01, 1, 0.01),
      knob('roleOpenGround', 1, 40, 0.5, 'm'),
      knob('roleRangePower', 0, 10, 0.1),
      knob('mapMs', 0, 60000, 100, 'ms'),
      knob('respawnMs', 0, 60000, 100, 'ms'),
      knob('resultsMs', 0, 60000, 100, 'ms'),
    ],
  },
] as const;

/** Keep only known, finite values and restore missing/invalid settings to current defaults. */
export function parseAutopilotTuning(raw: unknown): AutopilotTuning {
  const result = structuredClone(CAMPAIGN_AUTOPILOT);
  if (!raw || typeof raw !== 'object') return result;
  for (const { knobs } of AUTOPILOT_KNOB_GROUPS) {
    for (const knob of knobs) {
      let value: number;
      try {
        value = knob.get(raw as AutopilotTuning);
      } catch {
        continue;
      }
      if (
        typeof value !== 'number' ||
        !Number.isFinite(value) ||
        value < knob.min ||
        value > knob.max
      )
        continue;
      if (knob.step === 1 && !Number.isInteger(value)) continue;
      knob.set(result, value);
    }
  }
  return result;
}
