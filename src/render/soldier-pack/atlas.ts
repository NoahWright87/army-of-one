/**
 * Puts a soldier's baked pieces together: paints the sheets in an army's colors, stacks the pieces
 * and packs every picture on one canvas. No game engine here, so menus can show soldiers too.
 */
import { loadImage } from '../assets/load-image';
import { paintArmy, type ArmyColors } from '../../content/army-colors';
import { GUN_IDS, type GunId } from '../../content/soldier-gear';
import {
  DROPPED_SHEET,
  FALL_IDS,
  HELMET_PIECE,
  PIECE_IDS,
  STUMP_PIECE,
  deathSheet,
  fallSet,
  lyingSet,
  pieceSet,
  piecesSheet,
  type FallId,
  type PieceId,
} from '../../content/soldier-deaths';
import {
  INDEX_STEP,
  PACK_FPS,
  WORN_SHEET,
  armsSets,
  armsSheet,
  wearSheet,
  wornSet,
  type PackArmor,
  type PackIndex,
  type PackMove,
  type PackSheet,
  type SoldierLook,
} from '../../content/soldier-pack';
import type { Rig } from '../../content/loadouts';
import { gunSet, hullSet, vehicleSheet, wreckSet } from '../../content/vehicle-pack';
import type { SoldierLayer } from '../../content/soldier-poses';
import { SOLDIER_PACK_URL, soldierSheetUrl } from '../assets/asset-urls';
import type { PieceJoints } from './dismember';
import { shelve } from './encode';

const ATLAS_WIDTH = 1024;

/** One piece of a picture: a frame of a sheet. */
interface Part {
  sheet: string;
  frame: number;
}
/** What a picture shows: a soldier's move, or a vehicle's rolling hull, firing gun or wreck. */
export type PictureId =
  | PackMove
  | 'roll'
  | 'shot'
  | 'wreck'
  | `fall.${FallId}`
  | `lying.${FallId}`
  | `piece.${PieceId}`
  | `gun.${GunId}`;
/** One picture, and how far through it (0..1). */
export interface ShownPicture {
  move: PictureId;
  at: number;
}
export type Counts = Partial<Record<PictureId, number>>;

export interface AtlasOptions {
  /** Frames per second shown: 24, 12 or 8. */
  fps: number;
  /** Picture size: 1 is `SPRITE_PX_PER_METER`. */
  size: number;
  colors: ArmyColors;
}

const LOOPS: readonly PictureId[] = ['walk', 'jog', 'sprint', 'crawl', 'roll'];

/** Which picture of a move to show. */
export function frameName({ counts }: { counts: Counts }, { move, at }: ShownPicture): string {
  const count = counts[move] ?? 1;
  const n = LOOPS.includes(move) ? Math.floor(at * count) % count : Math.round(at * (count - 1));
  return `${move}:${Math.min(count - 1, Math.max(0, n))}`;
}

let packIndex: Promise<PackIndex> | null = null;
/** The sheets last painted: the next look usually wears the same. */
const painted = new Map<string, Promise<HTMLCanvasElement>>();
const KEEP_PAINTED = 4;

export async function makeAtlas(
  pictures: Pictures,
  { fps, size, colors }: AtlasOptions,
): Promise<Made> {
  const { sheets } = await (packIndex ??= loadIndex());
  const every = Math.max(1, Math.round(PACK_FPS / fps));
  const counts: Counts = {};
  const muzzles: Made['muzzles'] = {};
  const joints: PieceJoints = {};
  const names: { name: string; at: number }[] = [];
  const boxes: { parts: Part[]; x: number; y: number; w: number; h: number }[] = [];
  const seen = new Map<string, number>();
  const used = new Set<string>();
  for (const [move, layers] of Object.entries(pictures) as [PictureId, PictureLayers][]) {
    const sets = layers.map(({ sheet, set }) => {
      const frames = sheets[sheet]?.sets[set];
      if (!frames) throw new Error(`No ${set} in ${sheet}`);
      used.add(sheet);
      return { sheet, frames };
    });
    const total = Math.max(...sets.map((s) => s.frames.length));
    let count = 0;
    for (let n = 0; n < total; n += every) {
      const ordered = move === 'drop' && n > total / 2 ? gunFirst(sets) : sets;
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
    for (const { sheet, set } of layers) {
      const { muzzles: ends, joints: spots } = sheets[sheet]!;
      if (ends?.[set]) muzzles[move] = ends[set].filter((_, n) => n % every === 0);
      if (spots?.[set]) joints[move.replace('piece.', '')] = spots[set];
    }
  }

  const ready = new Map<string, HTMLCanvasElement>();
  for (const id of used) {
    const key = `${id}:${Object.values(colors).join()}`;
    let sheet = painted.get(key);
    if (!sheet) {
      painted.set(key, (sheet = paintSheet(id, sheets[id]!, colors)));
      sheet.catch(() => painted.delete(key));
      if (painted.size > KEEP_PAINTED) painted.delete(painted.keys().next().value!);
    }
    ready.set(id, await sheet);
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
      ctx.drawImage(ready.get(sheet)!, sx, sy, w, h, dx, dy, w * size, h * size);
    }
  });
  const at = new Map(names.map((n) => [n.name, n.at]));
  return { canvas, counts, names, boxes, spots, at, muzzles, joints };
}

