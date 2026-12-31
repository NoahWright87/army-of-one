/**
 * The 3D soldiers in the game: hands out textures of the baked pieces a soldier needs. Only looks
 * that turn up are loaded, one at a time; until one is ready, `figure` says null and the caller
 * draws a tactical fallback.
 */
import type Phaser from 'phaser';
import { PAINT_SLOTS, type ArmyColors } from '../../content/army-colors';
import { rigId, type Rig } from '../../content/loadouts';
import type { SoldierLook } from '../../content/soldier-pack';
import { SPRITE_PX_PER_METER } from '../../content/soldier-poses';
import { UNITS_PER_METER } from '../../content/units';
import { paintedMiniaturesReady } from '../assets/painted-miniatures';
import {
  armsPictures,
  fallPictures,
  gunPictures,
  legsPictures,
  makeAtlas,
  piecePictures,
  vehiclePictures,
  type Counts,
  type Made,
  type Pictures,
} from './atlas';

/** Every picture is placed on a square this big (px at full size), with the soldier in the middle. */
const FIELD = 512;

export interface SoldierArtOptions {
  on: boolean;
  /** See `AtlasOptions`. */
  fps: number;
  size: number;
}

interface Atlas {
  key: string;
  /** The frame it was last asked for. */
  used: number;
  bytes: number;
  counts: Counts;
  muzzles: Made['muzzles'];
  joints: Made['joints'];
}

/** A look, ready to draw. */
export interface SoldierFigure {
  /** World units per texture px. */
  scale: number;
  legs: Atlas;
  /** Arms on their own, and whole bodies. A vehicle has everything in one: the same as `legs`. */
  arms: Atlas;
}

/** The ways he can die, ready to draw. */
export interface SoldierDeath {
  scale: number;
  falls: Atlas;
  pieces: Atlas;
  guns: Atlas;
}

/** Frames a texture may go unasked for once colors have changed: about 10 seconds. */
const STALE_FRAMES = 600;

// Asked for every soldier, every frame: keep the names rather than spelling them out again.
const paintKeys = new WeakMap<ArmyColors, string>();
function paintKey(colors: ArmyColors): string {
  let key = paintKeys.get(colors);
  if (key === undefined)
    paintKeys.set(colors, (key = PAINT_SLOTS.map((slot) => colors[slot].toString(16)).join('-')));
  return key;
}
const lookKeys = new WeakMap<SoldierLook, [gun: string, sidearm: string]>();
function lookKey(look: SoldierLook, sidearm: boolean): string {
  let keys = lookKeys.get(look);
  if (!keys) {
    const rest = look.worn.join('+');
    keys = [`${look.armor}:${look.gun}:${rest}`, `${look.armor}:${look.sidearm}:${rest}`];
    lookKeys.set(look, keys);
  }
  return keys[sidearm ? 1 : 0];
}

