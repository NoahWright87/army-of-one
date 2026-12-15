/** Developer-only comparison page: ?scene=gallery&infantry=1. */
import { INFANTRY_ROLES } from '../../../content/miniatures';
import { TICKS_PER_SECOND, type Tick } from '../../../sim/core/time';
import { borderWalls, type MapDef } from '../../../sim/world/map';
import type { SoldierView, WorldView } from '../../../sim/view';
import { GALLERY_LIVE_ID, type Caption } from './gallery-fixture';

const columnSpacing = 160;
const mapWidth = INFANTRY_ROLES.length * columnSpacing + 30;

export const INFANTRY_GALLERY_MAP: MapDef = {
  id: 'infantry-gallery',
  nameKey: 'map.gallery.name',
  width: mapWidth,
  height: 650,
  water: [],
  walls: borderWalls(mapWidth, 650),
  spawnPoints: [],
};

const STATES = ['live', 'echo', 'enemy', 'fallen'] as const;
const xAt = (column: number) => 95 + column * columnSpacing;
const yAt = (row: number) => 125 + row * 135;

export const INFANTRY_CAPTIONS: Caption[] = STATES.flatMap((state, row) =>
  INFANTRY_ROLES.map((role, column) => ({
    x: xAt(column),
    y: yAt(row) + 55,
    text: `${role}: ${state}`,
  })),
);

export function infantryGalleryView(tick: Tick): WorldView {
  const soldiers: SoldierView[] = [];
  const facing = (tick / TICKS_PER_SECOND) * 0.45;
  for (const [row, state] of STATES.entries()) {
    for (const [column, roleId] of INFANTRY_ROLES.entries()) {
      const fallen = state === 'fallen';
      soldiers.push({
        kind: 'soldier',
        id: row === 0 && column === 0 ? GALLERY_LIVE_ID : `infantry-${roleId}-${state}`,
        ordinal: row * INFANTRY_ROLES.length + column + 1,
        roleId,
        x: xAt(column),
        y: yAt(row),
        facing,
        hp: fallen ? 0 : 100,
        maxHp: 100,
        alive: !fallen,
        role: fallen ? 'echo' : state,
        leadIn: false,
        ...(fallen ? { deathDirection: Math.PI / 2 } : {}),
      });
    }
  }
  return {
    tick,
    soldiers,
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
    events: [],
    missionComplete: null,
  };
}
