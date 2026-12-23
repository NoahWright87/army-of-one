/**
 * The 3D soldiers in the game: loads the baked pieces a soldier needs, paints them in his army's
 * colors, stacks them, and hands out textures. Only looks that turn up are loaded, one at a time;
 * until one is ready, `figure` says null and the caller draws the old art.
 */
import type Phaser from 'phaser';
import { ARMY_PRESETS, paintArmy, type ArmyPresetId } from '../../content/army-colors';
import {
  INDEX_STEP,
  PACK_FPS,
  PRONE_ORDER,
  UPRIGHT_ORDER,
  armsSets,
  armsSheet,
  wearSheet,
  type PackIndex,
  type PackMove,
  type PackSheet,
  type SoldierLook,
} from '../../content/soldier-pack';
import { SPRITE_PX_PER_METER, type SoldierLayer } from '../../content/soldier-poses';
import { UNITS_PER_METER } from '../../content/units';
import { SOLDIER_PACK_URL, soldierSheetUrl } from '../assets/asset-urls';
import { shelve } from './encode';
import type { Shown } from './motion';

/** Every picture is placed on a square this big (px at full size), with the soldier in the middle. */
const FIELD = 512;
const ATLAS_WIDTH = 1024;

export type SoldierSide = 'ours' | 'theirs';

export interface SoldierArtOptions {
  on: boolean;
  /** Frames per second shown: 24, 12 or 8. */
  fps: number;
  /** Picture size: 1 is `SPRITE_PX_PER_METER`. */
  size: number;
  ours: ArmyPresetId;
  theirs: ArmyPresetId;
}

