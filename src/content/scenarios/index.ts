/**
 * Official scenarios: `kind: 'scenario'` maps made in the editor (File → Download JSON) and handed
 * over. The editor's library opens them as copies. To update one, replace its JSON file here.
 */
import { parseBlockObject, validateBlock, type BlockDef } from '../../gen/block';
import { scenarioMap } from '../../gen/scenario';
import type { MapDef } from '../../sim/world/map';
import bootCamp from './boot-camp.json';

const official = (raw: unknown): BlockDef => {
  const res = parseBlockObject(raw);
  if (!res.ok || res.block.kind !== 'scenario') throw new Error('official scenario: not one');
  const problems = validateBlock(res.block);
  if (problems.length) {
    const said = problems.map((p) => `${p.key} ${p.itemId ?? ''}`).join(', ');
    throw new Error(`official scenario ${res.block.id}: ${said}`);
  }
  return res.block;
};

export const BOOT_CAMP_DOC = official(bootCamp);
export const OFFICIAL_SCENARIOS: readonly BlockDef[] = [BOOT_CAMP_DOC];

/** The new basic training: the layout and every word of the drill sergeant's are in its JSON. */
export const BOOT_CAMP: MapDef = scenarioMap(BOOT_CAMP_DOC, 'boot-camp', 'map.bootcamp.name')!;
