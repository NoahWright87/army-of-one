import type { Tick } from '../../../sim/core/time';
import { borderWalls, type MapDef } from '../../../sim/world/map';
import type { SoldierView, WorldView } from '../../../sim/view';
import type { SoldierLoadoutArt } from '../../../content/loadout-art';
import { GALLERY_LIVE_ID, type Caption } from './gallery-fixture';

const WIDTH = 385;
const HEIGHT = 475;

export const LOADOUT_GALLERY_MAP: MapDef = {
  id: 'loadout-art-gallery',
  nameKey: 'map.gallery.name',
  width: WIDTH,
  height: HEIGHT,
  water: [],
  walls: borderWalls(WIDTH, HEIGHT),
  spawnPoints: [],
};

const pilots = [
  ['Light / Cycling', 'light', 'semi_auto_rifle', 'live'],
  ['Light / Drum', 'light', 'drum_smg', 'echo'],
  ['Light / Assault', 'light', 'assault_rifle', 'enemy'],
  ['Rifle / Medkit', 'medium', 'semi_auto_rifle', 'live'],
  ['Medium / Drum', 'medium', 'drum_smg', 'echo'],
  ['Medium / Assault', 'medium', 'assault_rifle', 'enemy'],
  ['Heavy / Rifle', 'heavy', 'semi_auto_rifle', 'live'],
  ['Heavy / Drum', 'heavy', 'drum_smg', 'echo'],
  ['Heavy / Assault', 'heavy', 'assault_rifle', 'enemy'],
  ['Ghillie', 'ghillie', 'semi_auto_rifle', 'live'],
  ['Shield', 'heavy', 'shield', 'echo'],
  ['Missing art', 'medium', 'pending', 'enemy'],
] as const;

const xAt = (index: number) => 68 + (index % 3) * 123;
const yAt = (index: number) => 88 + Math.floor(index / 3) * 100;

export const LOADOUT_CAPTIONS: Caption[] = pilots.map(([text], index) => ({
  text,
  x: xAt(index),
  y: yAt(index) + 29,
}));

export function loadoutGalleryView(tick: Tick): WorldView {
  // Swap the first figure while it turns. The other figures show the full 3×3 matrix.
  const riflemanArt: SoldierLoadoutArt = {
    armor: 'light',
    weapon: pilots[Math.floor(tick / 180) % 3]![2],
  };
  const soldiers: SoldierView[] = pilots.map(([, armor, weapon, role], index) => ({
    kind: 'soldier',
    id: index === 0 ? GALLERY_LIVE_ID : `loadout-${index}`,
    ordinal: index + 1,
    role,
    roleId: 'rifleman',
    x: xAt(index),
    y: yAt(index),
    facing: tick / 110,
    hp: 100,
    maxHp: 100,
    alive: true,
    leadIn: false,
    loadoutArt:
      index === 0
        ? riflemanArt
        : { armor, weapon, ...(index === 3 ? { accessory: 'medkit' } : {}) },
  }));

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
