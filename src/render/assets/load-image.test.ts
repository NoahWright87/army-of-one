import { expect, it } from 'vitest';
import { loadImage } from './load-image';
import { IMAGE_RETRY_WAITS_MS } from './startup-assets';

const run = (failures: number) => {
  const asked: string[] = [];
  const waits: number[] = [];
  const image = {} as HTMLImageElement;
  const result = loadImage(
    'a.png',
    async (url) => {
      asked.push(url);
      if (asked.length <= failures) throw new Error('503');
      return image;
    },
    async (ms) => void waits.push(ms),
  );
  return { asked, waits, image, result };
};

it('gets an image that fails twice', async () => {
  const r = run(2);
  expect(await r.result).toBe(r.image);
  expect(r.asked).toEqual(['a.png', 'a.png?retry=1', 'a.png?retry=2']);
  expect(r.waits).toEqual(IMAGE_RETRY_WAITS_MS.slice(0, 2));
});

it('gives up in the end, with the real error', async () => {
  const r = run(Infinity);
  await expect(r.result).rejects.toThrow('503');
  expect(r.asked).toHaveLength(IMAGE_RETRY_WAITS_MS.length + 1);
});