const rigKeys = new WeakMap<Rig, string>();
function rigKey(rig: Rig): string {
  let key = rigKeys.get(rig);
  if (!key) rigKeys.set(rig, (key = rigId(rig)));
  return key;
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
  private readonly deaths = new Map<string, SoldierDeath>();
  /** The last figure of each look, whatever its colors: worn until the new colors are ready. */
  private readonly latest = new Map<string, SoldierFigure>();
  private frame = 0;
  /** Every color seen. More than one per look means some may be out of use. */
  private readonly painted = new Set<string>();
  private sweepAt = Infinity;
  private queue: Promise<void> = Promise.resolve();

  private constructor(private readonly textures: Phaser.Textures.TextureManager) {}

  /** Call every frame before drawing. New options throw away every texture made with the old. */
  sync(next: SoldierArtOptions): void {
    this.frame++;
    if (this.frame >= this.sweepAt) this.sweep();
    const now = this.options;
    if (now && now.on === next.on && now.fps === next.fps && now.size === next.size) return;
    this.options = { ...next };
    this.round++;
    for (const atlas of this.atlases.values()) if (atlas) this.textures.remove(atlas.key);
    this.atlases.clear();
    this.figures.clear();
    this.deaths.clear();
    this.latest.clear();
    this.painted.clear();
  }

  /** After a change of colors, let go of the textures nobody wears any more. */
  private sweep(): void {
    this.sweepAt = Infinity;
    for (const [id, atlas] of this.atlases) {
      if (!atlas || this.frame - atlas.used < STALE_FRAMES) continue;
      this.textures.remove(atlas.key);
      this.atlases.delete(id);
      for (const figures of [this.figures, this.latest])
        for (const [key, f] of figures)
          if (f.legs === atlas || f.arms === atlas) figures.delete(key);
      for (const [key, d] of this.deaths)
        if (d.falls === atlas || d.pieces === atlas || d.guns === atlas) this.deaths.delete(key);
    }
  }

  get paintedReady(): boolean {
    return this.options?.on === false && paintedMiniaturesReady(this.textures);
  }

  /**
   * Null until it has loaded, or when these soldiers are switched off. `sidearm`: his own gun is
   * put away.
   */
  figure(
    look: SoldierLook,
    colors: ArmyColors,
    sidearm = false,
    showInRoster = false,
  ): SoldierFigure | null {
    if (!this.options || (!this.options.on && !showInRoster)) return null;
    const gun = (sidearm && look.sidearm) || look.gun;
    const plain = lookKey(look, sidearm && look.sidearm !== null);
    return this.dressed(plain, colors, (key, paint) => {
      const boots = look.worn.includes('boots');
      const legs = this.atlas(`legs:${look.armor}:${boots}:${paint}`, colors, () =>
        legsPictures(look),
      );
      const arms = this.atlas(`arms:${key}`, colors, () => armsPictures(look, gun));
      return legs && arms && { legs, arms };
    });
  }

  /**
   * What he shows once dead. Asked for while he lives, so it is there when he needs it; null until
   * all of it is.
   */
  death({ armor }: SoldierLook, colors: ArmyColors): SoldierDeath | null {
    if (!this.options?.on) return null;
    const paint = paintKey(colors);
    const key = `${armor}:${paint}`;
    let death = this.deaths.get(key);
    if (!death) {
      const falls = this.atlas(`falls:${key}`, colors, () => fallPictures(armor));
      const pieces = this.atlas(`pieces:${key}`, colors, () => piecePictures(armor));
      const guns = this.atlas(`guns:${paint}`, colors, gunPictures);
      if (!falls || !pieces || !guns) return null;
      const scale = UNITS_PER_METER / SPRITE_PX_PER_METER / this.options.size;
      this.deaths.set(key, (death = { scale, falls, pieces, guns }));
    }
    death.falls.used = death.pieces.used = death.guns.used = this.frame;
    return death;
  }

  /** The same for a vehicle; both atlases are the one that has everything. */
  vehicle(rig: Rig, colors: ArmyColors): SoldierFigure | null {
    if (!this.options?.on) return null;
    return this.dressed(rigKey(rig), colors, (key) => {
      const all = this.atlas(`vehicle:${key}`, colors, () => vehiclePictures(rig));
      return all && { legs: all, arms: all };
    });
  }

  /** `plain`: which look, whatever its colors. */
  private dressed(
    plain: string,
    colors: ArmyColors,
    load: (key: string, paint: string) => Pick<SoldierFigure, 'legs' | 'arms'> | null,
  ): SoldierFigure | null {
    const paint = paintKey(colors);
    if (!this.painted.has(paint)) {
      this.painted.add(paint);
      this.sweepAt = this.frame + STALE_FRAMES;
    }
    const key = `${plain}:${paint}`;
    let figure = this.figures.get(key);
    if (!figure) {
      const loaded = load(key, paint);
      if (loaded) {
        const scale = UNITS_PER_METER / SPRITE_PX_PER_METER / this.options!.size;
        this.figures.set(key, (figure = { scale, ...loaded }));
      } else figure = this.latest.get(plain);
    }
    if (!figure) return null;
    this.latest.set(plain, figure);
    figure.legs.used = figure.arms.used = this.frame;
    return figure;
  }

  /** What the textures take up on the graphics card, and how many looks are in them. */
  get usage(): { looks: number; bytes: number } {
    let bytes = 0;
    for (const atlas of this.atlases.values()) bytes += atlas?.bytes ?? 0;
    return { looks: this.figures.size, bytes };
  }

  private atlas(id: string, colors: ArmyColors, pictures: () => Pictures): Atlas | null {
    const have = this.atlases.get(id);
    if (have !== undefined) return have;
    this.atlases.set(id, null); // on its way
    const [round, options] = [this.round, this.options!];
    this.queue = this.queue
      .then(async () => {
        if (round !== this.round) return;
        const made = await makeAtlas(pictures(), { ...options, colors });
        if (round === this.round)
          this.atlases.set(id, this.upload(`soldier3d:${round}:${id}`, made));
        // Let a frame through before the next.
        await new Promise((done) => setTimeout(done));
      })
      .catch((e: unknown) =>
        console.warn(`3D soldier "${id}" didn't load; keeping the tactical fallback.`, e),
      );
    return null;
  }

  private upload(
    key: string,
    { canvas, counts, names, boxes, spots, muzzles, joints }: Made,
  ): Atlas {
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
    const bytes = canvas.width * canvas.height * 4;
    return { key, used: this.frame, bytes, counts, muzzles, joints };
  }
}
