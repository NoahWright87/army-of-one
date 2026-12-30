/**
 * The HQ overview ([D255], [D256], [D257]): the landing page is one military base seen from far
 * above, like the campaign map. Each area is its own map and they sit edge to edge; the roads
 * are part of the maps, so they run on from one to the next:
 *
 *    ┌──────────┬─────────────────┬──────────┐
 *    │  BASIC   │ MISSION COMMAND │  FIRING  │
 *    │ TRAINING ├─────────────────┤  RANGE   │
 *    │          │     RECORDS     │          │
 *    │  (tall)  ├─────────────────┤          │
 *    │          │     R&D LAB     │          │
 *    │          ├─────────────────┴──────────┤
 *    │          │       VEHICLE RANGE        │
 *    └──────────┴────────────────────────────┘
 *
 * Plain data, in world units. A map's slot is its exact size: the editor's documents
 * (`content/hq/`) must keep it for the outlines to line up.
 */
import { HQ_DOCS, type HqDocId } from './hq';
import { BT_H, BT_W } from './maps/basic-training';
import { BLOCK_TUNING, HQ_WALK } from './tuning';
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
  /**
   * Is `rect` the picture of the very map it opens? If not, the page fades in instead of lining up
   * with the board. (Training: the board still shows the old course, [D305]; the new one is a long
   * strip that doesn't fit its slot.)
   */
  pictured: boolean;
}

const docSize = (id: HqDocId) => {
  const d = HQ_DOCS[id];
  const cs = d.cellSize ?? 64;
  return d.extent ?? { width: d.ground[0]!.length * cs, height: d.ground.length * cs };
};

const middleX = BT_W;
const cmd = docSize('command');
const rec = docSize('records');
const lab = docSize('lab');
const rng = docSize('range');
const veh = docSize('vehicles');
const middleW = Math.max(cmd.width, rec.width, lab.width);
const rangeX = middleX + middleW;
const middleH = cmd.height + rec.height + lab.height;

export const HQ_BOARD = {
  w: Math.max(rangeX + rng.width, middleX + veh.width),
  h: Math.max(BT_H, Math.max(middleH, rng.height) + veh.height),
};

const area = (
  id: HqAreaId,
  short: string,
  icon: string,
  rect: HqRect,
  aim: { x: number; y: number },
  query: Record<string, string>,
  pictured = true,
): HqArea => ({
  id,
  nameKey: `hq.area.${id}` as StringKey,
  shortKey: `hq.area.${short}.short` as StringKey,
  infoKey: `hq.area.${id}.info` as StringKey,
  goKey: `hq.area.${id}.go` as StringKey,
  icon,
  rect,
  aim,
  query,
  pictured,
});

export const HQ_AREAS: readonly HqArea[] = [
  area(
    'training',
    'training',
    '🪖',
    { x: 0, y: 0, w: BT_W, h: BT_H },
    { x: BT_W / 2, y: BT_H - 600 },
    { mission: 'boot-camp', go: '1' },
    false,
  ),
  area(
    'command',
    'command',
    '🏛',
    { x: middleX, y: 0, ...wh(cmd) },
    { x: cmd.width / 2, y: cmd.height - 420 },
    { scene: 'hub', area: 'command' },
  ),
  area(
    'records',
    'records',
    '🎞',
    { x: middleX, y: cmd.height, ...wh(rec) },
    { x: rec.width / 2, y: rec.height - 400 },
    { scene: 'hub', area: 'records' },
  ),
  area(
    'lab',
    'lab',
    '🧪',
    { x: middleX, y: cmd.height + rec.height, ...wh(lab) },
    { x: lab.width / 2, y: lab.height - 400 },
    { scene: 'hub', area: 'lab' },
  ),
  area(
    'range',
    'range',
    '🎯',
    { x: rangeX, y: 0, ...wh(rng) },
    { x: rng.width / 2, y: rng.height / 2 },
    { mission: 'hq-range', go: '1' },
  ),
  area(
    'vehicles',
    'vehicles',
    '🛻',
    { x: middleX, y: Math.max(middleH, rng.height), ...wh(veh) },
    { x: veh.width / 2, y: veh.height - 400 },
    { mission: 'hq-vehicles', go: '1' },
  ),
];

function wh(d: { width: number; height: number }): { w: number; h: number } {
  return { w: d.width, h: d.height };
}

/** The ranges are missions (spawn screen, every class free); the rest are walk-around areas. */
export const HQ_MISSION_ID = { range: 'hq-range', vehicles: 'hq-vehicles' } as const;

/**
 * [D257] Walking off a map through an entrance (`at`, cells in `from`'s map): the area on the
 * other side, and the spot on the board where you cross. Null: nothing over there.
 */
export function hqWalkTarget(
  from: HqArea,
  at: readonly [number, number],
): { area: HqArea; board: { x: number; y: number } } | null {
  const cs = BLOCK_TUNING.cellSize;
  const x = from.rect.x + at[0] * cs;
  const y = from.rect.y + at[1] * cs;
  // Step just over the nearest edge.
  const r = from.rect;
  const d = [
    { dx: 0, dy: -1, dist: y - r.y },
    { dx: 0, dy: 1, dist: r.y + r.h - y },
    { dx: -1, dy: 0, dist: x - r.x },
    { dx: 1, dy: 0, dist: r.x + r.w - x },
  ].reduce((m, c) => (c.dist < m.dist ? c : m));
  const px = x + d.dx * 32;
  const py = y + d.dy * 32;
  const to = HQ_AREAS.find(
    (a) =>
      a !== from &&
      px >= a.rect.x &&
      py >= a.rect.y &&
      px < a.rect.x + a.rect.w &&
      py < a.rect.y + a.rect.h,
  );
  return to ? { area: to, board: { x, y } } : null;
}

/**
 * [D257] Where you come in on `to`'s map after crossing at `board`: its entrance nearest the
 * crossing, a step inside (world units on `to`'s map). Null: `to` has no entrances.
 */
export function hqArrival(
  to: HqArea,
  board: { x: number; y: number },
): { x: number; y: number } | null {
  if (!(to.id in HQ_DOCS)) return null;
  const doc = HQ_DOCS[to.id as HqDocId];
  const cs = doc.cellSize ?? BLOCK_TUNING.cellSize;
  const local = { x: board.x - to.rect.x, y: board.y - to.rect.y };
  const ents = doc.items.flatMap((i) => (i.kind === 'entrance' ? [i.at] : []));
  if (!ents.length) return null;
  const [ex, ey] = ents.reduce((best, e) =>
    Math.hypot(e[0] * cs - local.x, e[1] * cs - local.y) <
    Math.hypot(best[0] * cs - local.x, best[1] * cs - local.y)
      ? e
      : best,
  );
  const step = HQ_WALK.arriveInset;
  const w = to.rect.w;
  const h = to.rect.h;
  const x = ex * cs;
  const y = ey * cs;
  // Inward from whichever edge the entrance sits on.
  const edge = [
    { dist: y, dx: 0, dy: 1 },
    { dist: h - y, dx: 0, dy: -1 },
    { dist: x, dx: 1, dy: 0 },
    { dist: w - x, dx: -1, dy: 0 },
  ].reduce((m, c) => (c.dist < m.dist ? c : m));
  return {
    x: Math.min(w - step, Math.max(step, x + edge.dx * step)),
    y: Math.min(h - step, Math.max(step, y + edge.dy * step)),
  };
}
