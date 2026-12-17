/**
 * The HQ overview ([D210]): the landing page is a board of the base's real maps, seen from far
 * above like the campaign map. Areas are parts of it you click, read about and zoom into; the
 * zoom lands on the area's own map, as a campaign level's does.
 *
 * Plain data, in world units. Each map sits on the board at `at`; an area is a rect of the board.
 */
import { BT_H, BT_W } from './maps/basic-training';
import { HUB_H, HUB_W } from './hub';
import type { StringKey } from './strings';

export type HqAreaId = 'training' | 'range' | 'command' | 'workshop';
/** Which real map an area opens (null: a page with no map). */
export type HqMapId = 'training' | 'hub';

export interface HqRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface HqArea {
  id: HqAreaId;
  nameKey: StringKey;
  infoKey: StringKey;
  goKey: StringKey;
  icon: string;
  /** Where it is on the board. */
  rect: HqRect;
  /** The map it lands on, and the map point the camera starts near (before the page reports it). */
  map: HqMapId | null;
  aim?: { x: number; y: number };
  /** Query string of the page it opens (`dev` is kept). */
  query: Record<string, string>;
}

/** Where each map lies on the board. */
export const HQ_MAPS: Record<HqMapId, { x: number; y: number; w: number; h: number }> = {
  training: { x: 0, y: 0, w: BT_W, h: BT_H },
  hub: { x: BT_W + 600, y: 1400, w: HUB_W, h: HUB_H },
};

const hub = HQ_MAPS.hub;
/** The hub map's split between the indoor HQ (top) and the range (below). */
const RANGE_TOP = 1160;

export const HQ_BOARD = { w: hub.x + hub.w, h: BT_H };

export const HQ_AREAS: readonly HqArea[] = [
  {
    id: 'training',
    nameKey: 'hq.area.training',
    infoKey: 'hq.area.training.info',
    goKey: 'hq.area.training.go',
    icon: '🪖',
    rect: { ...HQ_MAPS.training },
    map: 'training',
    aim: { x: BT_W / 2, y: BT_H - 600 },
    query: { mission: 'basic-training', go: '1' },
  },
  {
    id: 'command',
    nameKey: 'hq.area.command',
    infoKey: 'hq.area.command.info',
    goKey: 'hq.area.command.go',
    icon: '🏛',
    rect: { x: hub.x, y: hub.y, w: hub.w, h: RANGE_TOP },
    map: 'hub',
    aim: { x: 1200, y: 640 },
    query: { scene: 'hub' },
  },
  {
    id: 'range',
    nameKey: 'hq.area.range',
    infoKey: 'hq.area.range.info',
    goKey: 'hq.area.range.go',
    icon: '🎯',
    rect: { x: hub.x, y: hub.y + RANGE_TOP, w: hub.w, h: hub.h - RANGE_TOP },
    map: 'hub',
    aim: { x: 1200, y: 1270 },
    query: { scene: 'hub', area: 'range' },
  },
  {
    id: 'workshop',
    nameKey: 'hq.area.workshop',
    infoKey: 'hq.area.workshop.info',
    goKey: 'hq.area.workshop.go',
    icon: '🛠',
    rect: { x: hub.x + 400, y: hub.y + hub.h + 500, w: 1600, h: 1100 },
    map: null,
    query: { scene: 'editor' },
  },
];

export const HQ_CAMERA = {
  zoomMs: 900, // TUNE: flight into a page with no map (the workshop)
};
