/** The posable soldier: a CC0 mannequin, dressed, with named parts for the sprite layers. */
import {
  Bone,
  type BufferAttribute,
  Group,
  MeshLambertMaterial,
  Quaternion,
  SkinnedMesh,
  Vector3,
  type AnimationClip,
  type BufferGeometry,
  type Interpolant,
  type Object3D,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import animationsUrl from '../../../assets/models/quaternius/animations.glb?url';
import mannequinUrl from '../../../assets/models/quaternius/mannequin.glb?url';
import { SOLDIER_CLIPS, type SoldierClipId } from '../../content/soldier-clips';
import {
  SOLDIER_POSES,
  type Facing,
  type LegPose,
  type SoldierPose,
} from '../../content/soldier-poses';
import {
  PAINT,
  buildHelmet,
  buildRifle,
  buildVestKit,
  type Grip,
  type Gun,
  type Paint,
} from './gear';
import { basis, bendLimb, turn, vec } from './pose-math';

export type RigPart = 'body' | 'arms' | 'vest' | 'gun' | 'helmet';

const UP = new Vector3(0, 1, 0);
const DOWN = new Vector3(0, -1, 0);
const FORWARD = new Vector3(1, 0, 0);
const BACK = new Vector3(-1, 0, 0);

interface Rest {
  at: Vector3;
  turn: Quaternion;
  local: { position: Vector3; quaternion: Quaternion };
}

interface Clip {
  seconds: number;
  tracks: { bone: Bone; part: 'position' | 'quaternion'; at: Interpolant }[];
}

/** Room past the outermost joint for hands, boots, helmet and gear, in metres. */
const BULK = 0.24;

export class SoldierRig {
  readonly root = new Group();
  readonly parts: Record<RigPart, Object3D[]> = {
    body: [],
    arms: [],
    vest: [],
    gun: [],
    helmet: [],
  };
  private readonly bones = new Map<string, Bone>();
  private readonly rest = new Map<string, Rest>();
  private readonly gun: Gun = buildRifle();
  private readonly helmet = buildHelmet();
  private readonly vestKit = buildVestKit();

  private readonly clips = new Map<string, Clip>();
  /** Where the rifle sits relative to the chest joint when standing. */
  private readonly carry = new Vector3();

  static async load(): Promise<SoldierRig> {
    const loader = new GLTFLoader();
    const [body, moves] = await Promise.all([
      loader.loadAsync(mannequinUrl),
      loader.loadAsync(animationsUrl),
    ]);
    return new SoldierRig(body.scene, moves.animations);
  }

  private constructor(model: Group, animations: readonly AnimationClip[]) {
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
    for (const mesh of source) this.dress(mesh);

    this.root.add(this.gun.object, this.helmet, this.vestKit);
    this.parts.gun.push(this.gun.object);
    this.parts.helmet.push(this.helmet);
    this.parts.vest.push(this.vestKit);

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
    this.carry.copy(vec(SOLDIER_POSES.standing.gun.at)).sub(this.at('spine_03'));
  }

  /**
   * Dress the bare mannequin. It is built from separate solid pieces (upper arm, chest, thigh…),
   * so clothing is given out piece by piece and hems follow the pieces' own clean edges.
   */
  private dress(mesh: SkinnedMesh): void {
    const { position } = mesh.geometry.attributes;
    const index = mesh.geometry.index;
    if (!position || !index) throw new Error('Unexpected mannequin');
    const points = Array.from({ length: position.count }, (_, i) =>
      new Vector3().fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld),
    );
    const pieces = new Map<string, { part: RigPart; paint: Paint; grow: number; tris: number[] }>();
    const put = (part: RigPart, paint: Paint, grow: number, tri: number[]): void => {
      const key = `${part}:${paint.color}:${grow}`;
      let piece = pieces.get(key);
      if (!piece) pieces.set(key, (piece = { part, paint, grow, tris: [] }));
      piece.tris.push(...tri);
    };
    const wrist = Math.abs(this.restOf('hand_r').at.z);
    const collar = this.restOf('neck_01').at.y + 0.03;
    const ankle = this.restOf('foot_r').at.y;
    const waist = this.restOf('spine_01').at.y + 0.03;
    for (const island of islands(points, index)) {
      const mid = centroid(island, points);
      const isArm = Math.abs(mid.z) > 0.2;
      for (let i = 0; i < island.length; i += 3) {
        const tri = island.slice(i, i + 3);
        const at = centroid(tri, points);
        const out = Math.abs(at.z);
        if (isArm && Math.abs(mid.z) > wrist) put('arms', PAINT.skin, 0.006, tri);
        else if (isArm) put('arms', out > wrist - 0.05 ? PAINT.cuff : PAINT.uniform, 0.02, tri);
        else if (at.y > collar) put('body', PAINT.skin, 0, tri);
        else if (mid.y < ankle) put('body', at.y < 0.012 ? PAINT.sole : PAINT.boot, 0.018, tri);
        else if (at.y < 0.2) put('body', PAINT.boot, 0.018, tri);
        else {
          put('body', PAINT.uniform, 0.02, tri);
          if (mid.y > waist) put('vest', PAINT.vest, 0.038, tri);
        }
      }
    }
    for (const { part, paint, grow, tris } of pieces.values()) {
      const piece = new SkinnedMesh(
        shell(mesh.geometry, tris, grow),
        new MeshLambertMaterial({ color: paint.color }),
      );
      piece.userData.region = paint.region;
      piece.frustumCulled = false;
      mesh.parent!.add(piece);
      piece.bind(mesh.skeleton, mesh.bindMatrix);
      this.parts[part].push(piece);
    }
    mesh.removeFromParent();
  }

  show(part: RigPart, visible: boolean): void {
    for (const o of this.parts[part]) o.visible = visible;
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
    return this.clip(id).seconds;
  }

  /** Strike the pose a clip has at `seconds`, with both hands on the rifle if `armed`. */
  applyClip(id: SoldierClipId, seconds: number, armed: boolean): void {
    this.reset();
    const clip = this.clip(id);
    const time = Math.min(Math.max(seconds, 0), clip.seconds);
    for (const { bone, part, at } of clip.tracks) {
      bone[part].fromArray(at.evaluate(time) as unknown as number[]);
      if (part === 'quaternion') bone.quaternion.normalize();
    }
    this.root.updateMatrixWorld(true);
    if (armed) this.holdRifle(SOLDIER_CLIPS[id].rifle === 'aim');
    this.wearHeadAndVest(this.turnOf('Head'), this.turnOf('spine_03'));
    this.root.updateMatrixWorld(true);
  }

  private holdRifle(aim: boolean): void {
    const standing = SOLDIER_POSES.standing;
    const ready = facingTurn(standing.chest);
    if (aim) this.setTorso(this.turnOf('pelvis'), ready, facingTurn(standing.head));
    // How far the chest has turned from the standing pose; the gun turns with it.
    const swing = this.turnOf('spine_03').multiply(ready.invert());
    const gun = this.gun.object;
    gun.position.copy(this.carry).applyQuaternion(swing).add(this.at('spine_03'));
    gun.quaternion.copy(swing).multiply(basis(vec(standing.gun.forward), UP));
    this.arm('r', this.gun.trigger, vec(standing.elbows.right).applyQuaternion(swing));
    this.arm('l', this.gun.support, vec(standing.elbows.left).applyQuaternion(swing));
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
      const muzzle = new Vector3(0.48, 0, 0).applyMatrix4(this.gun.object.matrixWorld);
      reach = Math.max(reach, Math.abs(muzzle.x), Math.abs(muzzle.z));
    }
    return { reach, low };
  }

  apply(pose: SoldierPose): void {
    this.reset();
    const chest = facingTurn(pose.chest);
    const pelvis = facingTurn(pose.pelvis);
    const head = facingTurn(pose.head);
    this.place('pelvis', vec(pose.pelvis.at));
    this.setTurn('pelvis', pelvis);
    this.setTorso(pelvis, chest, head);
    this.wearHeadAndVest(head, chest);

    this.leg('l', pose.legs.left);
    this.leg('r', pose.legs.right);

    const gun = this.gun.object;
    gun.position.copy(vec(pose.gun.at));
    gun.quaternion.copy(basis(vec(pose.gun.forward), UP));
    this.arm('r', this.gun.trigger, vec(pose.elbows.right));
    this.arm('l', this.gun.support, vec(pose.elbows.left));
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

  private wearHeadAndVest(head: Quaternion, chest: Quaternion): void {
    this.helmet.quaternion.copy(head);
    this.helmet.position
      .copy(this.at('Head'))
      .add(new Vector3(0.015, 0.125, 0).applyQuaternion(head));
    this.vestKit.quaternion.copy(chest);
    this.vestKit.position.copy(this.at('spine_03'));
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

  private arm(side: 'l' | 'r', grip: Grip, elbow: Vector3): void {
    const q = this.gun.object.quaternion;
    const fingers = grip.fingers.clone().applyQuaternion(q).normalize();
    const palm = grip.palm.clone().applyQuaternion(q).normalize();
    const wrist = grip.at
      .clone()
      .applyQuaternion(q)
      .add(this.gun.object.position)
      .addScaledVector(fingers, -0.085)
      .addScaledVector(palm, -0.035);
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
