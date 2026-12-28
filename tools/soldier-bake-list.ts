/**
 * What the game wants from the 3d-to-2d tool's soldier kit, as the JSON it reads (its
 * docs/SOLDIER-KIT.md). Made from the same lists the game draws from, so they can't drift apart.
 */
import { BODIES, VEHICLES } from '../src/content/loadouts';
import {
  ACTION_SECONDS,
  DROP_SECONDS,
  KNEEL_SECONDS,
  SPRITE_PX_PER_METER,
} from '../src/content/soldier-art';
import {
  DROPPED_SHEET,
  FALL_FRAMES,
  FALL_IDS,
  FALL_SECONDS,
  deathSheet,
  piecesSheet,
} from '../src/content/soldier-deaths';
import { GUN_IDS, LOADOUT_ARMORS, WORN_IDS } from '../src/content/soldier-gear';
import {
  PACK_COLORS,
  PACK_FPS,
  PACK_MOVES,
  WEAR_SETS,
  WORN_SHEET,
  armsSets,
  armsSheet,
  packArms,
  wearSheet,
  wornSets,
  type PackMove,
} from '../src/content/soldier-pack';
import {
  RECOIL_FRAMES,
  ROLL_FRAMES,
  VEHICLE_LOOKS,
  vehicleSheet,
} from '../src/content/vehicle-pack';
import { STUMP } from '../src/render/soldier-pack/dismember';

const LOOPS: readonly PackMove[] = ['walk', 'jog', 'sprint', 'crawl'];
/** Legs that go under any upper body. */
const PINNED: readonly PackMove[] = ['walk', 'jog'];
/** Moves with the gun up. */
const AIMED: readonly PackMove[] = ['stand', 'fire', 'prone', 'proneFire'];

function move(id: PackMove) {
  const def: { clip?: string; action?: string } = PACK_MOVES[id];
  return {
    ...(def.clip ? { clip: def.clip } : { pose: id.startsWith('prone') ? 'prone' : 'standing' }),
    ...(def.action ? { action: def.action } : {}),
    ...(LOOPS.includes(id) ? { loop: true } : {}),
    ...(PINNED.includes(id) ? { pinned: true } : {}),
    ...(AIMED.includes(id) ? { aimed: true } : {}),
    ...(id === 'fallen' ? { lying: true } : {}),
  };
}

export function bakeList() {
  const each = <T, S>(list: readonly T[], make: (item: T) => [string, S]) =>
    Object.fromEntries(list.map(make));
  return {
    fps: PACK_FPS,
    colors: PACK_COLORS,
    expect: {
      pxPerMeter: SPRITE_PX_PER_METER,
      dropSeconds: DROP_SECONDS,
      kneelSeconds: KNEEL_SECONDS,
      actions: ACTION_SECONDS,
    },
    moves: each(Object.keys(PACK_MOVES) as PackMove[], (id) => [id, move(id)]),
    sheets: {
      ...each(LOADOUT_ARMORS, (armor) => [
        wearSheet(armor),
        { kind: 'wear', armor, layers: WEAR_SETS },
      ]),
      [WORN_SHEET]: { kind: 'worn', gear: each(WORN_IDS, (id) => [id, wornSets(id)]) },
      ...each(LOADOUT_ARMORS, (armor) => [
        deathSheet(armor),
        { kind: 'falls', armor, falls: FALL_IDS, seconds: FALL_SECONDS, frames: FALL_FRAMES },
      ]),
      ...each(LOADOUT_ARMORS, (armor) => [
        piecesSheet(armor),
        { kind: 'pieces', armor, stump: STUMP },
      ]),
      [DROPPED_SHEET]: { kind: 'dropped', guns: GUN_IDS },
      ...each(VEHICLES, ({ id, weapons }) => [
        vehicleSheet(id),
        {
          kind: 'vehicle',
          vehicle: id,
          bodies: BODIES.map((b) => b.id),
          weapons,
          rollFrames: ROLL_FRAMES,
          recoilFrames: RECOIL_FRAMES,
          ...VEHICLE_LOOKS[id],
        },
      ]),
      ...each(packArms(), ({ armor, gun }) => [
        armsSheet(armor, gun),
        { kind: 'arms', armor, gun, moves: armsSets(gun) },
      ]),
    },
  };
}
