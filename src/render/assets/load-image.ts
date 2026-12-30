import { IMAGE_RETRY_WAITS_MS, retryUrl } from './startup-assets';

const decode = async (url: string): Promise<HTMLImageElement> => {
  const image = new Image();
  image.src = url;
  await image.decode();
  return image;
};
const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** A decoded image, asked for again a few times if it fails: one hiccup is not an error. */
export async function loadImage(
  url: string,
  load: (url: string) => Promise<HTMLImageElement> = decode,
  wait: (ms: number) => Promise<void> = pause,
): Promise<HTMLImageElement> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await load(attempt ? retryUrl(url, attempt) : url);
    } catch (error) {
      const ms = IMAGE_RETRY_WAITS_MS[attempt];
      if (ms === undefined) throw error;
      await wait(ms);
    }
  }
}
