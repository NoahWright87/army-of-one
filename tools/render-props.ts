import { creditList } from './asset-provenance';
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { PNG } from 'pngjs';
import { PROP_BREAK_SHEET } from '../src/content/prop-destruction';
import { propImage, propPixels } from '../src/content/props';
import { recipes } from './prop-recipes';
import { renderImage } from './gen-images';
const server = await createServer({ server: { port: 0 }, logLevel: 'error' });
await server.listen();
try {
  const browser = await chromium.launch({
    ...(process.env.CHROME_PATH
      ? { executablePath: process.env.CHROME_PATH }
      : { channel: 'chrome' }),
    args: ['--enable-unsafe-swiftshader'],
  });
  try {
    const page = await browser.newPage();
    page.on('pageerror', console.error);
    await page.goto(server.resolvedUrls!.local[0] + 'tools/props.html');
    const data = await page.evaluate<Record<string, string>>('window.bake()');
    mkdirSync('assets/props-damaged', { recursive: true });
    mkdirSync('assets/npcs', { recursive: true });
    for (const [key, url] of Object.entries(data)) {
      if (key.endsWith('-topple') || key.endsWith('-ramp'))
        writeFileSync('docs/art/' + key + '.png', Buffer.from(url.split(',')[1]!, 'base64'));
      if (key.startsWith('wreck_'))
        writeFileSync(
          'assets/props-damaged/' + key + '.png',
          Buffer.from(url.split(',')[1]!, 'base64'),
        );
      if (key.startsWith('npc_'))
        writeFileSync('assets/npcs/' + key + '.png', Buffer.from(url.split(',')[1]!, 'base64'));
      if (key === PROP_BREAK_SHEET.key)
        writeFileSync('assets/' + PROP_BREAK_SHEET.file, Buffer.from(url.split(',')[1]!, 'base64'));
    }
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
      const sprite = PNG.sync.read(Buffer.from(data[k]!.split(',')[1]!, 'base64'));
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
    writeFileSync('docs/art/CREDITS.md', creditList());
    writeFileSync('docs/art/props-comparison.png', PNG.sync.write(sheet));
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
