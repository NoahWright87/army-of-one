/** The posable soldier: a CC0 mannequin, dressed, with named parts for the sprite layers. */
import {
  Box3,
  Bone,
  BufferGeometry,
  type BufferAttribute,
  Euler,
  Float32BufferAttribute,
  Group,
  Color,
  Mesh,
  MeshLambertMaterial,
  Quaternion,
  SRGBColorSpace,
  SkinnedMesh,
  SphereGeometry,
  type Material,
  Uint16BufferAttribute,
  Vector3,
  type AnimationClip,
  type Matrix4,
  type Interpolant,
  type Object3D,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import animationsUrl from '../../../assets/models/quaternius/animations.glb?url';
import climbUrl from '../../../assets/models/quaternius/climb.glb?url';
import gearUrl from '../../../assets/models/quaternius/gear.glb?url';
import mannequinUrl from '../../../assets/models/quaternius/mannequin.glb?url';
import type { ArmyColors } from '../../content/army-colors';
import {
  actionAt,
  type ActionMoment,
  type HandPlace,
  type SoldierActionId,
} from '../../content/soldier-actions';
import type { ArmorId, GunId, HelmetId, WornId } from '../../content/soldier-gear';
import { OWN_CLIPS, SOLDIER_CLIPS, type SoldierClipId } from '../../content/soldier-clips';
import {
  CRAWL_SECONDS,
  KNEEL_SECONDS,
  kneelPose,
  DROP_SECONDS,
  SOLDIER_POSES,
  crawlPose,
  dropPose,
  type Facing,
  type LegPose,
  type SoldierPose,
} from '../../content/soldier-poses';
import { PIECES, type PieceDef } from '../../content/soldier-deaths';
import type { RagdollPose } from './ragdoll';
import { PAINT, buildGear, paintMaterial, painted, type Grip, type Gun, type Paint } from './gear';
import { buildAttachments } from './armor';
import { buildWorn } from './worn';
import { growLeaves } from './leaves';
import { basis, bendLimb, turn, vec } from './pose-math';

export type RigPart = 'body' | 'arms' | 'vest' | 'worn' | 'gun' | 'helmet';

const UP = new Vector3(0, 1, 0);
const DOWN = new Vector3(0, -1, 0);
const FORWARD = new Vector3(1, 0, 0);
const BACK = new Vector3(-1, 0, 0);

interface Rest {
  at: Vector3;
  turn: Quaternion;
  local: { position: Vector3; quaternion: Quaternion };
}

const LIMB_JOINTS = [
  ['upperarm', 'shoulder'],
  ['lowerarm', 'elbow'],
  ['hand', 'wrist'],
  ['thigh', 'hip'],
  ['calf', 'knee'],
  ['foot', 'ankle'],
  ['ball', 'toe'],
] as const;
/** Joints a body comes apart at: one that isn't a piece's own belongs to another piece. */
const OTHER_PIECE = new Set(Object.values(PIECES).flatMap((p) => p.bones));
const WOUND: Paint = { color: 0xa3141c };
const BONE: Paint = { color: 0xe3d3b8 };

interface Clip {
  seconds: number;
  tracks: { bone: Bone; part: 'position' | 'quaternion'; at: Interpolant }[];
}

/** Where clothing changes on the T-pose, in metres: out along the arm, and up from the ground. */
const ARMBAND = [0.3, 0.355] as const;
const SOLE = 0.012;
const BOOT_TOP = 0.2;
const ARMPIT = 1.3;
/** A light vest's shoulder straps, out from the spine. */
const STRAP = [0.075, 0.12] as const;
const PLATE_CLOTH: Paint = { color: 0x565b50 };
/** Leaves on each part of a ghillie suit, if the part were the whole body. */
const LEAVES = { body: 340, vest: 520, arms: 420 }; // TUNE

/** Room past the outermost joint for hands, boots, helmet and gear, in metres. */
const BULK = 0.24;

export class SoldierRig {
  readonly root = new Group();
  readonly parts: Record<RigPart, Object3D[]> = {
    body: [],
    arms: [],
    vest: [],
    worn: [],
    gun: [],
    helmet: [],
  };
  private readonly bones = new Map<string, Bone>();
  private readonly rest = new Map<string, Rest>();
  private armor: ArmorId = 'medium';
  private worn: readonly WornId[] = [];
  private gun: Gun;
  private readonly guns: Record<GunId, Gun>;
  private readonly helmets: Record<HelmetId, Group>;
  /** Stay put while the gun and helmet inside them are swapped. */
  private readonly gunHolder = new Group();
  private readonly helmet = new Group();

  private readonly clips = new Map<string, Clip>();
  /** Where the rifle sits relative to the chest joint when standing. */
  private readonly carry = new Vector3();
  private readonly standingChest = new Vector3();

  static async load(labCoat = false): Promise<SoldierRig> {
    const loader = new GLTFLoader();
    const [body, moves, climb, gear] = await Promise.all([
      loader.loadAsync(mannequinUrl),
      loader.loadAsync(animationsUrl),
      loader.loadAsync(climbUrl),
      loader.loadAsync(gearUrl),
    ]);
    return new SoldierRig(
      body.scene,
      [...moves.animations, ...climb.animations],
      gear.scene,
      labCoat,
    );
  }

  private constructor(
    model: Group,
    animations: readonly AnimationClip[],
    gear: Object3D,
    labCoat: boolean,
  ) {
    ({ guns: this.guns, helmets: this.helmets } = buildGear(gear));
    this.gun = this.guns.rifle;
    // The model faces +z; soldiers face +x.
    const facing = new Group();
    facing.rotation.y = Math.PI / 2;
    facing.add(model);
    this.root.add(facing);
    this.root.updateMatrixWorld(true);

    const source: SkinnedMesh[] = [];
    model.traverse((o) => {
      if (o instanceof SkinnedMesh) source.push(o);
      if (o instanceof Bone) {
        this.bones.set(o.name, o);
        this.rest.set(o.name, {
          at: o.getWorldPosition(new Vector3()),
          turn: o.getWorldQuaternion(new Quaternion()),
          local: { position: o.position.clone(), quaternion: o.quaternion.clone() },
        });
      }
    });
    for (const mesh of source) this.dress(mesh, labCoat);

    this.root.add(this.gunHolder, this.helmet);
    for (const { bone, part, armors, object } of buildAttachments()) {
      // Bones don't line up with the soldier's axes; undo that, so parts are laid out in them.
      object.quaternion.copy(this.restOf(bone).turn).invert();
      object.userData.armors = armors;
      this.bone(bone).add(object);
      this.parts[part].push(object);
    }
    for (const { id, object } of buildWorn()) {
      object.quaternion.copy(this.restOf('spine_03').turn).invert();
      object.userData.worn = id;
      this.bone('spine_03').add(object);
      this.parts.worn.push(object);
    }
    this.setGun('rifle');
    this.setHelmet('pot');
    this.parts.gun.push(this.gunHolder);
    this.parts.helmet.push(this.helmet);

    for (const { name, duration, tracks } of animations)
      this.clips.set(name, {
        seconds: duration,
        tracks: tracks.map((track) => {
          const [bone, part] = track.name.split('.') as [string, 'position' | 'quaternion'];
          // Added by three.js at run time, but missing from its types.
          const { createInterpolant } = track as unknown as { createInterpolant(): Interpolant };
          return { bone: this.bone(bone), part, at: createInterpolant.call(track) };
        }),
      });
    this.apply(SOLDIER_POSES.standing);
    this.standingChest.copy(this.at('spine_03'));
    this.carry.copy(vec(SOLDIER_POSES.standing.gun.at)).sub(this.standingChest);
  }

  /**
   * Dress the bare mannequin. It is built from separate solid pieces (upper arm, chest, thigh…),
   * so clothing is given out piece by piece and hems follow the pieces' own clean edges.
   */
  private dress(mesh: SkinnedMesh, labCoat: boolean): void {
    const wrist = Math.abs(this.restOf('hand_r').at.z);
    const collar = this.restOf('neck_01').at.y + 0.03;
    const ankle = this.restOf('foot_r').at.y;
    const waist = this.restOf('spine_01').at.y + 0.03;
    const cuff = wrist - 0.05;
    const coatHem = waist - 0.31;
    const coat: Paint = { color: 0xe8e3d6 };
    const elbow = Math.abs(this.restOf('lowerarm_r').at.z);
    const roll = [elbow + 0.015, elbow + 0.055] as const;
    // Seams that fall across a piece: along the arms, and up the body.
    const geometry = cutAcross(mesh.geometry, mesh.matrixWorld, [
      ...[...STRAP, ...ARMBAND, ...roll, cuff].map((z) => (p: Vector3) => Math.abs(p.z) - z),
      ...[SOLE, BOOT_TOP, ARMPIT, collar, ...(labCoat ? [coatHem] : [])].map(
        (y) => (p: Vector3) => (Math.abs(p.z) > 0.2 ? 1 : p.y - y),
      ),
    ]);
    const position = geometry.attributes.position!;
    const index = geometry.index!;
    const points = Array.from({ length: position.count }, (_, i) =>
      new Vector3().fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld),
    );
    interface Piece {
      part: RigPart;
      paint: Paint;
      grow: number;
      armors: readonly ArmorId[] | undefined;
      tris: number[];
    }
    const pieces = new Map<string, Piece>();
    /** Hand a triangle to a layer: `grow` metres out from the skin, for some armors or for all. */
    const put = (
      part: RigPart,
      paint: Paint,
      grow: number,
      tri: number[],
      armors?: readonly ArmorId[],
    ): void => {
      const key = JSON.stringify([part, paint, grow, armors]);
      let piece = pieces.get(key);
      if (!piece) pieces.set(key, (piece = { part, paint, grow, armors, tris: [] }));
      piece.tris.push(...tri);
    };
    /** Where a ghillie suit has leaves. */
    const leafy: Record<'body' | 'vest' | 'arms', number[]> = { body: [], vest: [], arms: [] };
    for (const island of islands(points, index)) {
      const mid = centroid(island, points);
      const isArm = Math.abs(mid.z) > 0.2;
      for (let i = 0; i < island.length; i += 3) {
        const tri = island.slice(i, i + 3);
        const at = centroid(tri, points);
        const out = Math.abs(at.z);
        if (isArm && Math.abs(mid.z) > wrist) put('arms', PAINT.skin, 0.006, tri);
        else if (labCoat && isArm) put('arms', coat, 0.038, tri);
        else if (isArm) {
          put('arms', sleeve(out, cuff), 0.02, tri, ['none', 'medium', 'ghillie']);
          put('arms', sleeve(out, cuff), 0.034, tri, ['heavy']);
          // Light: sleeves rolled to the elbow.
          if (out > roll[1]) put('arms', PAINT.skin, 0.006, tri, ['light']);
          else if (out > roll[0]) put('arms', PAINT.cuff, 0.03, tri, ['light']);
          else put('arms', sleeve(out, cuff), 0.02, tri, ['light']);
          if (out < cuff) leafy.arms.push(...tri);
        } else if (at.y > collar) put('body', PAINT.skin, 0, tri);
        else if (mid.y < ankle || at.y < BOOT_TOP) {
          put('body', at.y < SOLE ? PAINT.sole : PAINT.boot, 0.018, tri);
          put('worn', at.y < SOLE ? PAINT.sole : PAINT.runner, 0.026, tri);
        } else if (labCoat && at.y > coatHem) {
          put('body', coat, 0.047, tri);
        } else {
          put('body', PAINT.uniform, 0.02, tri);
          if (mid.y <= waist) {
            leafy.body.push(...tri);
            continue;
          }
          leafy.vest.push(...tri);
          put('vest', PAINT.vest, 0.038, tri, ['medium']);
          put('vest', PLATE_CLOTH, 0.062, tri, ['heavy']);
          // Light: thin, and only straps over the shoulders.
          if (at.y < ARMPIT) put('vest', PAINT.vest, 0.029, tri, ['light']);
          else if (out > STRAP[0] && out < STRAP[1])
            put('vest', PAINT.webbing, 0.032, tri, ['light']);
        }
      }
    }
    const add = (
      part: RigPart,
      paint: Paint,
      shape: BufferGeometry,
      armors: readonly ArmorId[] | undefined,
    ): void => {
      const piece = new SkinnedMesh(shape, paintMaterial(paint));
      piece.userData.paint = paint;
      piece.userData.armors = armors;
      if (part === 'worn') piece.userData.worn = 'boots';
      piece.frustumCulled = false;
      mesh.parent!.add(piece);
      piece.bind(mesh.skeleton, mesh.bindMatrix);
      this.parts[part].push(piece);
    };
    for (const { part, paint, grow, armors, tris } of pieces.values())
      add(part, paint, shell(geometry, tris, grow), armors);
    for (const part of ['body', 'vest', 'arms'] as const) {
      const share = leafy[part].length / index.count;
      const count = Math.round(LEAVES[part] * share * 2);
      if (!count) continue;
      for (const leaf of growLeaves(geometry, leafy[part], count, 11))
        add(part, leaf.paint, leaf.geometry, ['ghillie']);
    }
    mesh.removeFromParent();
  }

  setGun(id: GunId): void {
    this.gun = this.guns[id];
    this.gunHolder.clear().add(this.gun.object);
  }

  setHelmet(id: HelmetId): void {
    this.helmet.clear().add(this.helmets[id]);
  }

  /** Paint the model itself. Sprites are painted later, through their masks. */
  setColors(colors: ArmyColors): void {
    const everything = [
      this.root,
      ...Object.values(this.guns).map((g) => g.object),
      ...Object.values(this.helmets),
    ];
    for (const object of everything)
      object.traverse((o) => {
        if (!(o instanceof Mesh) || !(o.material instanceof MeshLambertMaterial)) return;
        const paint = o.userData.paint as Paint;
        if ('slot' in paint)
          o.material.color.copy(dimmed(new Color(colors[paint.slot]), paint.light));
      });
  }

  setArmor(id: ArmorId): void {
    this.armor = id;
  }

  setWorn(ids: readonly WornId[]): void {
    this.worn = ids;
  }

  /** Show or hide a part, as far as the armor being worn has it. */
  show(part: RigPart, visible: boolean): void {
    for (const o of this.parts[part]) {
      const armors = o.userData.armors as readonly ArmorId[] | undefined;
      const worn = o.userData.worn as WornId | undefined;
      o.visible =
        visible && (!armors || armors.includes(this.armor)) && (!worn || this.worn.includes(worn));
    }
  }

  /** Every bone back to the T-pose, so nothing is left over from the last pose. */
  private reset(): void {
    for (const [name, bone] of this.bones) {
      const { position, quaternion } = this.restOf(name).local;
      bone.position.copy(position);
      bone.quaternion.copy(quaternion);
    }
    this.root.updateMatrixWorld(true);
  }

  clipSeconds(id: SoldierClipId): number {
    if (id === 'Crawl') return CRAWL_SECONDS;
    if (id === 'Kneel') return KNEEL_SECONDS;
    if (OWN_CLIPS.includes(id)) return DROP_SECONDS;
    return this.clip(id).seconds;
  }

  /**
   * Strike the pose a clip has at `seconds`, with both hands on the rifle if `armed`. `pinned`
   * keeps everything above the hips exactly where standing has it, so one set of upper bodies
   * fits every frame of the legs.
   */
  applyClip(
    id: SoldierClipId,
    seconds: number,
    armed: boolean,
    action?: { id: SoldierActionId; at: number },
    pinned = false,
  ): void {
    if (id === 'Crawl') {
      this.apply(crawlPose(seconds / CRAWL_SECONDS), action);
      return;
    }
    if (id === 'Kneel') {
      this.apply(kneelPose(seconds / KNEEL_SECONDS), action);
      return;
    }
    if (OWN_CLIPS.includes(id)) {
      const progress = seconds / DROP_SECONDS;
      this.apply(dropPose(id === 'Go_Prone' ? progress : 1 - progress), action);
      return;
    }
    this.reset();
    const clip = this.clip(id);
    const time = Math.min(Math.max(seconds, 0), clip.seconds);
    for (const { bone, part, at } of clip.tracks) {
      bone[part].fromArray(at.evaluate(time) as unknown as number[]);
      if (part === 'quaternion') bone.quaternion.normalize();
    }
    this.root.updateMatrixWorld(true);
    if (pinned) this.pinChest();
    if (armed)
      this.carryGun(SOLDIER_CLIPS[id].rifle === 'aim', action && actionAt(action.id, action.at));
    this.wearHelmet(this.turnOf('Head'));
    this.root.updateMatrixWorld(true);
  }

  /** Shift the body so the chest is where the standing pose has it, seen from above. */
  private pinChest(): void {
    const { chest, head } = SOLDIER_POSES.standing;
    this.setTorso(this.turnOf('pelvis'), facingTurn(chest), facingTurn(head));
    const off = this.standingChest.clone().sub(this.at('spine_03')).setY(0);
    this.place('pelvis', this.at('pelvis').add(off));
  }

  private carryGun(aim: boolean, action?: ActionMoment): void {
    const standing = SOLDIER_POSES.standing;
    const ready = facingTurn(standing.chest);
    if (aim) this.setTorso(this.turnOf('pelvis'), ready, facingTurn(standing.head));
    // How far the chest has turned from the standing pose; the gun turns with it.
    const swing = this.turnOf('spine_03').multiply(ready.invert());
    this.holdGun(
      this.carry.clone().applyQuaternion(swing).add(this.at('spine_03')),
      swing.clone().multiply(basis(vec(standing.gun.forward), UP)),
      {
        left: vec(standing.elbows.left).applyQuaternion(swing),
        right: vec(standing.elbows.right).applyQuaternion(swing),
      },
      action,
    );
  }

  /** Put the gun somewhere and both hands on it, or wherever an action has them. */
  private holdGun(
    at: Vector3,
    facing: Quaternion,
    elbows: { left: Vector3; right: Vector3 },
    action?: ActionMoment,
  ): void {
    const { object, magazine, trigger, support, reload, fixed } = this.gun;
    object.position.copy(at);
    object.quaternion.copy(facing);
    if (action && !fixed) {
      const rad = Math.PI / 180;
      object.position.add(new Vector3(-action.back, -action.down, 0).applyQuaternion(facing));
      object.quaternion.multiply(
        new Quaternion().setFromEuler(
          new Euler(action.roll * rad, action.left * rad, action.up * rad, 'YZX'),
        ),
      );
    }
    object.updateMatrixWorld(true);
    this.arm('r', this.inWorld(trigger), elbows.right);

    const places: Record<HandPlace, () => Grip> = {
      support: () => this.inWorld(support),
      magazine: () => this.inWorld(reload),
      pulled: () => this.inWorld({ ...reload, at: reload.at.clone().add(reload.pull) }),
      pouch: () => this.pouch(),
    };
    const { from, to, blend } = action?.hand ?? { from: 'support', to: 'support', blend: 0 };
    const [a, b] = [places[from](), places[to]()];
    const hand: Grip = {
      at: a.at.lerp(b.at, blend),
      fingers: a.fingers.lerp(b.fingers, blend).normalize(),
      palm: a.palm.lerp(b.palm, blend).normalize(),
    };
    this.arm('l', hand, elbows.left);

    if (!magazine) return;
    const where = action?.magazine ?? 'gun';
    magazine.visible = where !== 'gone';
    const home = (magazine.userData.home ??= magazine.position.clone()) as Vector3;
    magazine.position.copy(home);
    // In the hand, it moves as far as the hand has from where it holds the magazine in the gun.
    if (where === 'hand')
      magazine.position.add(object.worldToLocal(hand.at.clone()).sub(reload.at));
  }

  private inWorld(grip: Grip): Grip {
    const { matrixWorld, quaternion } = this.gun.object;
    return {
      at: grip.at.clone().applyMatrix4(matrixWorld),
      fingers: grip.fingers.clone().applyQuaternion(quaternion).normalize(),
      palm: grip.palm.clone().applyQuaternion(quaternion).normalize(),
    };
  }

  /** At the soldier's left side, where the spare magazines are. */
  private pouch(): Grip {
    const chest = this.turnOf('spine_03');
    return {
      at: new Vector3(0.06, -0.14, -0.23).applyQuaternion(chest).add(this.at('spine_03')),
      fingers: new Vector3(0.35, -0.9, 0.1).applyQuaternion(chest).normalize(),
      palm: new Vector3(0.1, 0, 1).applyQuaternion(chest).normalize(),
    };
  }

  /**
   * The room a clip needs, in metres: how far it gets from the origin along the ground, and its
   * lowest point (swimmers hang below the ground).
   */
  clipRoom(id: SoldierClipId, armed: boolean): { reach: number; low: number } {
    let reach = 0;
    let low = 0;
    const steps = Math.ceil(this.clipSeconds(id) * 12);
    for (let i = 0; i <= steps; i++) {
      this.applyClip(id, (i / steps) * this.clipSeconds(id), armed);
      for (const name of this.bones.keys()) {
        const { x, y, z } = this.at(name);
        low = Math.min(low, y - BULK / 2);
        reach = Math.max(reach, Math.abs(x) + BULK, Math.abs(z) + BULK);
      }
      if (!armed) continue;
      reach = Math.max(reach, this.muzzleReach([0, 0]));
    }
    return { reach, low };
  }

  /** How far the muzzle is from a point on the ground, along whichever axis is longer. */
  muzzleReach([x, z]: readonly [number, number]): number {
    const muzzle = new Vector3(this.gun.muzzle + 0.02, 0, 0);
    muzzle.applyMatrix4(this.gun.object.matrixWorld);
    return Math.max(Math.abs(muzzle.x - x), Math.abs(muzzle.z - z));
  }

  apply(pose: SoldierPose, action?: { id: SoldierActionId; at: number }): void {
    this.reset();
    const chest = facingTurn(pose.chest);
    const pelvis = facingTurn(pose.pelvis);
    const head = facingTurn(pose.head);
    this.place('pelvis', vec(pose.pelvis.at));
    this.setTurn('pelvis', pelvis);
    this.setTorso(pelvis, chest, head);
    this.wearHelmet(head);

    this.leg('l', pose.legs.left);
    this.leg('r', pose.legs.right);

    this.holdGun(
      vec(pose.gun.at),
      basis(vec(pose.gun.forward), UP),
      { left: vec(pose.elbows.left), right: vec(pose.elbows.right) },
      action && actionAt(action.id, action.at),
    );
    this.root.updateMatrixWorld(true);
  }

  private setTorso(pelvis: Quaternion, chest: Quaternion, head: Quaternion): void {
    this.setTurn('spine_01', pelvis.clone().slerp(chest, 1 / 3));
    this.setTurn('spine_02', pelvis.clone().slerp(chest, 2 / 3));
    this.setTurn('spine_03', chest);
    this.setTurn('neck_01', chest.clone().slerp(head, 0.5));
    this.setTurn('Head', head);
    this.setTurn('clavicle_l', chest);
    this.setTurn('clavicle_r', chest);
  }

  private wearHelmet(head: Quaternion): void {
    this.helmet.quaternion.copy(head);
    this.helmet.position
      .copy(this.at('Head'))
      .add(new Vector3(0.015, 0.125, 0).applyQuaternion(head));
  }

  /** Where his joints are now, for a ragdoll to take over from. */
  limp(): RagdollPose {
    const mark = (id: string, bone: string, size: number): RagdollPose => {
      const [at, turned] = [this.at(bone), this.turnOf(bone)];
      return {
        [id]: at,
        [`${id}F`]: at.clone().add(FORWARD.clone().multiplyScalar(size).applyQuaternion(turned)),
        [`${id}U`]: at.clone().add(UP.clone().multiplyScalar(size).applyQuaternion(turned)),
      };
    };
    const pose: RagdollPose = {
      ...mark('pelvis', 'pelvis', 0.1),
      ...mark('chest', 'spine_03', 0.1),
      ...mark('head', 'Head', 0.12),
      neck: this.at('neck_01'),
    };
    for (const [bone, id] of LIMB_JOINTS)
      for (const side of ['l', 'r']) pose[id + side.toUpperCase()] = this.at(`${bone}_${side}`);
    return pose;
  }

  /** Lie the way a ragdoll does. Hands are empty. */
  follow(p: RagdollPose): void {
    const facing = (id: string): Quaternion => {
      const at = p[id]!;
      return turn(UP, FORWARD, p[`${id}U`]!.clone().sub(at), p[`${id}F`]!.clone().sub(at));
    };
    const [pelvis, chest, head] = [facing('pelvis'), facing('chest'), facing('head')];
    this.reset();
    this.place('pelvis', p.pelvis!.clone()); // `place` works in the vector it is given
    this.setTurn('pelvis', pelvis);
    this.setTorso(pelvis, chest, head);
    this.wearHelmet(head);
    for (const side of ['l', 'r'] as const) {
      const s = side.toUpperCase();
      const middle = (a: string, b: string): Vector3 =>
        p[a]!.clone().add(p[b]!).multiplyScalar(0.5);
      /** The way a joint points; `spare` when the limb is straight. */
      const pole = (a: string, mid: string, b: string, spare: Vector3): Vector3 =>
        p[mid]!.clone().sub(middle(a, b)).addScaledVector(spare, 0.02);
      const ahead = FORWARD.clone().applyQuaternion(pelvis);
      const toe = p[`toe${s}`]!.clone().sub(p[`ankle${s}`]!);
      const shin = p[`knee${s}`]!.clone().sub(p[`ankle${s}`]!);
      const knee = pole(`hip${s}`, `knee${s}`, `ankle${s}`, ahead);
      this.limb(`thigh_${side}`, `calf_${side}`, `foot_${side}`, p[`ankle${s}`]!, knee, FORWARD);
      const foot = this.restOf(`foot_${side}`).at;
      const restToe = this.restOf(`ball_${side}`).at.clone().sub(foot);
      this.setTurn(`foot_${side}`, turn(restToe, UP, toe, shin));

      const behind = BACK.clone().applyQuaternion(chest);
      const elbow = pole(`shoulder${s}`, `elbow${s}`, `wrist${s}`, behind);
      const wrist = p[`wrist${s}`]!;
      const names = [`upperarm_${side}`, `lowerarm_${side}`, `hand_${side}`] as const;
      this.limb(...names, wrist, elbow, BACK);
      const fingers = wrist.clone().sub(p[`elbow${s}`]!);
      const palm = behind.clone().negate().addScaledVector(DOWN, 0.6);
      const outward = new Vector3(0, 0, side === 'l' ? -1 : 1);
      this.setTurn(`hand_${side}`, turn(outward, DOWN, fingers, palm));
    }
    this.root.updateMatrixWorld(true);
  }

  /** A part of him torn off: a copy lying on the ground along +x, what's left of him unchanged. */
  piece({ bones, along, joints }: PieceDef): {
    thing: Group;
    joints: Record<string, [number, number]>;
  } {
    this.reset();
    const mine = (o: Object3D | null): boolean => {
      for (let at = o; at; at = at.parent)
        if (bones.includes(at.name)) return true;
        else if (this.bones.has(at.name) && OTHER_PIECE.has(at.name)) return false;
      return false;
    };
    const out = new Group();
    for (const part of ['body', 'arms', 'vest'] as const) {
      this.show(part, true);
      for (const top of this.parts[part]) {
        if (!top.visible) continue;
        top.traverse((o) => {
          if (!(o instanceof Mesh)) return;
          let copy: Mesh | null = null;
          if (o instanceof SkinnedMesh) {
            const geometry = ownTriangles(o, (bone) => mine(bone));
            if (geometry) copy = new Mesh(geometry, o.material as Material);
          } else if (mine(o)) copy = new Mesh(o.geometry as BufferGeometry, o.material as Material);
          if (!copy) return;
          copy.userData.paint = o.userData.paint as Paint;
          copy.applyMatrix4(o.matrixWorld);
          out.add(copy);
        });
      }
    }
    const [from, to] = [this.at(along[0]), this.at(along[1])];
    const lying = new Group();
    const middle = from.clone().add(to).multiplyScalar(0.5);
    for (const child of out.children) child.position.sub(middle);
    // Lie down along +x, chest or shin to the sky.
    const dir = to.clone().sub(from).normalize();
    const sky = Math.abs(dir.x) > 0.8 ? UP : FORWARD;
    out.quaternion.copy(turn(dir, sky, FORWARD, UP));
    out.position.y = 0.3;
    lying.add(out);
    const spots = joints.map((joint): [string, [number, number]] => {
      const { x, z } = this.at(joint).sub(middle).applyQuaternion(out.quaternion);
      return [joint, [x, z]];
    });
    return { thing: lying, joints: Object.fromEntries(spots) };
  }

  /** A raw end, with the bone showing. */
  stump(radius: number): Group {
    const out = new Group();
    const bone = painted(new SphereGeometry(radius * 0.45, 14, 10), BONE);
    bone.position.x = radius * 0.75;
    out.add(painted(new SphereGeometry(radius, 14, 10), WOUND), bone);
    out.position.y = 0.3;
    return out;
  }

  /** Where the muzzle is: meters ahead and to the right. Throws if it doesn't point ahead. */
  muzzle(): [number, number] {
    const { object, muzzle } = this.gun;
    const [back, front] = [0, muzzle].map((x) =>
      new Vector3(x, 0, 0).applyMatrix4(object.matrixWorld),
    );
    const off = Math.atan2(front!.z - back!.z, front!.x - back!.x);
    if (Math.abs(off) > 0.02) throw new Error(`The gun points ${off.toFixed(2)} rad off ahead`);
    return [front!.x, front!.z];
  }

  /** Seen from above, the middle of what's on his head (ahead, right) and its radius, in metres. */
  head(): [number, number, number] {
    const box = new Box3();
    this.root.updateMatrixWorld(true);
    box.setFromObject(this.helmet, true);
    const { min, max } = box;
    return [(min.x + max.x) / 2, (min.z + max.z) / 2, (max.x - min.x + max.z - min.z) / 4];
  }

  /** Seen from above, the middle of his torso, neck to hips (ahead, right), in metres. */
  torso(): [number, number] {
    this.root.updateMatrixWorld(true);
    const [neck, hips] = [this.at('neck_01'), this.at('pelvis')];
    return [(neck.x + hips.x) / 2, (neck.z + hips.z) / 2];
  }

  /** His helmet, upside down or not, and a gun on its side: things that fly off. */
  loose(what: 'helmet' | 'gun', flat = false): Group {
    const out = new Group();
    const copy = (what === 'gun' ? this.gun.object : this.helmet.children[0]!).clone();
    copy.position.set(0, 0, 0);
    copy.quaternion.identity();
    // On its side; a shield flat on its face.
    if (what === 'gun' && flat) copy.rotation.z = Math.PI / 2;
    else if (what === 'gun') copy.rotation.x = Math.PI / 2;
    copy.traverse((o) => (o.visible = true));
    out.add(copy);
    out.position.y = 0.3;
    return out;
  }

  /** Turn a soldier who has fallen so his head points ahead, with his middle at the origin. */
  layOut(): void {
    const [head, hips] = [this.at('Head'), this.at('pelvis')];
    this.root.rotation.y = Math.atan2(head.z - hips.z, head.x - hips.x);
    this.root.updateMatrixWorld(true);
    const middle = this.at('spine_02');
    this.root.position.set(-middle.x, 0, -middle.z);
    this.root.updateMatrixWorld(true);
  }

  /** Undo `layOut`. */
  standUpright(): void {
    this.root.rotation.y = 0;
    this.root.position.set(0, 0, 0);
    this.root.updateMatrixWorld(true);
  }

  /** World position of a joint, for checks and (later) pose handles. */
  at(bone: string): Vector3 {
    return this.bone(bone).getWorldPosition(new Vector3());
  }

  private leg(side: 'l' | 'r', leg: LegPose): void {
    this.limb(
      `thigh_${side}`,
      `calf_${side}`,
      `foot_${side}`,
      vec(leg.ankle),
      vec(leg.knee),
      FORWARD,
    );
    const foot = this.restOf(`foot_${side}`).at;
    const toe = this.restOf(`ball_${side}`).at.clone().sub(foot);
    this.setTurn(`foot_${side}`, turn(toe, UP, vec(leg.toe), vec(leg.instep)));
  }

  /** Bring a hand to a grip given in world axes. */
  private arm(side: 'l' | 'r', { at, fingers, palm }: Grip, elbow: Vector3): void {
    const wrist = at.clone().addScaledVector(fingers, -0.085).addScaledVector(palm, -0.035);
    this.limb(`upperarm_${side}`, `lowerarm_${side}`, `hand_${side}`, wrist, elbow, BACK);
    const outward = new Vector3(0, 0, side === 'l' ? -1 : 1);
    this.setTurn(`hand_${side}`, turn(outward, DOWN, fingers, palm));
    const axis = fingers.clone().cross(palm).normalize();
    for (const finger of ['index', 'middle', 'ring', 'pinky'])
      for (const [joint, degrees] of [
        ['01', 45],
        ['02', 55],
        ['03', 35],
      ] as const)
        this.spin(`${finger}_${joint}_${side}`, axis, (degrees * Math.PI) / 180);
  }

  private limb(
    upper: string,
    lower: string,
    end: string,
    target: Vector3,
    pole: Vector3,
    restPole: Vector3,
  ): void {
    const [a, b, c] = [this.restOf(upper).at, this.restOf(lower).at, this.restOf(end).at];
    const root = this.at(upper);
    const bend = bendLimb(root, target, pole, a.distanceTo(b), b.distanceTo(c));
    this.setTurn(upper, turn(b.clone().sub(a), restPole, bend.joint.clone().sub(root), bend.out));
    this.setTurn(
      lower,
      turn(c.clone().sub(b), restPole, bend.end.clone().sub(bend.joint), bend.out),
    );
  }

  /** Turn a bone from its rest pose, in world axes, whatever its parents are doing. */
  private setTurn(name: string, worldTurn: Quaternion): void {
    const bone = this.bone(name);
    const parent = bone.parent!.getWorldQuaternion(new Quaternion()).invert();
    bone.quaternion.copy(parent.multiply(worldTurn.clone().multiply(this.restOf(name).turn)));
    bone.updateMatrixWorld(true);
  }

  /** How far a bone has turned from its rest pose, in world axes. */
  private turnOf(name: string): Quaternion {
    const now = this.bone(name).getWorldQuaternion(new Quaternion());
    return now.multiply(this.restOf(name).turn.clone().invert());
  }

  private clip(id: SoldierClipId): Clip {
    const clip = this.clips.get(id);
    if (!clip) throw new Error(`The animation file has no clip "${id}"`);
    return clip;
  }

  /** Bend a finger joint from where its hand has carried it. */
  private spin(name: string, axis: Vector3, angle: number): void {
    const bone = this.bone(name);
    const rest = this.restOf(name).turn;
    const parentName = bone.parent!.name;
    const local = this.restOf(parentName).turn.clone().invert().multiply(rest);
    const parent = bone.parent!.getWorldQuaternion(new Quaternion());
    const world = new Quaternion()
      .setFromAxisAngle(axis, angle)
      .multiply(parent.clone().multiply(local));
    bone.quaternion.copy(parent.invert().multiply(world));
    bone.updateMatrixWorld(true);
  }

  private place(name: string, at: Vector3): void {
    const bone = this.bone(name);
    bone.position.copy(bone.parent!.worldToLocal(at));
    bone.updateMatrixWorld(true);
  }

  private bone(name: string): Bone {
    const bone = this.bones.get(name);
    if (!bone) throw new Error(`The mannequin has no bone "${name}"`);
    return bone;
  }

  private restOf(name: string): Rest {
    const rest = this.rest.get(name);
    if (!rest) throw new Error(`The mannequin has no bone "${name}"`);
    return rest;
  }
}

