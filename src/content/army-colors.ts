/**
 * Army colors: three paint slots, applied to a finished sprite with its mask. The mask says how
 * much of each pixel belongs to a slot (red primary, green secondary, blue tertiary); the sprite's
 * own brightness there keeps the highlights and shadows.
 */
export const PAINT_SLOTS = ['primary', 'secondary', 'tertiary'] as const;
export type PaintSlot = (typeof PAINT_SLOTS)[number];
export type ArmyColors = Record<PaintSlot, number>;

/** Brightness (0–255) of fully lit paint in a sprite. There, the army color shows as picked. */
export const PAINT_WHITE = 100;

export const ARMY_PRESETS = {
  olive: { primary: 0x6b7a44, secondary: 0xb8a672, tertiary: 0xd9b13b },
  grey: { primary: 0x6a727c, secondary: 0x4a5058, tertiary: 0xb9bfc6 },
  navy: { primary: 0x416499, secondary: 0xc9ccd2, tertiary: 0xe0b23c },
  crimson: { primary: 0xa63945, secondary: 0x3b3a40, tertiary: 0xf0e6d2 },
  desert: { primary: 0xc2a06b, secondary: 0x6f5a3a, tertiary: 0xb5482f },
  arctic: { primary: 0xd9dee2, secondary: 0x8595a3, tertiary: 0xd9482b },
} as const satisfies Record<string, ArmyColors>;
export type ArmyPresetId = keyof typeof ARMY_PRESETS;
export const ARMY_PRESET_IDS = Object.keys(ARMY_PRESETS) as ArmyPresetId[];

const channels = (hex: number): [number, number, number] => [
  (hex >> 16) & 255,
  (hex >> 8) & 255,
  hex & 255,
];

/** Paint `sprite` (RGBA, changed in place) through `mask` (same size). */
export function paintArmy(
  sprite: Uint8ClampedArray,
  mask: Uint8ClampedArray,
  colors: ArmyColors,
): void {
  const slots = PAINT_SLOTS.map((slot) => channels(colors[slot]));
  for (let i = 0; i < sprite.length; i += 4) {
    const covered = mask[i]! + mask[i + 1]! + mask[i + 2]!;
    if (!covered || !sprite[i + 3]) continue;
    const light = (sprite[i]! * 0.21 + sprite[i + 1]! * 0.72 + sprite[i + 2]! * 0.07) / PAINT_WHITE;
    const keep = Math.max(0, 255 - covered);
    const total = Math.max(255, covered);
    for (let c = 0; c < 3; c++) {
      let sum = sprite[i + c]! * keep;
      for (let s = 0; s < 3; s++) sum += Math.min(255, slots[s]![c]! * light) * mask[i + s]!;
      sprite[i + c] = sum / total;
    }
  }
}
