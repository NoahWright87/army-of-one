/** Renders the frames of a baked soldier sheet (content/soldier-pack.ts) from the 3D soldier. */
import type { BodySpot, HeadSpots, PoseSpots } from '../../content/soldier-heads';
import type { SoldierActionId } from '../../content/soldier-actions';
import { SHEET_FRAME_SIZES, type SoldierClipId } from '../../content/soldier-clips';
import {
  ARMOR_HELMET,
  GUN_IDS,
  LOADOUT_ARMORS,
  WORN_IDS,
  type GunId,
} from '../../content/soldier-gear';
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
import { STUMP } from '../../render/soldier-pack/dismember';
import { SOLDIER_POSES, SPRITE_PX_PER_METER, type SoldierLayer } from '../../content/soldier-poses';
import {
  DROPPED_SHEET,
  FALLS,
  FALL_FRAMES,
  FALL_IDS,
  FALL_SECONDS,
  HELMET_PIECE,
  PIECES,
  PIECE_IDS,
  STUMP_PIECE,
  deathSheet,
  piecesSheet,
  fallSet,
  lyingSet,
  pieceSet,
} from '../../content/soldier-deaths';
import { Ragdoll } from '../../render/soldier3d/ragdoll';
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
import { buildHull, buildMount, buildWreck, mountMuzzle } from '../../render/soldier3d/vehicles';
import type { SoldierRig } from '../../render/soldier3d/rig';
import type { SoldierSpriteRenderer } from '../../render/soldier3d/sprite-renderer';
import type { RawFrame } from '../../render/soldier-pack/encode';

/** What the bake needs of a renderer. */
export type Shooter = Pick<SoldierSpriteRenderer, 'layer' | 'worn' | 'whole' | 'thing'>;

/** Renders one dot, for when only the places in the pictures matter. */
export const BLANK: Shooter = (() => {
  const shoot = (): { bare: ImageData; mask: ImageData } => {
    const dot = new ImageData(3, 3);
    dot.data[4 * 4 + 3] = 255;
    return { bare: dot, mask: new ImageData(3, 3) };
  };
  return { layer: shoot, worn: shoot, whole: shoot, thing: shoot } as unknown as Shooter;
})();

/** Every sheet there is to bake. */
export function sheetIds(): string[] {
  return [
    ...LOADOUT_ARMORS.map(wearSheet),
    WORN_SHEET,
    ...LOADOUT_ARMORS.map(deathSheet),
    ...LOADOUT_ARMORS.map(piecesSheet),
    DROPPED_SHEET,
    ...VEHICLES.map((v) => vehicleSheet(v.id)),
    ...packArms().map(({ armor, gun }) => armsSheet(armor, gun)),
  ];
}

export function bakeSheet(rig: SoldierRig, sprites: Shooter, id: string): RawFrame[] {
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
  const dead = LOADOUT_ARMORS.find((a) => deathSheet(a) === id);
  if (dead) return bakeDeaths(rig, sprites, dead);
  const apart = LOADOUT_ARMORS.find((a) => piecesSheet(a) === id);
  if (apart) return bakePieces(rig, sprites, apart);
  if (id === DROPPED_SHEET)
    return GUN_IDS.map((gun) => {
      rig.setGun(gun);
      return shootThing(sprites, gun, rig.loose('gun', gun.startsWith('shield')));
    });
  const armor = LOADOUT_ARMORS.find((a) => wearSheet(a) === id);
  if (!armor) throw new Error(`No sheet "${id}"`);
  dress(rig, armor, 'rifle');
  return (Object.entries(WEAR_SETS) as [SoldierLayer, readonly PackMove[]][]).flatMap(
    ([layer, moves]) => moves.flatMap((move) => bake(layer, move, layer)),
  );
}

const CLOTHES = ['body', 'vest', 'weapon', 'helmet'] as const;

/** Every fall from a ragdoll, and how he lies after it. */
function bakeDeaths(rig: SoldierRig, sprites: Shooter, armor: PackArmor): RawFrame[] {
  dress(rig, armor, 'rifle');
  return FALL_IDS.flatMap((id) => {
    const { shoves, stiff } = FALLS[id];
    rig.apply(SOLDIER_POSES.standing);
    const body = new Ragdoll(rig.limp(), shoves, stiff);
    const frames = Array.from({ length: FALL_FRAMES }, (_, i) => {
      rig.follow(body.run(i ? FALL_SECONDS / (FALL_FRAMES - 1) : 0));
      return shootSoldier(sprites, fallSet(id));
    });
    rig.layOut();
    const lying = shootSoldier(sprites, lyingSet(id));
    rig.standUpright();
    return [...frames, lying];
  });
}

/** Under a hood the head is as big as in this armor's helmet; the rest of the hood is only cloth. */
const HEAD_UNDER_HOOD: PackArmor = 'medium';

/**
 * Where his head and torso are on the pictures in every pose he's drawn in, for the game's headshots
 * (content/soldier-heads.ts). Measured on the model: nothing is rendered.
 */
