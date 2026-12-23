/**
 * The 3D soldiers in the game: hands out textures of the baked pieces a soldier needs. Only looks
 * that turn up are loaded, one at a time; until one is ready, `figure` says null and the caller
 * draws the old art.
 */
import type Phaser from 'phaser';
import { ARMY_PRESETS, type ArmyPresetId } from '../../content/army-colors';
import type { PackMove, SoldierLook } from '../../content/soldier-pack';
import { SPRITE_PX_PER_METER } from '../../content/soldier-poses';
import { UNITS_PER_METER } from '../../content/units';
import { armsPictures, legsPictures, makeAtlas, type Made, type Pictures } from './atlas';

/** Every picture is placed on a square this big (px at full size), with the soldier in the middle. */
const FIELD = 512;

export type SoldierSide = 'ours' | 'theirs';

export interface SoldierArtOptions {
  on: boolean;
  /** See `AtlasOptions`. */
  fps: number;
  size: number;
  ours: ArmyPresetId;
  theirs: ArmyPresetId;
}

interface Atlas {
  key: string;
  bytes: number;
  counts: Partial<Record<PackMove, number>>;
}

/** A look, ready to draw. */
export interface SoldierFigure {
  /** World units per texture px. */
  scale: number;
  legs: Atlas;
  /** Arms on their own, and whole bodies. */
  arms: Atlas;
}

const known = new WeakMap<Phaser.Textures.TextureManager, SoldierArt>();

export class SoldierArt {
  /** One per game: scenes share what is loaded. */
  static of(textures: Phaser.Textures.TextureManager): SoldierArt {
    let art = known.get(textures);
    if (!art) known.set(textures, (art = new SoldierArt(textures)));
    return art;
  }

  private options: SoldierArtOptions | null = null;
  private round = 0;
  private readonly atlases = new Map<string, Atlas | null>();
  private readonly figures = new Map<string, SoldierFigure>();
  private queue: Promise<void> = Promise.resolve();

  private constructor(private readonly textures: Phaser.Textures.TextureManager) {}

  /** Call every frame before drawing. New options throw away every texture made with the old. */
  sync(next: SoldierArtOptions): void {
    const now = this.options;
    if (now && (Object.keys(next) as (keyof SoldierArtOptions)[]).every((k) => now[k] === next[k]))
      return;
    this.options = { ...next };
    this.round++;
    for (const atlas of this.atlases.values()) if (atlas) this.textures.remove(atlas.key);
    this.atlases.clear();
    this.figures.clear();
  }

  /**
   * Null until it has loaded, or when these soldiers are switched off. `sidearm`: his own gun is
   * put away.
   */
  figure(look: SoldierLook, side: SoldierSide, sidearm = false): SoldierFigure | null {
    if (!this.options?.on) return null;
    const gun = (sidearm && look.sidearm) || look.gun;
    const worn = look.worn.join('+');
    const key = `${look.armor}:${gun}:${worn}:${side}`;
    const ready = this.figures.get(key);
    if (ready) return ready;
    const legs = this.atlas(`legs:${look.armor}:${look.worn.includes('boots')}:${side}`, side, () =>
      legsPictures(look),
    );
    const arms = this.atlas(`arms:${key}`, side, () => armsPictures(look, gun));
    if (!legs || !arms) return null;
    const scale = UNITS_PER_METER / SPRITE_PX_PER_METER / this.options.size;
    const figure = { scale, legs, arms };
    this.figures.set(key, figure);
    return figure;
  }

  /** What the textures take up on the graphics card, and how many looks are in them. */
  get usage(): { looks: number; bytes: number } {
    let bytes = 0;
    for (const atlas of this.atlases.values()) bytes += atlas?.bytes ?? 0;
    return { looks: this.figures.size, bytes };
  }

  private atlas(id: string, side: SoldierSide, pictures: () => Pictures): Atlas | null {
    const have = this.atlases.get(id);
    if (have !== undefined) return have;
    this.atlases.set(id, null); // on its way
    const [round, options] = [this.round, this.options!];
    this.queue = this.queue
      .then(async () => {
        if (round !== this.round) return;
        const made = await makeAtlas(pictures(), {
          ...options,
          colors: ARMY_PRESETS[options[side]],
        });
        if (round === this.round)
          this.atlases.set(id, this.upload(`soldier3d:${round}:${id}`, made));
        // Let a frame through before the next.
        await new Promise((done) => setTimeout(done));
      })
      .catch((e: unknown) =>
        console.warn(`3D soldier "${id}" didn't load; keeping the old art.`, e),
      );
    return null;
  }

  private upload(key: string, { canvas, counts, names, boxes, spots }: Made): Atlas {
    const field = FIELD * this.options!.size;
    const texture = this.textures.addCanvas(key, canvas);
    if (!texture) throw new Error('The browser gave no texture');
    for (const { name, at } of names) {
      const [x, y] = spots[at]!;
      const box = boxes[at]!;
      texture
        .add(name, 0, x, y, box.w, box.h)
        ?.setTrim(field, field, field / 2 + box.x, field / 2 + box.y, box.w, box.h);
    }
    return { key, bytes: canvas.width * canvas.height * 4, counts };
  }
}
