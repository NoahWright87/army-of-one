import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { expect, it } from 'vitest';
import { IMAGE_ASSETS } from '../src/content/assets';
import {
  LOADOUT_CANVAS,
  artForLoadout,
  loadoutLayerKeys,
  previewPoses,
} from '../src/content/loadout-art';
import { startLoadout } from '../src/content/loadouts';
import { paintColors, recolorPixels } from '../src/render/soldier-paint';

it('reassembles the original light rifleman from the runtime layers', () => {
  const layers = loadoutLayerKeys({ armor: 'light', weapon: 'semi_auto_rifle' })!;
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
  expect(loadoutLayerKeys({ armor: 'heavy', weapon: 'shield' })?.at(-1)).toBe(
    'loadout_layer_helmet_ally',
  );
  expect(loadoutLayerKeys({ armor: 'ghillie', weapon: 'semi_auto_rifle' })).toEqual([
    'loadout_layer_armor_ghillie_ally',
    'loadout_layer_weapon_semi_auto_rifle',
  ]);
});

it('applies the two palette channels independently, leaving unmasked pixels and alpha alone', () => {
  const pixels = new Uint8ClampedArray([100, 100, 100, 255, 100, 100, 100, 140, 125, 84, 51, 255]);
  const mask = new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255]);
  recolorPixels(pixels, mask, paintColors(['navy', 'crimson']));
  expect([...pixels]).toEqual([65, 100, 153, 255, 166, 57, 69, 140, 125, 84, 51, 255]);
});

it('keeps the original olive art and applies a fixed neutral palette to modular enemies', () => {
  const original = [112, 126, 75, 255];
  const pixels = new Uint8ClampedArray(original);
  const mask = new Uint8ClampedArray([255, 0, 0, 255]);
  recolorPixels(pixels, mask, paintColors(['olive', 'olive']));
  expect([...pixels]).toEqual(original);
  const enemy = new Uint8ClampedArray(original);
  recolorPixels(pixels, mask, paintColors(['navy', 'crimson'], true));
  recolorPixels(enemy, mask, paintColors(['olive', 'olive'], true));
  expect(pixels).toEqual(enemy);
});

it('cycles only legal poses and shares one pistol pose across classes', () => {
  const infantry = startLoadout('infantry');
  const recon = startLoadout('recon');
  const support = startLoadout('support');
  expect(previewPoses(infantry)).toEqual(['primary']);
  expect(previewPoses(recon)).toEqual(['primary', 'sidearm', 'prone']);
  expect(previewPoses(support)).toEqual(['primary', 'sidearm']);
  const reconPistol = artForLoadout(recon, 'sidearm');
  const supportPistol = artForLoadout(support, 'sidearm');
  expect(reconPistol?.weapon).toBe(supportPistol?.weapon);
  expect(loadoutLayerKeys(artForLoadout(recon, 'prone')!)).toEqual([
    'loadout_layer_prone_scoped_rifle',
    'loadout_layer_prone_ghillie',
  ]);
  expect(
    loadoutLayerKeys(
      artForLoadout({ ...recon, armor: 'light', weapon: 'antiTankRifle' }, 'prone')!,
    ),
  ).toEqual([
    'loadout_layer_prone_anti_tank_rifle',
    'loadout_layer_prone_uniform',
    'loadout_layer_prone_helmet',
  ]);
});

it('selects distinct prone legwear for each Recon armor', () => {
  const recon = startLoadout('recon');
  const legwear = (['light', 'medium', 'ghillie'] as const).map(
    (armor) => loadoutLayerKeys(artForLoadout({ ...recon, armor }, 'prone')!)?.[1],
  );
  expect(legwear).toEqual([
    'loadout_layer_prone_uniform',
    'loadout_layer_prone_medium',
    'loadout_layer_prone_ghillie',
  ]);
});
