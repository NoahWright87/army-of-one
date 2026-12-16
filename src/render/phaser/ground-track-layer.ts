import type Phaser from 'phaser';
import { GROUND } from '../../content/ground';
import { GROUND_MARKS } from '../../content/tuning';
import { meters } from '../../content/units';
import { secondsToTicks } from '../../sim/core/time';
import type { GroundTrackEvent } from '../../sim/events';
import { isRaining, roofAt } from '../../sim/world/atmosphere';
import { isPaved } from '../../sim/world/ground';
import type { MapDef } from '../../sim/world/map';
import { DEPTH } from '../depth';

const MAX_AGE = secondsToTicks(GROUND_MARKS.lifetimeSeconds);
const MAX_VISIBLE = 640;
const PAD = meters(0.35);
const STYLES = {
  boot: { width: meters(0.28), height: meters(0.14), alpha: 0.49 },
  tire: { width: meters(0.25), height: meters(0.21), alpha: 0.49 },
  tread: { width: meters(0.31), height: meters(0.33), alpha: 0.56 },
} as const;

export function trackAlpha(map: MapDef, mark: GroundTrackEvent, tick: number): number {
  const age = tick - mark.tick;
  if (age < 0 || age >= MAX_AGE) return 0;
  const weather = roofAt(map, mark)
    ? 1
    : map.weather?.kind === 'snow'
      ? GROUND_MARKS.snowLifetimeScale
      : isRaining(map.weather)
        ? GROUND_MARKS.rainLifetimeScale
        : 1;
  const paved = isPaved(mark.surface);
  const life = MAX_AGE * weather * (paved ? GROUND_MARKS.pavedLifetimeScale : 1);
  const opacity = paved ? 0.17 : mark.surface === 'G' || mark.surface === 'U' ? 0.72 : 1;
  return STYLES[mark.style].alpha * opacity * Math.max(0, 1 - age / life) ** 1.5;
}

function textureFor(scene: Phaser.Scene, { style, surface }: GroundTrackEvent): string {
  const key = `ground-track-${style}-${surface}`;
  if (scene.textures.exists(key)) return key;
  const texture = scene.textures.createCanvas(key, 32, 32);
  if (!texture) throw new Error('Cannot create ground track texture');
  const ctx = texture.context;
  // Bake the soil tint into the stamp so the same color works with either renderer.
  const tint = (GROUND[surface].color & 0xfefefe) >> 1;
  ctx.fillStyle = `#${tint.toString(16).padStart(6, '0')}`;
  if (style === 'boot') {
    // The two separated contact patches read as a sole and heel at game zoom.
    ctx.beginPath();
    ctx.ellipse(21, 16, 9, 9, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(7, 16, 4, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.clearRect(18, 7, 2, 18);
  } else if (style === 'tire') {
    for (const x of [3, 13, 23]) {
      ctx.beginPath();
      ctx.moveTo(x, 4);
      ctx.lineTo(x + 6, 15);
      ctx.lineTo(x, 28);
      ctx.lineTo(x + 4, 28);
      ctx.lineTo(x + 10, 15);
      ctx.lineTo(x + 4, 4);
      ctx.fill();
    }
  } else {
    for (const x of [3, 17]) {
      ctx.fillRect(x, 3, 9, 26);
      ctx.clearRect(x, 14, 3, 4);
      ctx.clearRect(x + 6, 14, 3, 4);
    }
  }
  texture.refresh();
  return key;
}

export class GroundTrackLayer {
  private marks: GroundTrackEvent[] = [];
  private readonly sprites: Phaser.GameObjects.Image[] = [];
  private drawn = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly map: MapDef,
  ) {}

  reset(): void {
    this.marks = [];
  }

  add(mark: GroundTrackEvent): void {
    this.marks.push(mark);
  }

  trim(tick: number): void {
    // Keep a small expired prefix to amortize compaction in long live battles.
    if ((this.marks[511]?.tick ?? Infinity) < tick - MAX_AGE) {
      this.marks = this.marks.slice(this.after(tick - MAX_AGE));
    }
  }

  private after(tick: number): number {
    let lo = 0;
    let hi = this.marks.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (this.marks[mid]!.tick <= tick) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  render(tick: number): void {
    const view = this.scene.cameras.main.worldView;
    const end = this.after(tick);
    let count = 0;
    for (let i = end - 1; i >= 0 && count < MAX_VISIBLE; i--) {
      const mark = this.marks[i]!;
      if (mark.tick <= tick - MAX_AGE) break;
      if (
        mark.x < view.x - PAD ||
        mark.x > view.right + PAD ||
        mark.y < view.y - PAD ||
        mark.y > view.bottom + PAD
      )
        continue;
      const alpha = trackAlpha(this.map, mark, tick);
      if (alpha <= 0) continue;
      const key = textureFor(this.scene, mark);
      const sprite =
        this.sprites[count] ??
        (this.sprites[count] = this.scene.add.image(0, 0, key).setDepth(DEPTH.groundTrack));
      if (sprite.texture.key !== key) sprite.setTexture(key);
      const { width, height } = STYLES[mark.style];
      sprite
        .setVisible(true)
        .setPosition(mark.x, mark.y)
        .setRotation(mark.angle)
        .setDisplaySize(width, height)
        .setAlpha(alpha);
      count++;
    }
    for (let i = count; i < this.drawn; i++) this.sprites[i]!.setVisible(false);
    this.drawn = count;
  }

  get drawnCount(): number {
    return this.drawn;
  }

  get pooledCount(): number {
    return this.sprites.length;
  }
}
