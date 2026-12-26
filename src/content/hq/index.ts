/**
 * [D256] The HQ areas' maps: `kind: 'scenario'` documents made in the editor. They open in the
 * editor's library like official blocks (File → My blocks & scenarios…): rearrange one there,
 * Download JSON, and drop it back in this folder under the same name.
 *
 * Each map's size is its slot on the HQ overview board (`src/content/hq-areas.ts`): keep the
 * size when editing so the outlines still line up. The roads are part of the maps: where one
 * leaves a map's edge it should meet a road on the neighbour's, and an **entrance** there lets
 * you walk across (`hqWalkTarget`). Basic training is its own map
 * (`maps/basic-training.ts`).
 */
import { parseBlockObject, validateBlock, type BlockDef } from '../../gen/block';
import command from './hq-command.json';
import lab from './hq-lab.json';
import range from './hq-range.json';
import records from './hq-records.json';
import vehicles from './hq-vehicles.json';

function load(raw: unknown): BlockDef {
  const res = parseBlockObject(raw);
  if (!res.ok) throw new Error('HQ map: not a scenario');
  const problems = validateBlock(res.block);
  if (problems.length) {
    throw new Error(`HQ map ${res.block.id}: ${problems.map((p) => p.key).join(', ')}`);
  }
  return res.block;
}

export const HQ_DOCS = {
  command: load(command),
  records: load(records),
  lab: load(lab),
  range: load(range),
  vehicles: load(vehicles),
} as const;

export type HqDocId = keyof typeof HQ_DOCS;
export const OFFICIAL_HQ: readonly BlockDef[] = Object.values(HQ_DOCS);
