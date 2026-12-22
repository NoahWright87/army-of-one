import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { expect, it } from 'vitest';
import { IMAGE_ASSETS } from '../src/content/assets';
import { LOADOUT_CANVAS, loadoutLayerKeys } from '../src/content/loadout-art';

it('reassembles the original light rifleman from the runtime layers', () => {
  const layers = loadoutLayerKeys({ armor: 'light', weapon: 'semi_auto_rifle' }, 'ally')!;
  const original = PNG.sync.read(readFileSync('assets/miniatures/figure_rifleman_ally.png'));
  const assembled = new PNG({ width: LOADOUT_CANVAS, height: LOADOUT_CANVAS });
  for (const key of layers) {
    const layer = PNG.sync.read(readFileSync(`assets/${IMAGE_ASSETS[key].file}`));
    for (let byte = 0; byte < layer.data.length; byte += 4) {
      if (layer.data[byte + 3] === 0) continue;
      // These layers partition the painted pixels along their original occlusion edges.
      expect(assembled.data[byte + 3]).toBe(0);
      layer.data.copy(assembled.data, byte, byte, byte + 4);
    }
  }
  for (let byte = 0; byte < original.data.length; byte += 4) {
    if (original.data[byte + 3] === 0) original.data.fill(0, byte, byte + 4);
  }
  expect(assembled.data.equals(original.data)).toBe(true);
});

it('draws helmets over visible grips and uses the ghillie hood as separate headgear', () => {
  expect(loadoutLayerKeys({ armor: 'heavy', weapon: 'shield' }, 'ally')?.at(-1)).toBe(
    'loadout_layer_helmet_ally',
  );
  expect(loadoutLayerKeys({ armor: 'ghillie', weapon: 'semi_auto_rifle' }, 'enemy')).toEqual([
    'loadout_layer_armor_ghillie_enemy',
    'loadout_layer_weapon_semi_auto_rifle',
    'loadout_layer_hands_semi_auto_rifle',
  ]);
});
