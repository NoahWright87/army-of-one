/** Renders the frames of a baked soldier sheet (content/soldier-pack.ts) from the 3D soldier. */
import type { SoldierActionId } from '../../content/soldier-actions';
import { SHEET_FRAME_SIZES, type SoldierClipId } from '../../content/soldier-clips';
import { ARMOR_HELMET, LOADOUT_ARMORS, WORN_IDS, type GunId } from '../../content/soldier-gear';
import {
  PACK_MOVES,
  WEAR_SETS,
  WORN_SHEET,
  armsSets,
  armsSheet,
  moveFrames,
  packArms,
  wearSheet,
  wornSets,
  type PackArmor,
  type PackMove,
} from '../../content/soldier-pack';
import { actionSeconds } from '../../content/soldier-actions';
import { SOLDIER_POSES, type SoldierLayer } from '../../content/soldier-poses';
import { Mesh, type Group, type Material } from 'three';
import { BODIES, VEHICLES, type VehicleDef } from '../../content/loadouts';
import {
  RECOIL_FRAMES,
  ROLL_FRAMES,
  gunSet,
  hullSet,
  vehicleSheet,
  wreckSet,
} from '../../content/vehicle-pack';
import { buildHull, buildMount, buildWreck } from '../../render/soldier3d/vehicles';
import type { SoldierRig } from '../../render/soldier3d/rig';
import type { SoldierSpriteRenderer } from '../../render/soldier3d/sprite-renderer';
import type { RawFrame } from '../../render/soldier-pack/encode';

/** Every sheet there is to bake. */
export function sheetIds(): string[] {
  return [
    ...LOADOUT_ARMORS.map(wearSheet),
    WORN_SHEET,
    ...VEHICLES.map((v) => vehicleSheet(v.id)),
    ...packArms().map(({ armor, gun }) => armsSheet(armor, gun)),
  ];
}

export function bakeSheet(rig: SoldierRig, sprites: SoldierSpriteRenderer, id: string): RawFrame[] {
  const bake = (name: string, move: PackMove, layer: SoldierLayer | 'worn'): RawFrame[] =>
    bakeMove(rig, sprites, name, move, layer);
  const arms = packArms().find(({ armor, gun }) => armsSheet(armor, gun) === id);
  if (arms) {
    dress(rig, arms.armor, arms.gun);
    return armsSets(arms.gun).flatMap((move) => bake('weapon', move, 'weapon'));
  }
  if (id === WORN_SHEET) {
    dress(rig, 'medium', 'rifle');
    return WORN_IDS.flatMap((worn) => {
      rig.setWorn([worn]);
      return wornSets(worn).flatMap((move) => bake(worn, move, 'worn'));
    });
  }
  const vehicle = VEHICLES.find((v) => vehicleSheet(v.id) === id);
  if (vehicle) return bakeVehicle(sprites, vehicle);
  const armor = LOADOUT_ARMORS.find((a) => wearSheet(a) === id);
  if (!armor) throw new Error(`No sheet "${id}"`);
  dress(rig, armor, 'rifle');
  return (Object.entries(WEAR_SETS) as [SoldierLayer, readonly PackMove[]][]).flatMap(
    ([layer, moves]) => moves.flatMap((move) => bake(layer, move, layer)),
  );
}

