import { expect, it } from 'vitest';
import type { BlockItem } from '../../gen/block';
import { usedTiles } from './prop-groups';

it('counts what is on the map by the tile that makes it, whatever it plays as', () => {
  const at = { priority: 0, rect: [1, 1, 1, 1] } as const;
  const items = [
    { ...at, id: 'a', kind: 'cover', material: 'furniture', prop: 'sofa' },
    { ...at, id: 'b', kind: 'cover', material: 'furniture', prop: 'sofa' },
    { ...at, id: 'c', kind: 'wall', prop: 'fridge' },
    { ...at, id: 'd', kind: 'prop', image: 'prop_radio_mast' },
    { ...at, id: 'e', kind: 'target' },
    { ...at, id: 'f', kind: 'wall' },
    { ...at, id: 'g', kind: 'cover', material: 'sandbags' },
  ] as unknown as BlockItem[];
  expect([...usedTiles(items)]).toEqual([
    ['prop_sofa', 2],
    ['prop_fridge', 1],
    ['prop_radio_mast', 1],
    ['target_dummy', 1],
  ]);
});