export function measureHeads(rig: SoldierRig): Record<PackArmor, HeadSpots> {
  const cm = (m: number) => Math.round(m * 1000) / 1000;
  const measure = (armor: PackArmor): HeadSpots => {
    dress(rig, armor, 'rifle');
    if (armor === 'ghillie') rig.setHelmet(ARMOR_HELMET[HEAD_UNDER_HOOD]!);
    const radii: number[] = [];
    const spots = (move: PackMove) => {
      const frames: { head: BodySpot; body: BodySpot }[] = [];
      const note: Shooter = {
        ...BLANK,
        layer: (...args) => {
          const [ahead, right, radius] = rig.head();
          const torso = rig.torso();
          frames.push({ head: [cm(ahead), cm(right)], body: [cm(torso[0]), cm(torso[1])] });
          radii.push(radius);
          return BLANK.layer(...args);
        },
      };
      bakeMove(rig, note, 'helmet', move, 'helmet');
      return frames;
    };
    const [stand, prone, run, drop] = [
      spots('stand'),
      spots('prone'),
      spots('sprint'),
      spots('drop'),
    ];
    const poses = (of: 'head' | 'body'): PoseSpots => {
      const mean = (i: 0 | 1) => cm(run.reduce((sum, at) => sum + at[of][i], 0) / run.length);
      return {
        stand: stand[0]![of],
        sprint: [mean(0), mean(1)],
        drop: drop.map((at) => at[of]),
        prone: prone[0]![of],
      };
    };
    return { ...poses('head'), radius: cm(radii[0]!), body: poses('body') };
  };
  return Object.fromEntries(LOADOUT_ARMORS.map((a) => [a, measure(a)])) as Record<
    PackArmor,
    HeadSpots
  >;
}

/** What a blast leaves of him. */
function bakePieces(rig: SoldierRig, sprites: Shooter, armor: PackArmor): RawFrame[] {
  dress(rig, armor, 'rifle');
  const px = ([x, y]: [number, number]): [number, number] => [
    x * SPRITE_PX_PER_METER,
    y * SPRITE_PX_PER_METER,
  ];
  const pieces = PIECE_IDS.map((id) => {
    const { thing, joints } = rig.piece(PIECES[id]!);
    const spots = Object.entries(joints).map(([joint, at]) => [joint, px(at)] as const);
    return { ...shootThing(sprites, pieceSet(id), thing), joints: Object.fromEntries(spots) };
  });
  const stump = shootThing(sprites, pieceSet(STUMP_PIECE), rig.stump(STUMP));
  const helmet = shootThing(sprites, pieceSet(HELMET_PIECE), rig.loose('helmet'));
  return [...pieces, helmet, stump];
}

/** All of him at once, in the smallest picture he fits in. */
function shootSoldier(sprites: Shooter, set: string): RawFrame {
  for (const canvas of SHEET_FRAME_SIZES) {
    if (canvas < 192) continue;
    const { bare, mask } = sprites.whole({ canvas, pivot: [0, 0] }, CLOTHES, false);
    const cut = trim(bare, mask);
    if (cut) return { set, ...cut };
  }
  throw new Error(`${set} does not fit any picture`);
}

function shootThing(sprites: Shooter, set: string, thing: Group): RawFrame {
  for (const canvas of SHEET_FRAME_SIZES) {
    const { bare, mask } = sprites.thing({ canvas, pivot: [0, 0] }, thing);
    const cut = trim(bare, mask);
    if (cut) return { set, ...cut };
  }
  throw new Error(`${set} does not fit any picture`);
}

function bakeVehicle(sprites: Shooter, { id, weapons }: VehicleDef): RawFrame[] {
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
        const mount = buildMount(id, weapon, recoil);
        const muzzle: [number, number] = [mountMuzzle(id, weapon, recoil) * SPRITE_PX_PER_METER, 0];
        return { ...shoot(gunSet(weapon), mount), muzzle };
      }),
    ),
  ];
}

/** Moves with the gun up. */
const AIMED: readonly PackMove[] = ['stand', 'fire', 'prone', 'proneFire'];

function dress(rig: SoldierRig, armor: PackArmor, gun: GunId): void {
  rig.setArmor(armor);
  rig.setHelmet(ARMOR_HELMET[armor]!);
  rig.setGun(gun);
}

function bakeMove(
  rig: SoldierRig,
  sprites: Shooter,
  name: string,
  move: PackMove,
  layer: SoldierLayer | 'worn',
): RawFrame[] {
  const def: { clip?: SoldierClipId; action?: SoldierActionId } = PACK_MOVES[move];
  const count = moveFrames(move, (id) => rig.clipSeconds(id));
  const loops = move === 'walk' || move === 'jog' || move === 'sprint' || move === 'crawl';
  const long = move === 'drop' || move === 'crawl' || move.startsWith('prone') || move === 'fallen';
  const smallest = long ? 256 : 128;
  const aimed = layer === 'weapon' && AIMED.includes(move);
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
      const [ahead, right] = aimed ? rig.muzzle() : [0, 0];
      const muzzle: [number, number] = [ahead * SPRITE_PX_PER_METER, right * SPRITE_PX_PER_METER];
      return { set: `${name}.${move}`, ...cut, ...(aimed ? { muzzle } : {}) };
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
