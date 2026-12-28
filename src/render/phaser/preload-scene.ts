import Phaser from 'phaser';
import { ASSET_MANIFEST, imageAsset, type ImageKey } from '../../content/assets';
import {
  IMAGE_RETRY_WAITS_MS,
  RUBBLE_IMAGES,
  missingStartupImages,
  retryUrl,
  startupImages,
} from '../assets/startup-assets';
import { runtimePhase, watchForStall } from '../../app/runtime-errors';
import { assetUrl } from '../assets/asset-urls';
import { IMPACT_SHEET, impactAnimationKey, impactFrames } from '../../content/combat-art';
import {
  EXPLOSION_SHEETS,
  explosionAnimationKey,
  explosionFrames,
  type ExplosionSize,
} from '../../content/explosions';

/**
 * Loads required images by key, then starts the requested scene (or, with `next` null,
 * just calls `onReady`: the PHASE04 game flow starts battles itself).
 */
export class PreloadScene extends Phaser.Scene {
  private deadline?: ReturnType<typeof watchForStall>;
  private completed = 0;
  private retries = 0;
  private readonly failed = new Set<string>();

  constructor(
    private readonly next: string | null,
    private readonly onReady?: () => void,
    private readonly onFailure: (error: Error) => void = (error) => {
      throw error;
    },
    private readonly onProgress?: (done: number, total: number) => void,
    private readonly images: readonly ImageKey[] = startupImages(),
    private readonly warm?: (textures: Phaser.Textures.TextureManager) => void,
  ) {
    super('preload');
  }

  preload(): void {
    runtimePhase('loading images');
    this.deadline = watchForStall('required images');
    this.load.on(Phaser.Loader.Events.FILE_PROGRESS, () => this.deadline?.progress());
    this.load.on(Phaser.Loader.Events.FILE_LOAD_ERROR, (file: Phaser.Loader.File) => {
      this.failed.add(file.key);
      runtimePhase(`image request failed: ${file.key}`);
    });
    this.load.on(Phaser.Loader.Events.FILE_COMPLETE, (key: string) => {
      this.deadline?.progress();
      runtimePhase(`loaded image: ${key}`);
      this.onProgress?.(++this.completed, this.images.length);
    });
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.deadline?.stop());
    this.onProgress?.(0, this.images.length);
    for (const key of this.images) this.request(key, assetUrl(key));
    this.warm?.(this.textures);
  }

  private request(key: ImageKey, url: string): void {
    const { sheet } = imageAsset(key);
    if (sheet) this.load.spritesheet(key, url, sheet);
    else this.load.image(key, url);
  }

  /**
   * One failed request must not stop the game. Phaser never retries an HTTP error, and retries a
   * dropped connection at once, inside the same hiccup: so ask again for what's missing, later.
   */
  create(): void {
    const missing = missingStartupImages(this.images, (key) => this.textures.exists(key));
    const wait = IMAGE_RETRY_WAITS_MS[this.retries];
    if (missing.length && wait !== undefined) {
      const attempt = ++this.retries;
      runtimePhase(`retrying images (${attempt}): ${missing.join(', ')}`);
      this.deadline?.progress();
      this.time.delayedCall(wait, () => {
        for (const key of missing) this.request(key, retryUrl(assetUrl(key), attempt));
        this.load.once(Phaser.Loader.Events.COMPLETE, () => this.create());
        this.load.start();
      });
      return;
    }
    this.deadline?.stop();
    if (missing.length) {
      this.onFailure(
        new Error(
          `Required images failed to load or decode: ${missing.join(', ')}. Failed requests: ${[...this.failed].join(', ') || 'none (image decode/cache failure)'}`,
        ),
      );
      return;
    }
    runtimePhase('preparing image textures and animations');
    for (let row = 0; row < IMPACT_SHEET.rows; row++) {
      const key = impactAnimationKey(row);
      if (!this.anims.exists(key))
        this.anims.create({
          key,
          frames: this.anims.generateFrameNumbers(IMPACT_SHEET.key, { frames: impactFrames(row) }),
          frameRate: IMPACT_SHEET.frameRate,
          repeat: 0,
        });
    }
    for (const size of Object.keys(EXPLOSION_SHEETS) as ExplosionSize[]) {
      const spec = EXPLOSION_SHEETS[size];
      for (let row = 0; row < spec.rows; row++) {
        const key = explosionAnimationKey(size, row);
        if (!this.anims.exists(key))
          this.anims.create({
            key,
            frames: this.anims.generateFrameNumbers(spec.key, {
              frames: explosionFrames(size, row),
            }),
            frameRate: spec.frameRate,
            repeat: 0,
          });
      }
    }
    // Optional rubble and audio decode run in the background.
    this.scene.launch('background-preload');
    if (this.next) this.scene.start(this.next);
    this.onReady?.();
  }
}

export class BackgroundPreloadScene extends Phaser.Scene {
  constructor() {
    super('background-preload');
  }

  preload(): void {
    for (const key of RUBBLE_IMAGES) {
      if (!this.textures.exists(key)) this.load.image(key, assetUrl(key));
    }
    for (const asset of ASSET_MANIFEST) {
      if (asset.kind === 'sound') this.load.audio(asset.key, assetUrl(asset.key));
    }
  }

  create(): void {
    this.scene.stop();
  }
}
