/**
 * The HQ overview ([D210]): the landing page is a map of the base, split into areas you click,
 * read about and zoom into, like campaign levels. Each area opens its own page.
 *
 * Plain data. Rects are in overview units (the board is HQ_BOARD wide and tall, scaled to fit).
 */
import type { StringKey } from './strings';

export type HqAreaId = 'training' | 'range' | 'command' | 'workshop';

export interface HqArea {
  id: HqAreaId;
  nameKey: StringKey;
  infoKey: StringKey;
  goKey: StringKey;
  icon: string;
  /** Where it sits on the overview board. */
  rect: { x: number; y: number; w: number; h: number };
  /** Ground colour of the area (placeholder art). */
  color: string;
  /** Query string of the page it opens (`dev` is kept). */
  query: Record<string, string>;
}

export const HQ_BOARD = { w: 1000, h: 640 };

export const HQ_AREAS: readonly HqArea[] = [
  {
    id: 'command',
    nameKey: 'hq.area.command',
    infoKey: 'hq.area.command.info',
    goKey: 'hq.area.command.go',
    icon: '🏛',
    rect: { x: 380, y: 70, w: 260, h: 200 },
    color: '#5b5f63',
    query: { scene: 'hub' },
  },
  {
    id: 'range',
    nameKey: 'hq.area.range',
    infoKey: 'hq.area.range.info',
    goKey: 'hq.area.range.go',
    icon: '🎯',
    rect: { x: 360, y: 330, w: 300, h: 250 },
    color: '#7a6a45',
    query: { scene: 'hub', area: 'range' },
  },
  {
    id: 'training',
    nameKey: 'hq.area.training',
    infoKey: 'hq.area.training.info',
    goKey: 'hq.area.training.go',
    icon: '🪖',
    rect: { x: 60, y: 150, w: 240, h: 380 },
    color: '#4f6b3c',
    query: { mission: 'basic-training', go: '1' },
  },
  {
    id: 'workshop',
    nameKey: 'hq.area.workshop',
    infoKey: 'hq.area.workshop.info',
    goKey: 'hq.area.workshop.go',
    icon: '🛠',
    rect: { x: 720, y: 200, w: 220, h: 200 },
    color: '#4c5a6e',
    query: { scene: 'editor' },
  },
];

/** Overview zoom timings. */
export const HQ_CAMERA = {
  zoomMs: 900, // TUNE: flight into / out of an area
  fadeMs: 250, // TUNE: last part of the flight fades to the page colour
};
