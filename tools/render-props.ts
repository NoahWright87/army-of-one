/** Renders the props (assets/props/) with the 3d-to-2d tool, from the recipes in prop-recipes.ts. */
import {
  copyFileSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { propImage, propPixels } from '../src/content/props';
import { creditList } from './asset-provenance';
import { renderImage } from './gen-images';
import { propList, recipes } from './prop-recipes';
import { spriteTool, withJson } from './sprite-tool';

const out = mkdtempSync(join(tmpdir(), 'props-'));
process.once('exit', () => rmSync(out, { recursive: true, force: true }));
withJson(propList(), (list) => spriteTool('props', list, '--out', out));

const keys = Object.keys(recipes) as (keyof typeof recipes)[];
writeFileSync('src/content/baked-props.json', JSON.stringify(keys, null, 2) + '\n');
const rows = Array.from(
  { length: Math.ceil(keys.length / 2) },
  (_, i) => Math.max(...keys.slice(i * 2, i * 2 + 2).map((k) => propPixels(k).h)) + 24,
);
const sheet = new PNG({ width: 840, height: rows.reduce((a, b) => a + b, 0) });
sheet.data.fill(123);
for (let i = 3; i < sheet.data.length; i += 4) sheet.data[i] = 255;
keys.forEach((k, i) => {
  const key = propImage(k);
  const { w, h } = propPixels(k);
  const sprite = PNG.sync.read(readFileSync(join(out, `${k}.png`)));
  writeFileSync('assets/props/' + key + '.png', PNG.sync.write(sprite));
  const before = PNG.sync.read(renderImage(key, w, h).toPng());
  for (const [j, img] of [before, sprite].entries()) {
    const x = (i % 2) * 420 + j * 205 + Math.floor((210 - w) / 2),
      y =
        rows.slice(0, Math.floor(i / 2)).reduce((a, b) => a + b, 0) +
        Math.floor((rows[Math.floor(i / 2)]! - h) / 2);
    PNG.bitblt(img, sheet, 0, 0, w, h, x, y);
  }
});
for (const name of readdirSync(out))
  if (name.endsWith('-topple.png')) copyFileSync(join(out, name), join('docs/art', name));
writeFileSync('docs/art/CREDITS.md', creditList());
writeFileSync('docs/art/props-comparison.png', PNG.sync.write(sheet));
