/**
 * The HQ overview ([D255], [D256]): the landing page is one military base seen from far above,
 * like the campaign map. Each area is its own map, laid side by side with roads between:
 *
 *    ┌──────────┐  ┌─────────────────┐  ┌──────────┐
 *    │  BASIC   │  │ MISSION COMMAND │  │  FIRING  │
 *    │ TRAINING │  └────── road ─────┘  │  RANGE   │
 *    │          │  ┌─────────────────┐  │          │
 *    │  (tall)  │  │     RECORDS     │  │  (tall)  │
 *    │          │  └────── road ─────┘  │          │
 *    │          │  ┌─────────────────┐  │          │
 *    │          │  │     R&D LAB     │  │          │
 *    └──────────┘  └─────────────────┘  └──────────┘
 *
 * Plain data, in world units. A map's slot is its exact size: the editor's documents
 * (`content/hq/`) must keep it for the outlines to line up.
 */
import { HQ_DOCS, type HqDocId } from './hq';
import { BT_H, BT_W } from './maps/basic-training';
import type { StringKey } from './strings';

export type HqAreaId = 'training' | HqDocId;

export interface HqRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface HqArea {
  id: HqAreaId;
  nameKey: StringKey;
  /** The label on the board: one short word. */
  shortKey: StringKey;
  infoKey: StringKey;
  goKey: StringKey;
  icon: string;
  /** Its map's slot on the board. */
  rect: HqRect;
  /** The map point the camera starts near (before the page reports where its camera is). */
  aim: { x: number; y: number };
  /** Query string of the page it opens (`dev` is kept). */
  query: Record<string, string>;
}

const docSize = (id: HqDocId) => {
  const d = HQ_DOCS[id];
  const cs = d.cellSize ?? 64;
  return d.extent ?? { width: d.ground[0]!.length * cs, height: d.ground.length * cs };
};

/** Road width between the maps. */
export const HQ_ROAD = 384;
const middleX = BT_W + HQ_ROAD;
const cmd = docSize('command');
const rec = docSize('records');
const lab = docSize('lab');
const rng = docSize('range');
const rangeX = middleX + Math.max(cmd.width, rec.width, lab.width) + HQ_ROAD;

export const HQ_BOARD = {
  w: rangeX + rng.width,
  h: Math.max(BT_H, rng.height, cmd.height + rec.height + lab.height + 2 * HQ_ROAD),
};

export const HQ_AREAS: readonly HqArea[] = [
  {
    id: 'training',
    nameKey: 'hq.area.training',
    shortKey: 'hq.area.training.short',
    infoKey: 'hq.area.training.info',
    goKey: 'hq.area.training.go',
    icon: '🪖',
    rect: { x: 0, y: 0, w: BT_W, h: BT_H },
    aim: { x: BT_W / 2, y: BT_H - 600 },
    query: { mission: 'basic-training', go: '1' },
  },
  {
    id: 'command',
    nameKey: 'hq.area.command',
    shortKey: 'hq.area.command.short',
    infoKey: 'hq.area.command.info',
    goKey: 'hq.area.command.go',
    icon: '🏛',
    rect: { x: middleX, y: 0, w: cmd.width, h: cmd.height },
    aim: { x: cmd.width / 2, y: cmd.height - 320 },
    query: { scene: 'hub', area: 'command' },
  },
  {
    id: 'records',
    nameKey: 'hq.area.records',
    shortKey: 'hq.area.records.short',
    infoKey: 'hq.area.records.info',
    goKey: 'hq.area.records.go',
    icon: '🎞',
    rect: { x: middleX, y: cmd.height + HQ_ROAD, w: rec.width, h: rec.height },
    aim: { x: rec.width / 2, y: rec.height - 380 },
    query: { scene: 'hub', area: 'records' },
  },
  {
    id: 'lab',
    nameKey: 'hq.area.lab',
    shortKey: 'hq.area.lab.short',
    infoKey: 'hq.area.lab.info',
    goKey: 'hq.area.lab.go',
    icon: '🧪',
    rect: {
      x: middleX,
      y: cmd.height + rec.height + 2 * HQ_ROAD,
      w: lab.width,
      h: lab.height,
    },
    aim: { x: lab.width / 2, y: lab.height - 380 },
    query: { scene: 'hub', area: 'lab' },
  },
  {
    id: 'range',
    nameKey: 'hq.area.range',
    shortKey: 'hq.area.range.short',
    infoKey: 'hq.area.range.info',
    goKey: 'hq.area.range.go',
    icon: '🎯',
    rect: { x: rangeX, y: 0, w: rng.width, h: rng.height },
    aim: { x: rng.width / 2, y: rng.height / 2 },
    query: { mission: 'hq-range', go: '1' },
  },
];

/** Roads between the areas, on the board (placeholder art). */
export const HQ_ROADS: readonly HqRect[] = [
  // Across the base between the middle buildings, reaching both side maps.
  { x: BT_W, y: cmd.height + 96, w: rangeX - BT_W, h: 192 },
  { x: BT_W, y: cmd.height + rec.height + HQ_ROAD + 96, w: rangeX - BT_W, h: 192 },
  // Down both sides of the middle column.
  { x: BT_W + 96, y: 0, w: 192, h: HQ_BOARD.h },
  { x: rangeX - 288, y: 0, w: 192, h: HQ_BOARD.h },
];

export const HQ_MISSION_ID = { range: 'hq-range' } as const;
