/** Lays animation frames out in a grid: a sprite sheet, its paint mask, and how to read them. */
import { SHEET_COLUMNS, type SheetFps, type SoldierClipId } from '../../content/soldier-clips';
import type { SpriteLayer } from '../../render/soldier3d/sprite-renderer';
import { el } from '../dom';

export interface Sheet {
  color: HTMLCanvasElement;
  mask: HTMLCanvasElement;
  info: SheetInfo;
}

/** Saved next to the image. `frameWidth` / `frameHeight` are what Phaser's spritesheet loader asks for. */
export interface SheetInfo {
  animation: SoldierClipId;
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
  const [color, mask] = [blank(info), blank(info)];
  const colorCtx = color.getContext('2d')!;
  const maskCtx = mask.getContext('2d')!;
  for (let i = 0; i < info.frames; i++) {
    if (!keepGoing(i)) return null;
    await breathe();
    const sprite = frame(i);
    const [x, y] = corner(info, i);
    colorCtx.putImageData(sprite.color, x, y);
    maskCtx.putImageData(sprite.mask, x, y);
  }
  return { color, mask, info };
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