function bakeVehicle(sprites: SoldierSpriteRenderer, { id, weapons }: VehicleDef): RawFrame[] {
  const frame = { canvas: 384, pivot: [0, 0] as const };
  const shoot = (set: string, thing: Group): RawFrame => {
    const { bare, mask } = sprites.thing(frame, thing);
    const cut = trim(bare, mask);
    if (!cut) throw new Error(`${set} does not fit the picture`);
    thing.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      o.geometry.dispose();
      (o.material as Material).dispose();
    });
    return { set, ...cut };
  };
  const frames = (count: number, make: (part: number) => RawFrame): RawFrame[] =>
    Array.from({ length: count }, (_, i) => make(i));
  return [
    ...BODIES.flatMap(({ id: body }) => [
      ...frames(ROLL_FRAMES, (i) =>
        shoot(
          hullSet(body),
          buildHull({ vehicle: id, weapon: weapons[0]!, body }, i / ROLL_FRAMES),
        ),
      ),
      ...weapons.map((weapon) =>
        shoot(wreckSet(body, weapon), buildWreck({ vehicle: id, weapon, body })),
      ),
    ]),
    ...weapons.flatMap((weapon) =>
      frames(RECOIL_FRAMES, (i) => {
        // Back at once, then slowly home; the last picture is the gun at rest.
        const recoil = 1 - i / (RECOIL_FRAMES - 1);
        return shoot(gunSet(weapon), buildMount(id, weapon, recoil));
      }),
    ),
  ];
}

function dress(rig: SoldierRig, armor: PackArmor, gun: GunId): void {
  rig.setArmor(armor);
  rig.setHelmet(ARMOR_HELMET[armor]!);
  rig.setGun(gun);
}

function bakeMove(
  rig: SoldierRig,
  sprites: SoldierSpriteRenderer,
  name: string,
  move: PackMove,
  layer: SoldierLayer | 'worn',
): RawFrame[] {
  const def: { clip?: SoldierClipId; action?: SoldierActionId } = PACK_MOVES[move];
  const count = moveFrames(move, (id) => rig.clipSeconds(id));
  const loops = move === 'walk' || move === 'jog' || move === 'sprint' || move === 'crawl';
  const long = move === 'drop' || move === 'crawl' || move.startsWith('prone') || move === 'fallen';
  const smallest = long ? 256 : 128;
  return Array.from({ length: count }, (_, i) => {
    const part = i / (loops ? count : Math.max(1, count - 1));
    const action = def.action && { id: def.action, at: part * actionSeconds(def.action) };
    if (move === 'fallen') {
      rig.applyClip(def.clip!, Infinity, false);
      rig.layOut();
    } else if (def.clip) {
      const pinned = move === 'walk' || move === 'jog';
      rig.applyClip(def.clip, part * rig.clipSeconds(def.clip), true, action, pinned);
    } else rig.apply(SOLDIER_POSES[move.startsWith('prone') ? 'prone' : 'standing'], action);
    // The smallest picture he fits in; big ones are slow to make.
    for (const canvas of SHEET_FRAME_SIZES) {
      if (canvas < smallest) continue;
      const frame = { canvas, pivot: [0, 0] as const };
      const { bare, mask } =
        layer === 'worn' ? sprites.worn(frame) : sprites.layer(frame, layer, move !== 'fallen');
      const cut = trim(bare, mask);
      if (!cut) continue;
      rig.standUpright();
      return { set: `${name}.${move}`, ...cut };
    }
    throw new Error(`${name}.${move} does not fit any picture`);
  });
}

/** The part of a picture that has anything in it; null if it may go on past the edge. */
function trim(bare: ImageData, mask: ImageData): Omit<RawFrame, 'set'> | null {
  const size = bare.width;
  let [x0, y0, x1, y1] = [size, size, 0, 0];
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      if (bare.data[(y * size + x) * 4 + 3]! < 16) continue;
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x + 1);
      y1 = Math.max(y1, y + 1);
    }
  if (x1 <= x0) [x0, y0, x1, y1] = [size / 2, size / 2, size / 2 + 1, size / 2 + 1];
  if (x0 === 0 || y0 === 0 || x1 === size || y1 === size) return null;
  const [w, h] = [x1 - x0, y1 - y0];
  const cut = ({ data }: ImageData): Uint8Array => {
    const out = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++)
      out.set(data.subarray(((y0 + y) * size + x0) * 4, ((y0 + y) * size + x1) * 4), y * w * 4);
    return out;
  };
  return { x: x0 - size / 2, y: y0 - size / 2, w, h, bare: cut(bare), mask: cut(mask) };
}
