/** Lays animation frames out in a grid: a sprite sheet, its paint mask, and how to read them. */
import { paintArmy, type ArmyColors } from '../../content/army-colors';
import { SHEET_COLUMNS, type SheetFps } from '../../content/soldier-clips';
import type { SpriteLayer } from '../../render/soldier3d/sprite-renderer';
import { el } from '../dom';

export interface Sheet {
  /** Paintable parts are grey here; `color` is this with the army colors put on. */
  bare: HTMLCanvasElement;
  mask: HTMLCanvasElement;
  color: HTMLCanvasElement;
  info: SheetInfo;
}

/** Saved next to the image. `frameWidth` / `frameHeight` are what Phaser's spritesheet loader asks for. */
export interface SheetInfo {
  animation: string;
  frameWidth: number;
  frameHeight: number;
  frames: number;
  columns: number;
  fps: SheetFps;
  loop: boolean;
}

/** Let the browser draw (and take taps) between slow steps. */
export const breathe = (): Promise<void> =>
  new Promise((done) => requestAnimationFrame(() => setTimeout(done)));

/** Render every frame of a sheet; `keepGoing` hears about each one, and stops it by saying no. */
export async function renderSheet(
  info: SheetInfo,
  frame: (index: number) => SpriteLayer,
  keepGoing: (done: number) => boolean,
): Promise<Sheet | null> {
  const [bare, mask] = [blank(info), blank(info)];
  const bareCtx = bare.getContext('2d')!;
  const maskCtx = mask.getContext('2d')!;
  for (let i = 0; i < info.frames; i++) {
    if (!keepGoing(i)) return null;
    await breathe();
    const sprite = frame(i);
    const [x, y] = corner(info, i);
    bareCtx.putImageData(sprite.bare, x, y);
    maskCtx.putImageData(sprite.mask, x, y);
  }
  return { bare, mask, color: blank(info), info };
}

/** Put army colors on a finished sheet. A frame at a time, to go easy on a phone's memory. */
export function paintSheet({ bare, mask, color, info }: Sheet, colors: ArmyColors): void {
  const [from, through] = [bare.getContext('2d')!, mask.getContext('2d')!];
  const to = color.getContext('2d')!;
  for (let i = 0; i < info.frames; i++) {
    const [x, y] = corner(info, i);
    const area = [x, y, info.frameWidth, info.frameHeight] as const;
    const pixels = from.getImageData(...area);
    paintArmy(pixels.data, through.getImageData(...area).data, colors);
    to.putImageData(pixels, x, y);
  }
}

function blank(info: SheetInfo): HTMLCanvasElement {
  const canvas = el('canvas');
  canvas.width = info.columns * info.frameWidth;
  canvas.height = Math.ceil(info.frames / info.columns) * info.frameHeight;
  return canvas;
}

function corner(info: SheetInfo, index: number): [number, number] {
  return [
    (index % info.columns) * info.frameWidth,
    Math.floor(index / info.columns) * info.frameHeight,
  ];
}

export function sheetColumns(frames: number): number {
  return Math.min(frames, SHEET_COLUMNS);
}

/** Draw one frame of a sheet over the whole of `target`. */
export function drawFrame(target: HTMLCanvasElement, sheet: Sheet, index: number): void {
  const { frameWidth: w, frameHeight: h } = sheet.info;
  const ctx = target.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.clearRect(0, 0, target.width, target.height);
  ctx.drawImage(sheet.color, ...corner(sheet.info, index), w, h, 0, 0, target.width, target.height);
}
