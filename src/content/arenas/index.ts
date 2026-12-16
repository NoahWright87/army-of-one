/**
 * (2026-12, [D209]) Official arena maps: `kind: 'arena'` scenarios made in the editor (File →
 * Download JSON) and handed over. They show in the arena's map list and `npm run arena --map <id>`.
 *
 * To add one: drop `<id>.json` in this folder and add it to `RAW` below.
 */
import { isArenaDoc, parseBlockObject, validateBlock, type BlockDef } from '../../gen/block';

const RAW: readonly unknown[] = [];

export const OFFICIAL_ARENAS: readonly BlockDef[] = RAW.map((raw) => {
  const res = parseBlockObject(raw);
  if (!res.ok || !isArenaDoc(res.block)) throw new Error(`official arena map: not one`);
  const problems = validateBlock(res.block);
  if (problems.length) {
    throw new Error(`official arena ${res.block.id}: ${problems.map((p) => p.key).join(', ')}`);
  }
  return res.block;
});