/** The triangles that move with some of the bones; null if there are none. */
function ownTriangles(mesh: SkinnedMesh, mine: (bone: Bone) => boolean): BufferGeometry | null {
  const { geometry, skeleton } = mesh;
  const { index } = geometry; // leaves have none
  const [joints, weights] = [geometry.attributes.skinIndex!, geometry.attributes.skinWeight!];
  const owned = skeleton.bones.map(mine);
  const has = (v: number): boolean => {
    let [best, most] = [0, -1];
    for (let i = 0; i < 4; i++) {
      const w = weights.getComponent(v, i);
      if (w > most) [best, most] = [joints.getComponent(v, i), w];
    }
    return owned[best]!;
  };
  const tris: number[] = [];
  for (let i = 0; i < (index ?? geometry.attributes.position!).count; i += 3) {
    const tri = [i, i + 1, i + 2].map((n) => index?.getX(n) ?? n);
    if (tri.filter(has).length >= 2) tris.push(...tri);
  }
  if (!tris.length) return null;
  const own = new BufferGeometry();
  own.setAttribute('position', geometry.attributes.position!);
  own.setAttribute('normal', geometry.attributes.normal!);
  own.setIndex(tris);
  return own;
}

/** A color as bright as `light` of the original, by eye rather than by physics. */
function dimmed(color: Color, light: number): Color {
  const { r, g, b } = color.getRGB({ r: 0, g: 0, b: 0 }, SRGBColorSpace);
  return color.setRGB(r * light, g * light, b * light, SRGBColorSpace);
}

