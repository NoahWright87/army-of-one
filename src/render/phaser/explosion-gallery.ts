/** Real renderer / pooled native animation review: ?scene=gallery&explosions=1. */
import { explosionVariation, type ExplosionSize } from '../../content/explosions';
import type { SimEvent } from '../../sim/events';
import { borderWalls, type MapDef } from '../../sim/world/map';
import type { SoldierView, WorldView } from '../../sim/view';

export const EXPLOSION_GALLERY_MAP: MapDef = {
  id: 'explosion-gallery',
  nameKey: 'map.gallery.name',
  width: 1100,
  height: 760,
  walls: borderWalls(1100, 760),
  water: [],
  spawnPoints: [],
};

function idForRow(size: ExplosionSize, row: number, tick: number): string {
  for (let i = 0; i < 10; i++) {
    const id = `review-${size}-${row}-${i}`;
    if (explosionVariation(id, tick, size) === row) return id;
  }
  throw new Error('No matching explosion review variation');
}

export function explosionGalleryView(tick: number): WorldView {
  const events: SimEvent[] = [];
  for (let row = 0; row < 3; row++) {
    if (tick % 90 !== 1 + row * 18) continue;
    const y = 135 + row * 235;
    events.push({
      kind: 'grenadeExploded',
      tick,
      id: idForRow('small', row, tick),
      by: 'review',
      x: 285,
      y,
      radius: row === 1 ? 80 : 70,
      fragments: [],
      ...(row === 1 ? { mortar: true as const } : {}),
    });
    events.push({
      kind: 'mineDetonated',
      tick,
      id: idForRow('large', row, tick),
      x: 815,
      y,
      radius: 100,
    });
  }
  return {
    tick,
    soldiers: [],
    turrets: [],
    mines: [],
    vehicles: [],
    gates: [],
    levers: [],
    bridges: [],
    objectives: [],
    capturePoints: [],
    grenades: [],
    rockets: [],
    coverDestroyed: [],
    coverArcs: [],
    events,
    missionComplete: null,
  };
}

export const EXPLOSION_CAPTIONS = (['small', 'large'] as const).flatMap((size, column) =>
  [0, 1, 2].map((row) => ({
    x: 285 + column * 530,
    y: 235 + row * 235,
    text: `${size} · variation ${row + 1} · 8 frames`,
  })),
);

const STRAY_BLAST_TICK = 120;
const casualtyX = (column: number) => 115 + column * 155;
const CASUALTY_Y = 122;

export const CASUALTY_GALLERY_MAP: MapDef = {
  ...EXPLOSION_GALLERY_MAP,
  id: 'casualty-gallery',
  width: 720,
  height: 280,
  walls: borderWalls(720, 280),
};

/** Review infantry wounds and both fallen variants through the normal effect and sprite pools. */
export function casualtyGalleryView(tick: number): WorldView {
  const view = explosionGalleryView(0);
  view.tick = tick;
  view.soldiers = [0, 1, 2, 3].map((column): SoldierView => ({
    kind: 'soldier',
    id: 'unit-' + column,
    ordinal: column + 1,
    x: casualtyX(column),
    y: CASUALTY_Y,
    facing: 0,
    hp: column === 0 ? 70 : 0,
    maxHp: 100,
    alive: column === 0,
    leadIn: false,
    role: 'enemy',
    roleId: 'rifleman',
    ...(column > 0 ? { deathTick: 0, deathDirection: 0 } : {}),
    ...(column === 2 ? { blastRemains: { tick: 0, direction: 0 } } : {}),
    ...(column === 3 && tick >= STRAY_BLAST_TICK
      ? { blastRemains: { tick: STRAY_BLAST_TICK, direction: 0.6 } }
      : {}),
  }));
  if (tick % 90 === 10) view.events.push({ kind: 'damaged', tick, target: 'unit-0', amount: 10 });
  if (tick === STRAY_BLAST_TICK) {
    view.events.push({
      kind: 'grenadeExploded',
      tick,
      id: 'stray-blast',
      by: 'demo',
      x: casualtyX(3) + 16,
      y: CASUALTY_Y,
      radius: 64,
      fragments: [],
      crater: true,
    });
  }
  return view;
}

export const CASUALTY_CAPTIONS = [
  'Infantry hit',
  'Fallen soldier',
  'Blast fatality',
  'Stray blast after death',
].map((text, column) => ({ x: casualtyX(column), y: CASUALTY_Y + 72, text }));
