/** Renders the frames of a baked soldier sheet (content/soldier-pack.ts) from the 3D soldier. */
import type { SoldierActionId } from '../../content/soldier-actions';
import { SHEET_FRAME_SIZES, type SoldierClipId } from '../../content/soldier-clips';
import { ARMOR_HELMET } from '../../content/soldier-gear';
import {
  PACK_MOVES,
  WEAR_SETS,
  armsSets,
  armsSheet,
  moveFrames,
  packLooks,
  wearSheet,
  type PackArmor,
  type PackMove,
  type SoldierLook,
} from '../../content/soldier-pack';
import { actionSeconds } from '../../content/soldier-actions';
import { SOLDIER_POSES, type SoldierLayer } from '../../content/soldier-poses';
import type { SoldierRig } from '../../render/soldier3d/rig';
import type { SoldierSpriteRenderer } from '../../render/soldier3d/sprite-renderer';
import type { RawFrame } from '../../render/soldier-pack/encode';

/** Every sheet there is to bake. */
export function sheetIds(): string[] {
  const looks = packLooks();
  return [...new Set(looks.map((l) => wearSheet(l.armor))), ...looks.map(armsSheet)];
}

export function bakeSheet(rig: SoldierRig, sprites: SoldierSpriteRenderer, id: string): RawFrame[] {
  const look = packLooks().find((l) => armsSheet(l) === id);
  if (look) {
    dress(rig, look);
    return armsSets(look.gun).flatMap((move) => bakeMove(rig, sprites, 'weapon', move));
  }
  const armor = packLooks().find((l) => wearSheet(l.armor) === id)?.armor;
  if (!armor) throw new Error(`No sheet "${id}"`);
  dress(rig, { armor, gun: 'rifle' });
  return (Object.entries(WEAR_SETS) as [SoldierLayer, readonly PackMove[]][]).flatMap(
    ([layer, moves]) => moves.flatMap((move) => bakeMove(rig, sprites, layer, move)),
  );
}

function dress(rig: SoldierRig, { armor, gun }: { armor: PackArmor; gun: SoldierLook['gun'] }) {
  rig.setArmor(armor);
  rig.setHelmet(ARMOR_HELMET[armor]!);
  rig.setGun(gun);
}

function bakeMove(
  rig: SoldierRig,
  sprites: SoldierSpriteRenderer,
  layer: SoldierLayer,
  move: PackMove,
): RawFrame[] {
  const def: { clip?: SoldierClipId; action?: SoldierActionId } = PACK_MOVES[move];
  const count = moveFrames(move, (id) => rig.clipSeconds(id));
  const loops = move === 'walk' || move === 'jog' || move === 'sprint';
  const long = move === 'drop' || move.startsWith('prone') || move === 'fallen';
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
      const { bare, mask } = sprites.layer({ canvas, pivot: [0, 0] }, layer, move !== 'fallen');
      const cut = trim(bare, mask);
      if (!cut) continue;
      rig.standUpright();
      return { set: `${layer}.${move}`, ...cut };
    }
    throw new Error(`${layer}.${move} does not fit any picture`);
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