/** Sleeves have an armband near the shoulder and a cuff at the wrist. */
function sleeve(out: number, cuff: number): Paint {
  if (out > cuff) return PAINT.cuff;
  return out > ARMBAND[0] && out < ARMBAND[1] ? PAINT.patch : PAINT.uniform;
}

function facingTurn(f: Facing): Quaternion {
  return turn(UP, FORWARD, vec(f.up), vec(f.front));
}

/** Some of a mesh's triangles, pushed outward by `grow` metres: cloth over a body. */
function shell(source: BufferGeometry, tris: number[], grow: number): BufferGeometry {
  const geometry = source.clone();
  geometry.setIndex(tris);
  const position = geometry.attributes.position as BufferAttribute;
  const normal = geometry.attributes.normal as BufferAttribute;
  const p = new Vector3();
  const n = new Vector3();
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i).addScaledVector(n.fromBufferAttribute(normal, i), grow);
    position.setXYZ(i, p.x, p.y, p.z);
  }
  return geometry;
}

/**
 * Split triangles where a surface crosses them, so paint can stop on a clean line instead of
 * following the mesh. `cuts` give a point's signed distance to each surface.
 */
function cutAcross(
  source: BufferGeometry,
  toWorld: Matrix4,
  cuts: readonly ((p: Vector3) => number)[],
): BufferGeometry {
  const names = ['position', 'normal', 'skinIndex', 'skinWeight'];
  const columns = names.map((name) => {
    const attribute = source.attributes[name];
    if (!attribute) throw new Error('Unexpected mannequin');
    const size = attribute.itemSize;
    const values = Array.from({ length: attribute.count * size }, (_, i) =>
      attribute.getComponent(Math.floor(i / size), i % size),
    );
    return { name, size, values };
  });
  const [position] = columns;
  const world = (v: number): Vector3 =>
    new Vector3().fromArray(position!.values, v * 3).applyMatrix4(toWorld);
  /** A new vertex part way between two; it follows the bones of the closer one. */
  const between = (a: number, b: number, t: number): number => {
    const near = t < 0.5 ? a : b;
    for (const { name, size, values } of columns)
      for (let c = 0; c < size; c++) {
        const [from, to] = [values[a * size + c]!, values[b * size + c]!];
        const slides = name === 'position' || name === 'normal';
        values.push(slides ? from + (to - from) * t : values[near * size + c]!);
      }
    return position!.values.length / 3 - 1;
  };

  let tris = Array.from(source.index!.array);
  for (const cut of cuts) {
    const next: number[] = [];
    for (let i = 0; i < tris.length; i += 3) {
      const tri = tris.slice(i, i + 3);
      const side = tri.map((v) => cut(world(v)));
      // The corner alone on its side of the cut, if there is one.
      const alone = [0, 1, 2].find((k) => {
        const [me, one, two] = [side[k]! > 0, side[(k + 1) % 3]! > 0, side[(k + 2) % 3]! > 0];
        return me !== one && me !== two;
      });
      if (alone === undefined) {
        next.push(...tri);
        continue;
      }
      const [a, b, c] = [alone, (alone + 1) % 3, (alone + 2) % 3] as const;
      const [va, vb, vc] = [tri[a]!, tri[b]!, tri[c]!];
      const ab = between(va, vb, side[a]! / (side[a]! - side[b]!));
      const ac = between(va, vc, side[a]! / (side[a]! - side[c]!));
      next.push(va, ab, ac, ab, vb, vc, ab, vc, ac);
    }
    tris = next;
  }
  const geometry = new BufferGeometry();
  for (const { name, size, values } of columns)
    geometry.setAttribute(
      name,
      name === 'skinIndex'
        ? new Uint16BufferAttribute(values, size)
        : new Float32BufferAttribute(values, size),
    );
  return geometry.setIndex(tris);
}

function centroid(vertices: readonly number[], points: readonly Vector3[]): Vector3 {
  const sum = new Vector3();
  for (const v of vertices) sum.add(points[v]!);
  return sum.divideScalar(vertices.length);
}

/** Triangles (three vertex numbers each) grouped into connected pieces; same place, same vertex. */
function islands(points: readonly Vector3[], index: BufferAttribute): number[][] {
  const first = new Map<string, number>();
  const parent = points.map((p, i) => {
    const key = p
      .toArray()
      .map((n) => n.toFixed(4))
      .join();
    if (!first.has(key)) first.set(key, i);
    return first.get(key)!;
  });
  const find = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]!]!;
    return i;
  };
  for (let i = 0; i < index.count; i += 3) {
    parent[find(index.getX(i + 1))] = find(index.getX(i));
    parent[find(index.getX(i + 2))] = find(index.getX(i));
  }
  const groups = new Map<number, number[]>();
  for (let i = 0; i < index.count; i += 3) {
    const tri = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    const root = find(tri[0]!);
    const group = groups.get(root);
    if (group) group.push(...tri);
    else groups.set(root, tri);
  }
  return [...groups.values()];
}
