import { expect, it } from 'vitest';
import { AUTOPILOT_KNOB_GROUPS, parseAutopilotTuning } from './autopilot-tuning';
import { CAMPAIGN_AUTOPILOT } from './tuning';
import { meters } from './units';

it('restores defaults and validates every persisted Autopilot knob', () => {
  expect(parseAutopilotTuning(null)).toEqual(CAMPAIGN_AUTOPILOT);
  const changed = structuredClone(CAMPAIGN_AUTOPILOT);
  changed.rallySpacing = meters(12);
  changed.tactics.allyOpportunityScale = 7;
  changed.firingDistanceShares = [0.3, 0.9];
  expect(parseAutopilotTuning(JSON.parse(JSON.stringify(changed)))).toEqual(changed);
  expect(
    parseAutopilotTuning({ rallySpacing: -1, maxDeployments: 1.5, tactics: { courageScale: 5 } }),
  ).toEqual({ ...CAMPAIGN_AUTOPILOT, tactics: { ...CAMPAIGN_AUTOPILOT.tactics, courageScale: 5 } });
  const keys = AUTOPILOT_KNOB_GROUPS.flatMap((group) => group.knobs.map((knob) => knob.key));
  expect(keys).toHaveLength(
    Object.keys(CAMPAIGN_AUTOPILOT).length -
      2 +
      Object.keys(CAMPAIGN_AUTOPILOT.tactics).length +
      CAMPAIGN_AUTOPILOT.firingDistanceShares.length,
  );
});