/** One piece of a picture: a frame of a sheet. */
interface Part {
  sheet: string;
  frame: number;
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

const LOOPS: readonly PackMove[] = ['walk', 'jog', 'sprint'];

/** Which picture of a move to show. */
export function frameName(atlas: Atlas, { move, at }: Shown): string {
  const count = atlas.counts[move] ?? 1;
  const n = LOOPS.includes(move) ? Math.floor(at * count) % count : Math.round(at * (count - 1));
  return `${move}:${Math.min(count - 1, Math.max(0, n))}`;
}

const known = new WeakMap<Phaser.Textures.TextureManager, SoldierArt>();
let packIndex: Promise<PackIndex> | null = null;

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
  /** The sheets last painted: the next look usually wears the same. */
  private readonly painted = new Map<string, Promise<PaintedSheet>>();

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
    this.painted.clear();
  }

  /** Null until it has loaded, or when these soldiers are switched off. */
  figure(look: SoldierLook, side: SoldierSide): SoldierFigure | null {
    if (!this.options?.on) return null;
    const key = `${look.armor}:${look.gun}:${side}`;
    const ready = this.figures.get(key);
    if (ready) return ready;
    const legs = this.atlas(`legs:${look.armor}:${side}`, side, () => legsPictures(look));
    const arms = this.atlas(`arms:${key}`, side, () => armsPictures(look));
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
        const made = await this.make(pictures(), side, options);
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

  private async make(
    pictures: Pictures,
    side: SoldierSide,
    { fps, size, ...army }: SoldierArtOptions,
  ): Promise<Made> {
    const { sheets } = await (packIndex ??= loadIndex());
    const every = Math.max(1, Math.round(PACK_FPS / fps));
    const counts: Made['counts'] = {};
    const names: { name: string; at: number }[] = [];
    const boxes: { parts: Part[]; x: number; y: number; w: number; h: number }[] = [];
    const seen = new Map<string, number>();
    const used = new Set<string>();
    for (const [move, layers] of Object.entries(pictures) as [PackMove, PictureLayers][]) {
      const sets = layers.map(({ sheet, set }) => {
        const frames = sheets[sheet]?.sets[set];
        if (!frames) throw new Error(`No ${set} in ${sheet}`);
        used.add(sheet);
        return { sheet, frames };
      });
      const total = Math.max(...sets.map((s) => s.frames.length));
      let count = 0;
      for (let n = 0; n < total; n += every) {
        const ordered = move === 'drop' && n > total / 2 ? reorder(sets) : sets;
        const parts = ordered.map(({ sheet, frames }) => ({
          sheet,
          frame: frames[n % frames.length]!,
        }));
        const key = parts.map((p) => `${p.sheet}.${p.frame}`).join();
        let at = seen.get(key);
        if (at === undefined) {
          seen.set(key, (at = boxes.length));
          boxes.push({ parts, ...bounds(parts, sheets, size) });
        }
        names.push({ name: `${move}:${count++}`, at });
      }
      counts[move] = count;
    }

    const colors = ARMY_PRESETS[army[side]];
    const painted = new Map<string, PaintedSheet>();
    for (const id of used) {
      const key = `${id}:${side}`;
      let sheet = this.painted.get(key);
      if (!sheet) {
        this.painted.set(key, (sheet = paintSheet(id, sheets[id]!, colors)));
        const oldest = this.painted.keys().next().value!;
        if (this.painted.size > 3) this.painted.delete(oldest);
      }
      painted.set(id, await sheet);
    }
    const { spots, height } = shelve(boxes, ATLAS_WIDTH);
    const canvas = document.createElement('canvas');
    canvas.width = ATLAS_WIDTH;
    canvas.height = height;
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    boxes.forEach(({ parts, x, y }, i) => {
      const [left, top] = spots[i]!;
      for (const { sheet, frame } of parts) {
        const [sx, sy, w, h, ox, oy] = frameAt(sheets[sheet]!, frame);
        const [dx, dy] = [left + ox * size - x, top + oy * size - y];
        ctx.drawImage(painted.get(sheet)!, sx, sy, w, h, dx, dy, w * size, h * size);
      }
    });
    return { canvas, counts, names, boxes, spots, field: FIELD * size };
  }

  private upload(key: string, { canvas, counts, names, boxes, spots, field }: Made): Atlas {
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

type PaintedSheet = HTMLCanvasElement;
type PictureLayers = { sheet: string; set: string }[];
type Pictures = Partial<Record<PackMove, PictureLayers>>;
interface Made {
  canvas: HTMLCanvasElement;
  counts: Partial<Record<PackMove, number>>;
  names: { name: string; at: number }[];
  /** Around the soldier, in texture px. */
  boxes: { x: number; y: number; w: number; h: number }[];
  spots: [number, number][];
  field: number;
}

function legsPictures({ armor }: SoldierLook): Pictures {
  const sheet = wearSheet(armor);
  const body = (move: PackMove): PictureLayers => [{ sheet, set: `body.${move}` }];
  return {
    stand: body('stand'),
    walk: body('walk'),
    jog: body('jog'),
    fallen: UPRIGHT_ORDER.map((layer) => ({ sheet, set: `${layer}.fallen` })),
  };
}

function armsPictures(look: SoldierLook): Pictures {
  const [wear, arms] = [wearSheet(look.armor), armsSheet(look)];
  const pictures: Pictures = {};
  for (const move of armsSets(look.gun)) {
    const prone = move.startsWith('prone');
    const whole = prone || move === 'drop' || move === 'sprint';
    const order: readonly SoldierLayer[] = prone ? PRONE_ORDER : UPRIGHT_ORDER;
    pictures[move] = order
      .filter((layer) => whole || layer !== 'body')
      .map((layer) =>
        layer === 'weapon'
          ? { sheet: arms, set: `weapon.${move}` }
          : { sheet: wear, set: `${layer}.${prone ? 'prone' : whole ? move : 'stand'}` },
      );
  }
  return pictures;
}

/** Upright order to prone order: the gun goes to the bottom. */
function reorder<T>([body, vest, weapon, helmet]: T[]): T[] {
  return [weapon!, body!, vest!, helmet!];
}

type FrameNumbers = [number, number, number, number, number, number];
const frameAt = (sheet: PackSheet, n: number): FrameNumbers => sheet.frames[n] as FrameNumbers;

function bounds(parts: readonly Part[], sheets: PackIndex['sheets'], size: number) {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { sheet, frame } of parts) {
    const [, , w, h, x, y] = frameAt(sheets[sheet]!, frame);
    [x0, y0] = [Math.min(x0, x), Math.min(y0, y)];
    [x1, y1] = [Math.max(x1, x + w), Math.max(y1, y + h)];
  }
  const [x, y] = [Math.floor(x0 * size), Math.floor(y0 * size)];
  return { x, y, w: Math.ceil(x1 * size) - x, h: Math.ceil(y1 * size) - y };
}

async function loadIndex(): Promise<PackIndex> {
  try {
    const reply = await fetch(SOLDIER_PACK_URL);
    if (!reply.ok) throw new Error(`pack.json: ${reply.status}`);
    return (await reply.json()) as PackIndex;
  } catch (e) {
    packIndex = null; // try again for the next look
    throw e;
  }
}

/** Color numbers to colors: painting an army is only a different palette. */
async function paintSheet(
  id: string,
  { palette }: PackSheet,
  colors: (typeof ARMY_PRESETS)[ArmyPresetId],
): Promise<PaintedSheet> {
  const image = new Image();
  image.src = soldierSheetUrl(id);
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(image, 0, 0);
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);

  const bare = Uint8ClampedArray.from(palette.flatMap((c) => c.slice(0, 4)));
  const mask = Uint8ClampedArray.from(palette.flatMap((c) => [...c.slice(4), 255]));
  paintArmy(bare, mask, colors);
  const table = new Uint32Array(bare.buffer);
  const out = new Uint32Array(pixels.data.buffer);
  for (let i = 0; i < out.length; i++)
    out[i] = table[Math.round((out[i]! & 255) / INDEX_STEP)] ?? 0;
  ctx.putImageData(pixels, 0, 0);
  return canvas;
}
