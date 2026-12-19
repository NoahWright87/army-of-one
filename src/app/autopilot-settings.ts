import { parseAutopilotTuning } from '../content/autopilot-tuning';
import type { AutopilotTuning } from '../content/tuning';
import { browserStorage } from './storage';

const KEY = 'army-of-one.autopilot-tuning.v1';

export function readAutopilotTuning(): AutopilotTuning {
  try {
    return parseAutopilotTuning(JSON.parse(browserStorage().getItem(KEY) ?? 'null'));
  } catch {
    return parseAutopilotTuning(null);
  }
}

export function writeAutopilotTuning(tuning: AutopilotTuning): void {
  try {
    browserStorage().setItem(KEY, JSON.stringify(tuning));
  } catch {
    /* session only */
  }
}