type PictureLayers = { sheet: string; set: string }[];
export type Pictures = Partial<Record<PictureId, PictureLayers>>;
export interface Made {
  canvas: HTMLCanvasElement;
  counts: Counts;
  names: { name: string; at: number }[];
  /** Around the soldier, in texture px. */
  boxes: { x: number; y: number; w: number; h: number }[];
  spots: [number, number][];
  /** Where the gun ends in each picture that has one: px ahead and to the right, at full size. */
  muzzles: Partial<Record<PictureId, (readonly [number, number])[]>>;
  joints: PieceJoints;
  /** Picture name to its place in `boxes` and `spots`. */
  at: Map<string, number>;
}

const wornLayers = (look: SoldierLook, move: PackMove): PictureLayers =>
  look.worn
    .filter((id) => id !== 'boots')
    .map((id) => ({ sheet: WORN_SHEET, set: wornSet(id, move) }));

function bodyLayers(look: SoldierLook, move: PackMove): PictureLayers {
  const body = { sheet: wearSheet(look.armor), set: `body.${move}` };
  return look.worn.includes('boots')
    ? [body, { sheet: WORN_SHEET, set: wornSet('boots', move) }]
    : [body];
}

export function legsPictures(look: SoldierLook): Pictures {
  return {
    stand: bodyLayers(look, 'stand'),
    walk: bodyLayers(look, 'walk'),
    jog: bodyLayers(look, 'jog'),
    kneel: bodyLayers(look, 'kneel'),
  };
}

/** Upper bodies with `gun` in hand, and the moves that take the whole body. */
export function armsPictures(look: SoldierLook, gun: GunId): Pictures {
  const wear = wearSheet(look.armor);
  const piece = (layer: SoldierLayer, move: PackMove) => ({ sheet: wear, set: `${layer}.${move}` });
  const pictures: Pictures = {
    fallen: [
      ...bodyLayers(look, 'fallen'),
      piece('vest', 'fallen'),
      ...wornLayers(look, 'fallen'),
      piece('weapon', 'fallen'),
      piece('helmet', 'fallen'),
    ],
  };
  for (const move of armsSets(gun)) {
    const lying = move === 'crawl' || move.startsWith('prone');
    // The chest is the same in every picture of a crawl, and wherever only the arms move.
    const chest = lying ? 'prone' : move === 'drop' || move === 'sprint' ? move : 'stand';
    const legs = move === 'crawl' ? 'crawl' : chest;
    const weapon = { sheet: armsSheet(look.armor, gun), set: `weapon.${move}` };
    const below = [...bodyLayers(look, legs), piece('vest', chest), ...wornLayers(look, chest)];
    if (chest === 'stand') below.splice(0, bodyLayers(look, legs).length);
    pictures[move] = lying
      ? [weapon, ...below, piece('helmet', chest)]
      : [...below, weapon, piece('helmet', chest)];
  }
  return pictures;
}

/** Everything a vehicle shows: its hull, the gun that turns on it, and what is left of both. */
export function vehiclePictures({ vehicle, body, weapon }: Rig): Pictures {
  const sheet = vehicleSheet(vehicle);
  return {
    roll: [{ sheet, set: hullSet(body) }],
    shot: [{ sheet, set: gunSet(weapon) }],
    wreck: [{ sheet, set: wreckSet(body, weapon) }],
  };
}

/** Every way down, whatever he carried: his hands are empty, and his gear is left out. */
export function fallPictures(armor: PackArmor): Pictures {
  const sheet = deathSheet(armor);
  return Object.fromEntries(
    FALL_IDS.flatMap((id) => [fallSet(id), lyingSet(id)]).map((set) => [set, [{ sheet, set }]]),
  );
}

/** What a blast leaves. */
export function piecePictures(armor: PackArmor): Pictures {
  const sheet = piecesSheet(armor);
  return Object.fromEntries(
    [...PIECE_IDS, HELMET_PIECE, STUMP_PIECE].map((id) => [
      pieceSet(id),
      [{ sheet, set: pieceSet(id) }],
    ]),
  );
}

/** Every gun, lying on the ground. */
export function gunPictures(): Pictures {
  return Object.fromEntries(
    GUN_IDS.map((id) => [`gun.${id}`, [{ sheet: DROPPED_SHEET, set: id }]]),
  );
}

/** Upright order to lying order: the gun, second from the top, goes to the bottom. */
function gunFirst<T>(layers: T[]): T[] {
  return [layers.at(-2)!, ...layers.slice(0, -2), layers.at(-1)!];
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
  colors: ArmyColors,
): Promise<HTMLCanvasElement> {
  const image = await loadImage(soldierSheetUrl(id));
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
