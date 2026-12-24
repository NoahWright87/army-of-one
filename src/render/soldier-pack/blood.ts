/** Blood on the ground, drawn once at start-up: strips of spatter, and pools. */
import type Phaser from 'phaser';
import { hash01 } from '../../sim/core/hash';

export const STRIP = { width: 160, height: 32 };
export const POOL_PX = 48;
const LOOKS = 4;
export const stripKey = (look: number): string => `blood_strip_${look % LOOKS}`;
export const poolKey = (look: number): string => `blood_pool_${look % LOOKS}`;

export function ensureBloodTextures({ textures }: Phaser.Scene): void {
  for (let look = 0; look < LOOKS; look++) {
    const luck = (n: number, what: string): number => hash01(`blood${look}:${n}${what}`);
    const paint = (key: string, w: number, h: number, blots: () => Iterable<number[]>): void => {
      if (textures.exists(key)) return;
      const canvas = textures.createCanvas(key, w, h);
      const ctx = canvas?.getContext();
      if (!canvas || !ctx) return;
      ctx.fillStyle = '#6e0d14';
      for (const [x, y, rx, ry] of blots()) {
        ctx.beginPath();
        ctx.ellipse(x!, y!, rx!, ry!, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      canvas.refresh();
    };
    paint(stripKey(look), STRIP.width, STRIP.height, function* () {
      for (let n = 0; n < 34; n++) {
        const size = 0.8 + luck(n, 's') ** 3 * 5;
        const y = STRIP.height / 2 + (luck(n, 'y') - 0.5) * (STRIP.height - 14);
        yield [8 + luck(n, 'x') * (STRIP.width - 16), y, size * 1.5, size];
      }
    });
    paint(poolKey(look), POOL_PX, POOL_PX, function* () {
      const mid = POOL_PX / 2;
      yield [mid, mid, 15, 13];
      for (let n = 0; n < 9; n++) {
        const turn = luck(n, 't') * Math.PI * 2;
        const far = 9 + luck(n, 'f') * 9;
        const size = 2 + luck(n, 's') * 4;
        yield [mid + Math.cos(turn) * far, mid + Math.sin(turn) * far, size, size];
      }
    });
  }
}
