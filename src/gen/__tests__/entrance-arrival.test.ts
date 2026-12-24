import { describe, expect, it } from 'vitest';

import { BLOCK_TUNING } from '../../content/tuning';
import { newBlock, parseBlock, type BlockDef, type BlockItem } from '../block';
import { blockToPreviewMap } from '../preview';
import { orientBlock } from '../transform';

const cs = BLOCK_TUNING.cellSize;

/** A block with one south entrance coming in by boat along a line off its edge ([D210]). */
function beachBlock(): BlockDef {
  const b = newBlock('cove', 'Cove');
  const entrance: BlockItem = {
    id: 'in',
    priority: 0,
    kind: 'entrance',
    at: [7.5, 14.5],
    arrival: { kind: 'beach', line: [[7.5, 22]], width: 6, disembarkSeconds: 0.4 },
  };
  return { ...b, items: [entrance] };
}

describe('entrance arrivals ([D210])', () => {
  it('survive saving and loading; junk is dropped', () => {
    const b = beachBlock();
    const back = parseBlock(JSON.stringify(b));
    expect(back.ok && back.block.items[0]).toEqual(b.items[0]);
    const junk = { ...b, items: [{ ...b.items[0]!, arrival: { kind: 'jetpack' } }] };
    const parsed = parseBlock(JSON.stringify(junk));
    expect(parsed.ok && 'arrival' in parsed.block.items[0]!).toBe(false);
  });

  it('turn with the block', () => {
    const turned = orientBlock(beachBlock(), 1).items[0]!;
    expect(turned.kind === 'entrance' && turned.arrival?.line?.[0]).toEqual([-7, 7.5]);
  });

  it("become the spawn point's arrival when the block is played", () => {
    const map = blockToPreviewMap(beachBlock(), { id: 'p', nameKey: 'p' });
    const sp = map.spawnPoints[0]!;
    expect(sp.arrival).toEqual({
      kind: 'beach',
      path: [{ x: 7.5 * cs, y: 22 * cs }],
      width: 6 * cs,
      disembarkSeconds: 0.4,
    });
  });

  it('an entrance without settings is a parachute drop', () => {
    const b = beachBlock();
    const plain = { ...b, items: [{ ...b.items[0]!, arrival: undefined }] } as BlockDef;
    const map = blockToPreviewMap(plain, { id: 'p', nameKey: 'p' });
    expect(map.spawnPoints[0]!.arrival).toEqual({ kind: 'parachute' });
  });
});
