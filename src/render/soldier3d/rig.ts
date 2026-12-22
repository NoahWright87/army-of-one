/** The posable soldier: a CC0 mannequin, dressed, with named parts for the sprite layers. */
import {
  Bone,
  type BufferAttribute,
  Group,
  MeshLambertMaterial,
  Quaternion,
  SkinnedMesh,
  Vector3,
  type BufferGeometry,
  type Object3D,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import mannequinUrl from '../../../assets/models/quaternius/mannequin.glb?url';
import type { Facing, LegPose, SoldierPose } from '../../content/soldier-poses';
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
}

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

  static async load(): Promise<SoldierRig> {
    const gltf = await new GLTFLoader().loadAsync(mannequinUrl);
    return new SoldierRig(gltf.scene);
  }

  private constructor(model: Group) {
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
        });
      }
    });
    for (const mesh of source) this.dress(mesh);

    this.root.add(this.gun.object, this.helmet, this.vestKit);
    this.parts.gun.push(this.gun.object);
    this.parts.helmet.push(this.helmet);
    this.parts.vest.push(this.vestKit);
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

  apply(pose: SoldierPose): void {
    const chest = facingTurn(pose.chest);
    const pelvis = facingTurn(pose.pelvis);
    const head = facingTurn(pose.head);
    this.place('pelvis', vec(pose.pelvis.at));
    this.setTurn('pelvis', pelvis);
    this.setTurn('spine_01', pelvis.clone().slerp(chest, 1 / 3));
    this.setTurn('spine_02', pelvis.clone().slerp(chest, 2 / 3));
    this.setTurn('spine_03', chest);
    this.setTurn('neck_01', chest.clone().slerp(head, 0.5));
    this.setTurn('Head', head);
    this.setTurn('clavicle_l', chest);
    this.setTurn('clavicle_r', chest);

    this.helmet.quaternion.copy(head);
    this.helmet.position
      .copy(this.at('Head'))
      .add(new Vector3(0.015, 0.125, 0).applyQuaternion(head));
    this.vestKit.quaternion.copy(chest);
    this.vestKit.position.copy(this.at('spine_03'));

    this.leg('l', pose.legs.left);
    this.leg('r', pose.legs.right);

    const gun = this.gun.object;
    gun.position.copy(vec(pose.gun.at));
    gun.quaternion.copy(basis(vec(pose.gun.forward), UP));
    this.arm('r', this.gun.trigger, vec(pose.elbows.right));
    this.arm('l', this.gun.support, vec(pose.elbows.left));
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
