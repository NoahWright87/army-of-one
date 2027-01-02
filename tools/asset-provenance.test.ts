import { NPC_KEYS, NPC_PIXELS, NPC_WALKS, NPC_WALK_FRAMES, npcImage } from '../src/content/npcs';
import { posix } from 'node:path';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { expect, it } from 'vitest';
import { PNG } from 'pngjs';
import { manifest, creditList, originalPropsCreator } from './asset-provenance';
import { recipes } from './prop-recipes';
import { suppliers } from '../src/content/suppliers';
import { COVER_ART } from '../src/content/battlefield-art';
import { IMAGE_ASSETS } from '../src/content/assets';
import { propImage, propPixels } from '../src/content/props';
import { MISSION_BRECOURT } from '../src/content/maps/brecourt';
import baked from '../src/content/baked-props.json';
it('tracks every source, dependency, license and active supplier', () => {
  expect(readFileSync('docs/art/CREDITS.md', 'utf8')).toBe(creditList());
  expect(new Set(manifest.map((m) => m.id)).size).toBe(manifest.length);
  expect(new Set(manifest.map((m) => m.creator))).toEqual(
    new Set([...Object.values(suppliers), originalPropsCreator]),
  );
  for (const m of manifest) {
    expect(readFileSync(m.evidence, 'utf8')).toMatch(/CC0/);
    expect(m.url).toMatch(/^https:\/\//);
    expect(m.creator.url).toMatch(/^https:\/\//);
    for (const file of m.files) expect(existsSync(file), file).toBe(true);
  }
  const files = new Set(manifest.flatMap((m) => [m.evidence, ...m.files]));
  for (const file of readdirSync('assets/models', { recursive: true, encoding: 'utf8' })) {
    if (file.includes('.')) expect(files.has('assets/models/' + file), file).toBe(true);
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

it('records external buffers and textures beside each GLB', () => {
  for (const asset of manifest) {
    for (const path of asset.files.filter((f) => f.endsWith('.glb'))) {
      const bytes = readFileSync(path);
      // glTF 2.0 binary header followed by the JSON chunk.
      expect(bytes.toString('ascii', 0, 4)).toBe('glTF');
      expect(bytes.toString('ascii', 16, 20)).toBe('JSON');
      const doc = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12))) as {
        images?: { uri?: string }[];
        buffers?: { uri?: string }[];
      };
      for (const { uri } of [...(doc.images ?? []), ...(doc.buffers ?? [])]) {
        if (uri && !uri.startsWith('data:'))
          expect(asset.files, path).toContain(posix.join(posix.dirname(path), uri));
      }
    }
  }
});

it('uses finished images on battlefields', () => {
  const props = [
    ...(MISSION_BRECOURT.cover ?? []),
    ...(MISSION_BRECOURT.props ?? []),
    ...(MISSION_BRECOURT.objectives ?? []),
  ].flatMap(({ prop }) => (prop ? [prop] : []));
  expect(props).toContain('howitzer');
  const images = new Set([
    ...props.map(propImage),
    ...(MISSION_BRECOURT.cover ?? []).map((item) => COVER_ART[item.material].key),
    // For other battles, and for maps made in the editor.
    ...(
      [
        'tank_trap',
        'beach_stake',
        'belgian_gate',
        'barbed_wire',
        'wrecked_tank',
        'flak_gun',
        'gravestone',
      ] as const
    ).map(propImage),
    COVER_ART.drum.key,
  ]);
  for (const key of images) {
    expect(IMAGE_ASSETS[key].status, key).toBe('final');
  }
});

it('ships mannequin artwork for every HQ role and a separate loop for moving NPCs', () => {
  for (const key of [...NPC_KEYS.map(npcImage), 'npc_sarge' as const]) {
    const asset = IMAGE_ASSETS[key];
    const sprite = PNG.sync.read(readFileSync('assets/' + asset.file));
    expect(asset.status).toBe('final');
    expect([sprite.width, sprite.height]).toEqual([NPC_PIXELS, NPC_PIXELS]);
    expect(
      sprite.data.some((alpha, i) => i % 4 === 3 && alpha === 255),
      key,
    ).toBe(true);
  }
  for (const { key } of Object.values(NPC_WALKS)) {
    const asset = IMAGE_ASSETS[key];
    const sheet = PNG.sync.read(readFileSync('assets/' + asset.file));
    expect([sheet.width, sheet.height]).toEqual([NPC_PIXELS * NPC_WALK_FRAMES, NPC_PIXELS]);
    expect(asset.sheet).toEqual({ frameWidth: NPC_PIXELS, frameHeight: NPC_PIXELS });
    const cells = Array.from({ length: NPC_WALK_FRAMES }, (_, i) => {
      const cell = new PNG({ width: NPC_PIXELS, height: NPC_PIXELS });
      PNG.bitblt(sheet, cell, NPC_PIXELS * i, 0, NPC_PIXELS, NPC_PIXELS, 0, 0);
      expect(transparentNpcBorder(cell), key).toBe(true);
      return cell.data.toString('base64');
    });
    expect(new Set(cells).size).toBe(NPC_WALK_FRAMES);
  }
});

function transparentNpcBorder(image: PNG) {
  const side = NPC_PIXELS;
  for (let i = 0; i < side; i++) {
    const points = [i, side * (side - 1) + i, i * side, i * side + side - 1];
    if (points.some((offset) => image.data[offset * 4 + 3])) return false;
  }
  return true;
}
