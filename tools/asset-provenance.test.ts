import { readFileSync, readdirSync } from 'node:fs';
import { expect, it } from 'vitest';
import { PNG } from 'pngjs';
import { manifest, creditList } from './asset-provenance';
import { recipes } from './prop-recipes';
import { bakeList } from './soldier-bake-list';
import { SPRITE_TOOL_VERSION } from './sprite-tool';
import { suppliers } from '../src/content/suppliers';
import { IMAGE_ASSETS } from '../src/content/assets';
import { propImage, propPixels } from '../src/content/props';
import baked from '../src/content/baked-props.json';
it('tracks every source, dependency, license and active supplier', () => {
  expect(readFileSync('docs/art/CREDITS.md', 'utf8')).toBe(creditList());
  expect(new Set(manifest.map((m) => m.id)).size).toBe(manifest.length);
  expect(new Set(manifest.map((m) => m.creator))).toEqual(new Set(Object.values(suppliers)));
  for (const m of manifest) {
    expect(m.license).toBe('CC0-1.0');
    expect(m.url).toMatch(/^https:\/\//);
    expect(m.creator.url).toMatch(/^https:\/\//);
  }
});
it('ships one centered transparent sprite per recipe at the authored size', () => {
  expect(baked).toEqual(Object.keys(recipes));
  expect(readdirSync('assets/props').sort()).toEqual(baked.map((k) => 'prop_' + k + '.png').sort());
  for (const k of Object.keys(recipes) as (keyof typeof recipes)[]) {
    const asset = IMAGE_ASSETS[propImage(k)];
    const { w, h } = propPixels(k);
    expect(asset.status).toBe('final');
    const png = PNG.sync.read(readFileSync('assets/' + asset.file));
    expect([png.width, png.height]).toEqual([w, h]);
    const alpha = png.data.filter((_, i) => i % 4 === 3);
    expect(alpha.includes(255), k).toBe(true);
    expect(alpha[0], k).toBe(0);
    expect(alpha[Math.floor(h / 2) * w + Math.floor(w / 2)], k).toBeGreaterThan(0);
  }
});

it('asks the sprite tool for every soldier sheet the game has', () => {
  const list = bakeList();
  const pack = JSON.parse(readFileSync('assets/soldiers/pack.json', 'utf8')) as {
    sheets: Record<string, { sets: Record<string, unknown> }>;
  };
  expect(Object.keys(list.sheets)).toEqual(Object.keys(pack.sheets));
  for (const [id, sheet] of Object.entries(list.sheets))
    if ('armor' in sheet && sheet.kind === 'arms')
      expect(Object.keys(pack.sheets[id]!.sets), id).toEqual(
        (sheet as unknown as { moves: string[] }).moves.map((m) => `weapon.${m}`),
      );
  expect(JSON.parse(JSON.stringify(list))).toEqual(list);
  expect(SPRITE_TOOL_VERSION).toMatch(/^[0-9a-f]{40}$/);
});
