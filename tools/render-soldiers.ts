/**
 * Render every soldier pose to sprite layers, without opening a browser window.
 *
 *   npm run render:soldiers [-- --out dir] [--clips Walk_Loop,Roll | --clips all] [--actions] [--page shot.png] [--phone shot.png]
 *
 * Runs the soldier lab in your installed Chrome (set CHROME_PATH if it isn't found).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { PNG } from 'pngjs';
import { chromium, devices, type Page } from 'playwright-core';
import { createServer } from 'vite';
import { SOLDIER_ACTION_IDS } from '../src/content/soldier-actions';
import { SOLDIER_CLIP_IDS } from '../src/content/soldier-clips';
import { LOADOUT_ARMORS } from '../src/content/soldier-gear';
import { SOLDIER_POSE_IDS } from '../src/content/soldier-poses';
import type { Look } from '../src/ui/soldierlab/soldier-lab';

const { values } = parseArgs({
  options: {
    out: { type: 'string', default: 'art-source/soldiers' },
    actions: { type: 'boolean', default: false },
    clips: { type: 'string' },
    page: { type: 'string' },
    phone: { type: 'string' },
  },
});

const server = await createServer({ server: { port: 0 }, logLevel: 'error' });
await server.listen();
const url = `${server.resolvedUrls!.local[0]}?scene=soldier-lab`;
const browser = await chromium.launch({
  ...(process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH }
    : { channel: 'chrome' }),
  args: ['--enable-unsafe-swiftshader'],
});
try {
  const open = async (options = {}) => {
    const page = await (await browser.newContext(options)).newPage();
    page.on('pageerror', (e) => console.error('page error:', e.message));
    await page.goto(url);
    await page.waitForFunction(() => window.__soldierLab, undefined, { timeout: 90_000 });
    return page;
  };
  // Sprites are only made on request; wait until the button has nothing left to do.
  const generate = async (page: Page) => {
    await page.getByRole('button', { name: 'Generate sprites' }).click();
    await page.locator('.generate[aria-busy="false"]').waitFor();
  };
  const page = await open({ viewport: { width: 1100, height: 760 } });
  const files = await page.evaluate(() => window.__soldierLab!.exportAll());
  mkdirSync(values.out, { recursive: true });
  for (const [name, data] of Object.entries(files))
    writeFileSync(join(values.out, `${name}.png`), Buffer.from(data.split(',')[1]!, 'base64'));
  console.log(`${Object.keys(files).length} files in ${values.out}`);

  // Stacked layers should match the soldier drawn whole; a gap means a layer is cut wrong.
  for (const pose of SOLDIER_POSE_IDS.flatMap((p) => LOADOUT_ARMORS.map((a) => `${p}_${a}`))) {
    const read = (kind: string) =>
      PNG.sync.read(readFileSync(join(values.out, `${pose}_${kind}.png`)));
    const stacked = read('all');
    const whole = read('whole');
    let solid = 0;
    let gaps = 0;
    for (let i = 3; i < whole.data.length; i += 4) {
      if (whole.data[i]! < 128) continue;
      solid++;
      if (stacked.data[i]! < 128) gaps++;
    }
    console.log(`${pose}: ${gaps} of ${solid} px missing from the stacked layers`);
    if (gaps > solid * 0.005) process.exitCode = 1;
  }
  const names = values.clips?.split(',') ?? [];
  const sheets: Partial<Look>[] = SOLDIER_CLIP_IDS.filter(
    (id) => names.includes('all') || names.includes(id),
  ).map((clip) => ({ clip }));
  if (values.actions)
    for (const pose of SOLDIER_POSE_IDS)
      for (const action of SOLDIER_ACTION_IDS) sheets.push({ pose, action });
  for (const look of sheets) {
    const { files: images, info } = await page.evaluate(
      (l) => window.__soldierLab!.exportSheets(l),
      look,
    );
    for (const [name, data] of Object.entries(images))
      writeFileSync(join(values.out, `${name}.png`), Buffer.from(data.split(',')[1]!, 'base64'));
    writeFileSync(join(values.out, `${info.animation}.json`), `${JSON.stringify(info, null, 2)}\n`);
    console.log(JSON.stringify(info));
  }
  if (values.page) {
    await generate(page);
    await page.screenshot({ path: values.page });
  }
  if (values.phone) {
    const phone = await open(devices['iPhone 13']);
    await phone.getByRole('button', { name: 'Prone' }).tap();
    await phone.getByRole('button', { name: 'From above' }).tap();
    await generate(phone);
    await phone.screenshot({ path: values.phone });
  }
} finally {
  await browser.close();
  await server.close();
}
