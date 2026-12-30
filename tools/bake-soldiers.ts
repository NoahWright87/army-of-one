/**
 * Bake the 3D soldier into the sprites the game uses (assets/soldiers/). Run it after changing a
 * pose, the gear, or src/content/soldier-pack.ts.
 *
 *   npm run bake:soldiers [-- --only arms_medium_rifle,wear_medium] [--preview dir]
 *
 * `--points` renders nothing: it only updates where muzzles, joints and heads are, in seconds.
 *
 * Takes minutes without a graphics card. `--preview` also writes each sheet in color, for looking
 * at. Needs Chrome (set CHROME_PATH if it isn't found).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { PNG } from 'pngjs';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { ARMY_PRESETS, paintArmy } from '../src/content/army-colors';
import { INDEX_STEP, PACK_COLORS, type PackIndex } from '../src/content/soldier-pack';
import { encodeSheet, points, type EncodedSheet } from '../src/render/soldier-pack/encode';

const OUT = 'assets/soldiers';
const INDEX = join(OUT, 'pack.json');
/** Where every head is, for the game's headshots. */
const HEADS = 'src/content/soldier-heads.json';
const { values } = parseArgs({
  options: { only: { type: 'string' }, preview: { type: 'string' }, points: { type: 'boolean' } },
});

const server = await createServer({ server: { port: 0, hmr: false }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({
  ...(process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH }
    : { channel: 'chrome' }),
  args: ['--enable-unsafe-swiftshader'],
});
try {
  mkdirSync(OUT, { recursive: true });
  const open = async () => {
    const page = await browser.newPage();
    page.on('pageerror', (e) => console.error('page error:', e.message));
    await page.goto(`${server.resolvedUrls!.local[0]}?scene=soldier-lab`);
    await page.waitForFunction(() => window.__soldierLab, undefined, { timeout: 90_000 });
    return page;
  };
  const first = await open();
  const all = await first.evaluate(() => window.__soldierLab!.sheetIds());
  const wanted = values.only?.split(',') ?? all;
  const old: PackIndex = existsSync(INDEX)
    ? (JSON.parse(readFileSync(INDEX, 'utf8')) as PackIndex)
    : { sheets: {} };
  const sheets = { ...old.sheets };
  const save = (): void => {
    const kept = all.filter((id) => sheets[id]).map((id) => [id, sheets[id]!] as const);
    const lines = kept.map(([id, sheet]) => `"${id}":${JSON.stringify(sheet)}`);
    writeFileSync(INDEX, `{"sheets":{\n${lines.join(',\n')}\n}}\n`);
  };

  const heads = await first.evaluate(() => window.__soldierLab!.heads());
  const armors = Object.entries(heads).map(([a, h]) => `  "${a}": ${JSON.stringify(h)}`);
  writeFileSync(HEADS, `{\n${armors.join(',\n')}\n}\n`);

  if (values.points) {
    for (const id of wanted) {
      const raw = await first.evaluate((sheet) => window.__soldierLab!.points(sheet), id);
      const { palette, frames, sets } = sheets[id]!;
      sheets[id] = { palette, frames, sets, ...points(raw) };
    }
    save();
    console.log(`Heads, and muzzles and joints of ${wanted.length} sheets`);
  }
  const queue = values.points ? [] : [...wanted];
  let bytes = 0;
  const work = async (page: typeof first): Promise<void> => {
    for (let id = queue.shift(); id; id = queue.shift()) {
      const start = Date.now();
      const raw = await page.evaluate((sheet) => window.__soldierLab!.bake(sheet), id);
      const sheet = encodeSheet(
        raw.map((f) => ({
          ...f,
          bare: Buffer.from(f.bare, 'base64'),
          mask: Buffer.from(f.mask, 'base64'),
        })),
        PACK_COLORS,
      );
      const file = greyPng(sheet);
      writeFileSync(join(OUT, `${id}.png`), file);
      sheets[id] = sheet.info;
      save();
      if (values.preview) {
        mkdirSync(values.preview, { recursive: true });
        writeFileSync(join(values.preview, `${id}.png`), colorPng(sheet));
      }
      bytes += file.length;
      console.log(
        `${id}: ${sheet.info.frames.length} pictures for ${raw.length} frames, ` +
          `${Math.round(file.length / 1024)} KB, ${Math.round((Date.now() - start) / 1000)} s`,
      );
    }
  };
  await Promise.all([work(first), open().then(work)]);
  if (!values.points)
    console.log(`${wanted.length} sheets, ${Math.round(bytes / 1024)} KB of images`);
} finally {
  await browser.close();
  await server.close();
}

function greyPng({ width, height, pixels }: EncodedSheet): Buffer {
  const png = new PNG({ width, height, colorType: 0, inputColorType: 0, inputHasAlpha: false });
  png.data = Buffer.from(pixels);
  return PNG.sync.write(png, {
    colorType: 0,
    inputColorType: 0,
    inputHasAlpha: false,
    deflateLevel: 9,
    filterType: 0,
  });
}

function colorPng({ width, height, pixels, info }: EncodedSheet): Buffer {
  const png = new PNG({ width, height });
  const mask = new Uint8ClampedArray(png.data.length);
  pixels.forEach((value, i) => {
    const color = info.palette[value / INDEX_STEP]!;
    png.data.set(color.slice(0, 4), i * 4);
    mask.set(color.slice(4), i * 4);
  });
  paintArmy(png.data as unknown as Uint8ClampedArray, mask, ARMY_PRESETS.olive);
  return PNG.sync.write(png);
}
