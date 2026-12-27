/**
 * The seed tag: small print under the pause button naming the campaign seed and level (or a
 * random level's seed), so a tester can say exactly which map they saw. On by default in preview
 * builds, off in the released game (F2 → Debug → "Show seed").
 */
import { str } from '../../content/strings';
import { parseGenMissionId, parseWorldMissionId } from '../../gen/mission-id';
import { el, injectStyle } from '../dom';
import type { SettingDef } from '../settings/registry';

export const SEED_TAG_SETTING = 'debug.seedTag';

/** The F2 option; on by default in preview builds. */
export function seedTagSettingDef(preview: boolean): SettingDef {
  return {
    id: SEED_TAG_SETTING,
    group: 'settings.group.debug',
    label: str('settings.seedTag'),
    type: 'boolean',
    default: preview,
  };
}

const css = `
.aoo-seed-tag { position: fixed; left: 10px; top: 60px; z-index: 30; max-width: 215px;
  box-sizing: border-box; pointer-events: none; font: 12px/1.3 ui-monospace, monospace; color: #fff;
  background: rgba(0,0,0,.7); padding: 2px 6px; border-radius: 3px; white-space: pre-line;
  overflow-wrap: anywhere; }
/* A narrow phone: below the objective. */
@media (max-width: 520px) { .aoo-seed-tag { top: 90px; } }
/* Under an open deploy card, not over its buttons. */
body.aoo-spawn-card .aoo-seed-tag { z-index: 22; }
/* The campaign map behind a battle: the battle shows its own. */
body:has(iframe) .aoo-seed-tag { display: none; }
`;

/** What the tag says for a mission id, or null when there's no seed to show. */
export function seedTagText(missionId: string): string | null {
  const w = parseWorldMissionId(missionId);
  // Levels are numbered from 1 on the campaign map.
  if (w) return str('seedTag.level', { seed: w.seed, level: w.level + 1, id: missionId });
  const g = parseGenMissionId(missionId);
  if (g) return str('seedTag.random', { seed: g.seed, id: missionId });
  return null;
}

/** Shows `text` in the tag (creating it), or removes it for null. */
export function showSeedTag(text: string | null): void {
  injectStyle('aoo-seed-tag', css);
  let tag = document.querySelector<HTMLElement>('.aoo-seed-tag');
  if (!text) {
    tag?.remove();
    return;
  }
  if (!tag) {
    tag = el('div', 'aoo-seed-tag');
    document.body.append(tag);
  }
  tag.textContent = text;
}
