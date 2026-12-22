import { LOADOUT_CANVAS, type SoldierColor, type SoldierPalette } from '../content/loadout-art';

type RGB = readonly [number, number, number];
const COLORS: Record<Exclude<SoldierColor, 'olive'>, RGB> = {
  navy: [65, 100, 153],
  crimson: [166, 57, 69],
};

export function paintColors(
  palette: SoldierPalette,
  enemy = false,
): readonly [RGB | null, RGB | null] {
  if (enemy)
    return [
      [60, 63, 68],
      [122, 126, 132],
    ];
  return palette.map((color) => (color === 'olive' ? null : COLORS[color])) as [
    RGB | null,
    RGB | null,
  ];
}

/** Red and green mask channels select material. Blue is reserved for an accent. */
export function recolorPixels(
  data: Uint8ClampedArray,
  mask: Uint8ClampedArray,
  colors: ReturnType<typeof paintColors>,
  primaryShade = 1,
): void {
  const [primary, secondary] = colors;
  for (let i = 0; i < data.length; i += 4) {
    if (!data[i + 3]) continue;
    const a = primary ? mask[i]! / 255 : 0;
    const b = secondary ? mask[i + 1]! / 255 : 0;
    if (!a && !b) continue;
    const shade = (data[i]! * 0.21 + data[i + 1]! * 0.72 + data[i + 2]! * 0.07) / 100;
    const total = Math.max(1, a + b);
    for (let channel = 0; channel < 3; channel++) {
      data[i + channel] =
        (data[i + channel]! * (total - a - b) +
          Math.min(255, (primary?.[channel] ?? 0) * shade * primaryShade) * a +
          Math.min(255, (secondary?.[channel] ?? 0) * shade) * b) /
        total;
    }
  }
}

type Layer = HTMLImageElement | HTMLCanvasElement;

/** Assemble with the same paint and layer order in DOM portraits and on Phaser atlas pages. */
export function drawSoldierLayers(
  target: CanvasRenderingContext2D,
  x: number,
  y: number,
  layers: readonly { source: Layer; mask?: Layer; primaryShade?: number }[],
  colors: ReturnType<typeof paintColors>,
): void {
  let scratch: CanvasRenderingContext2D | null = null;
  for (const { source, mask, primaryShade } of layers) {
    if (!mask || (!colors[0] && !colors[1])) {
      target.drawImage(source, x, y);
      continue;
    }
    if (!scratch) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = LOADOUT_CANVAS;
      scratch = canvas.getContext('2d', { willReadFrequently: true });
    }
    if (!scratch) {
      target.drawImage(source, x, y);
      continue;
    }
    scratch.clearRect(0, 0, LOADOUT_CANVAS, LOADOUT_CANVAS);
    scratch.drawImage(mask, 0, 0);
    const weights = scratch.getImageData(0, 0, LOADOUT_CANVAS, LOADOUT_CANVAS);
    scratch.clearRect(0, 0, LOADOUT_CANVAS, LOADOUT_CANVAS);
    scratch.drawImage(source, 0, 0);
    const pixels = scratch.getImageData(0, 0, LOADOUT_CANVAS, LOADOUT_CANVAS);
    recolorPixels(pixels.data, weights.data, colors, primaryShade);
    scratch.putImageData(pixels, 0, 0);
    target.drawImage(scratch.canvas, x, y);
  }
}
