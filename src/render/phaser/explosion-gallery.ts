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
  width: 850,
  height: 280,
  walls: borderWalls(850, 280),
};

/** Repeatable examples of wounds and explosive deaths through the battle renderer. */
export function casualtyGalleryView(tick: number): WorldView {
  const view = explosionGalleryView(0);
  view.tick = tick;
  const cycle = tick - (tick % 180);
  const phase = tick - cycle;
  const death = cycle + 32;
  const strayBlast = cycle + STRAY_BLAST_TICK;
  view.soldiers = [0, 1, 2, 3].map((column): SoldierView => ({
    kind: 'soldier',
    id: 'unit-' + column,
    ordinal: column + 1,
    x: casualtyX(column),
    y: CASUALTY_Y,
    facing: 0,
    hp: column === 0 || phase < 32 ? 70 : 0,
    maxHp: 100,
    alive: column === 0 || phase < 32,
    leadIn: false,
    role: 'enemy',
    roleId: 'rifleman',
    ...(column > 0 && phase >= 32
      ? { deathTick: death, deathDirection: column === 1 ? 1.2 : -1.2 }
      : {}),
    ...(column === 2 && phase >= 32
      ? { blastRemains: { tick: death, direction: -1.2, force: 75, severity: 1 } }
      : {}),
    ...(column === 3 && tick >= strayBlast
      ? { blastRemains: { tick: strayBlast, direction: -0.18, force: 500, severity: 3 } }
      : {}),
  }));
  if (phase === 10 || phase === 80) {
    const damage = phase === 10 ? 18 : 75;
    view.events.push(
      {
        kind: 'shotFired',
        tick,
        by: 'demo',
        fromX: 53,
        fromY: CASUALTY_Y,
        hitX: casualtyX(0),
        hitY: CASUALTY_Y,
        angle: 0,
        weapon: 'rifle',
      },
      {
        kind: 'damaged',
        tick,
        target: 'unit-0',
        amount: damage,
        wound: { x: casualtyX(0), y: CASUALTY_Y, angle: 0, force: damage, blast: false },
      },
    );
  }
  if (tick === strayBlast) {
    view.events.push({
      kind: 'grenadeExploded',
      tick,
      id: `stray-blast-${cycle}`,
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
  'Light and heavy wounds',
  'Fall',
  'Blast throw',
  'Heavy blast',
].map((text, column) => ({ x: casualtyX(column), y: CASUALTY_Y + 72, text }));
