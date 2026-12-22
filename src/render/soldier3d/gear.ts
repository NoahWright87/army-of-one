/**
 * The first pieces of kit, built from simple shapes: enough to judge pose, size and layering.
 * Each is a stand-in for a real model. Guns are in soldier axes with the trigger at the origin.
 */
import {
  BoxGeometry,
  CylinderGeometry,
  Group,
  LatheGeometry,
  Mesh,
  MeshLambertMaterial,
  Vector2,
  Vector3,
  type BufferGeometry,
} from 'three';

/** Where the game may repaint a part: the red and green channels of a layer's color mask. */
export type PaintRegion = 'primary' | 'secondary' | null;

export interface Paint {
  color: number;
  region: PaintRegion;
}

/** Guide colors from docs/art/STYLE-BIBLE.md. */
export const PAINT = {
  uniform: { color: 0x6b7a44, region: 'primary' },
  cuff: { color: 0xa59a6b, region: 'secondary' },
  skin: { color: 0xc89a74, region: null },
  boot: { color: 0x5a3e26, region: null },
  sole: { color: 0x38281a, region: null },
  vest: { color: 0xa08a58, region: null },
  webbing: { color: 0xb8a672, region: 'secondary' },
  helmet: { color: 0x5c6a3b, region: 'primary' },
  metal: { color: 0x50565c, region: null },
  wood: { color: 0x7d5433, region: null },
} satisfies Record<string, Paint>;

export function painted(geometry: BufferGeometry, paint: Paint): Mesh {
  const mesh = new Mesh(geometry, new MeshLambertMaterial({ color: paint.color }));
  mesh.userData.region = paint.region;
  return mesh;
}

type Triple = [number, number, number];

function box(size: Triple, at: Triple, paint: Paint): Mesh {
  const mesh = painted(new BoxGeometry(...size), paint);
  mesh.position.set(...at);
  return mesh;
}

/** A tube along +x from `from` to `to`. */
function tube(radius: number, from: number, to: number, y: number, paint: Paint): Mesh {
  const mesh = painted(new CylinderGeometry(radius, radius, to - from, 12), paint);
  mesh.rotation.z = Math.PI / 2;
  mesh.position.set((from + to) / 2, y, 0);
  return mesh;
}

export interface Grip {
  at: Vector3;
  /** Wrist to knuckles, and out of the palm. */
  fingers: Vector3;
  palm: Vector3;
}

export interface Gun {
  object: Group;
  trigger: Grip;
  support: Grip;
}

/** Short and chunky on purpose: true length would run off the standing sprite. */
export function buildRifle(): Gun {
  const object = new Group();
  object.add(
    box([0.17, 0.085, 0.045], [-0.15, -0.035, 0], PAINT.wood),
    box([0.025, 0.1, 0.048], [-0.245, -0.035, 0], PAINT.metal),
    box([0.1, 0.05, 0.042], [-0.03, -0.01, 0], PAINT.wood),
    box([0.17, 0.055, 0.05], [0.07, 0.015, 0], PAINT.metal),
    box([0.05, 0.1, 0.035], [0.08, -0.06, 0], PAINT.metal),
    box([0.2, 0.06, 0.06], [0.25, 0, 0], PAINT.wood),
    tube(0.018, 0.3, 0.45, 0.02, PAINT.metal),
    tube(0.022, 0.41, 0.46, 0.02, PAINT.metal),
    box([0.012, 0.035, 0.01], [0.4, 0.045, 0], PAINT.metal),
    box([0.03, 0.015, 0.045], [0.09, 0.03, 0.04], PAINT.metal),
  );
  return {
    object,
    trigger: {
      at: new Vector3(-0.03, -0.02, 0.02),
      fingers: new Vector3(0.9, -0.1, -0.35),
      palm: new Vector3(-0.3, 0, -1),
    },
    support: {
      at: new Vector3(0.21, -0.04, 0),
      fingers: new Vector3(0.75, 0.15, 0.65),
      palm: new Vector3(0, 1, 0),
    },
  };
}

/** Sits on the head with its opening at the origin. */
export function buildHelmet(): Group {
  const profile = [
    [0.172, -0.012],
    [0.176, 0],
    [0.16, 0.012],
    [0.152, 0.05],
    [0.135, 0.092],
    [0.1, 0.13],
    [0.055, 0.15],
    [0, 0.156],
  ].map(([r, y]) => new Vector2(r, y));
  const shell = painted(new LatheGeometry(profile, 40), PAINT.helmet);
  const band = painted(new CylinderGeometry(0.157, 0.162, 0.02, 40, 1, true), PAINT.webbing);
  band.position.y = 0.026;
  const object = new Group();
  object.add(shell, band);
  object.scale.set(1.1, 1, 0.98);
  return object;
}

/** Pouches and straps riding on the chest bone; the vest's shell is grown from the body mesh. */
export function buildVestKit(): Group {
  const object = new Group();
  object.add(
    // A small pack across the back, with its straps.
    box([0.1, 0.24, 0.25], [-0.19, 0.03, 0], PAINT.vest),
    box([0.104, 0.244, 0.026], [-0.191, 0.03, -0.07], PAINT.webbing),
    box([0.104, 0.244, 0.026], [-0.191, 0.03, 0.07], PAINT.webbing),
    // Ammunition pouches across the front.
    ...[-0.1, 0, 0.1].map((z) => box([0.06, 0.1, 0.08], [0.16, -0.04, z], PAINT.webbing)),
  );
  return object;
}
