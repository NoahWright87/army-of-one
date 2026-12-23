/**
 * The first pieces of kit, built from simple shapes: enough to judge pose, size and layering.
 * Each is a stand-in for a real model. Guns are in soldier axes with the trigger at the origin.
 */
import {
  BoxGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  LatheGeometry,
  Mesh,
  MeshLambertMaterial,
  Shape,
  Vector2,
  Vector3,
  type BufferGeometry,
  type Material,
  type Object3D,
} from 'three';
import type { PaintSlot } from '../../content/army-colors';
import type { GunId, HelmetId } from '../../content/soldier-gear';

/** Paint is either fixed, or an army color slot at some brightness (1 is the color as picked). */
export type Paint = { color: number } | { slot: PaintSlot; light: number };

/** Guide colors from docs/art/STYLE-BIBLE.md. */
export const PAINT = {
  uniform: { slot: 'primary', light: 1 },
  helmet: { slot: 'primary', light: 0.86 },
  cuff: { slot: 'secondary', light: 0.92 },
  webbing: { slot: 'secondary', light: 1 },
  patch: { slot: 'tertiary', light: 1 },
  skin: { color: 0xc89a74 },
  boot: { color: 0x5a3e26 },
  sole: { color: 0x38281a },
  vest: { color: 0xa08a58 },
  metal: { color: 0x50565c },
  wood: { color: 0x7d5433 },
  gunmetal: { color: 0x474d53 },
  black: { color: 0x2e3236 },
  steel: { color: 0x666d74 },
  stock: { color: 0x6b5a3a },
  glass: { color: 0x7fa6b8 },
} as const satisfies Record<string, Paint>;

/** The name a part of `gear.glb` gives its material. */
const FILE_PAINT: Record<string, Paint> = {
  gunmetal: PAINT.gunmetal,
  black: PAINT.black,
  steel: PAINT.steel,
  stock: PAINT.stock,
  glass: PAINT.glass,
  shell: PAINT.helmet,
};

export function paintMaterial(paint: Paint): MeshLambertMaterial {
  return new MeshLambertMaterial('color' in paint ? { color: paint.color } : {});
}

export function painted(geometry: BufferGeometry, paint: Paint): Mesh {
  const mesh = new Mesh(geometry, paintMaterial(paint));
  mesh.userData.paint = paint;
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
  /** Part of `object`, if it comes out. */
  magazine: Object3D | null;
  /** How far the muzzle is ahead of the trigger. */
  muzzle: number;
  trigger: Grip;
  support: Grip;
  /** Where the left hand goes to load, and which way it pulls out from there. */
  reload: Grip & { pull: Vector3 };
}

const v = (x: number, y: number, z: number): Vector3 => new Vector3(x, y, z);

const TRIGGER_HAND: Grip = {
  at: v(-0.03, -0.02, 0.02),
  fingers: v(0.9, -0.1, -0.35),
  palm: v(-0.3, 0, -1),
};
const underneath = (x: number, y: number): Grip => ({
  at: v(x, y, 0),
  fingers: v(0.75, 0.15, 0.65),
  palm: v(0, 1, 0),
});
/** Holding a magazine from below, to draw it straight down. */
const magazineGrip = (x: number, y: number): Gun['reload'] => ({
  at: v(x, y, 0),
  fingers: v(0.55, 0.45, 0.7),
  palm: v(0.1, 1, -0.2),
  pull: v(0, -0.13, 0),
});

/** Short and chunky on purpose: true length would run off the standing sprite. */
function buildRifle(): Gun {
  const magazine = box([0.05, 0.1, 0.035], [0.08, -0.06, 0], PAINT.metal);
  const object = new Group();
  object.add(
    box([0.17, 0.085, 0.045], [-0.15, -0.035, 0], PAINT.wood),
    box([0.025, 0.1, 0.048], [-0.245, -0.035, 0], PAINT.metal),
    box([0.1, 0.05, 0.042], [-0.03, -0.01, 0], PAINT.wood),
    box([0.17, 0.055, 0.05], [0.07, 0.015, 0], PAINT.metal),
    magazine,
    box([0.2, 0.06, 0.06], [0.25, 0, 0], PAINT.wood),
    tube(0.018, 0.3, 0.45, 0.02, PAINT.metal),
    tube(0.022, 0.41, 0.46, 0.02, PAINT.metal),
    box([0.012, 0.035, 0.01], [0.4, 0.045, 0], PAINT.metal),
    box([0.03, 0.015, 0.045], [0.09, 0.03, 0.04], PAINT.metal),
  );
  return {
    object,
    magazine,
    muzzle: 0.46,
    trigger: TRIGGER_HAND,
    support: underneath(0.21, -0.04),
    reload: magazineGrip(0.08, -0.1),
  };
}

/** Everything there is to hold or wear. `file` is the scene of `gear.glb`. */
export function buildGear(file: Object3D): {
  guns: Record<GunId, Gun>;
  helmets: Record<HelmetId, Group>;
} {
  const piece = (name: string): Group => {
    const source = file.getObjectByName(name);
    if (!source) throw new Error(`The gear file has no "${name}"`);
    const group = new Group();
    source.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      const { name: material } = o.material as Material;
      const paint = FILE_PAINT[material];
      if (!paint) throw new Error(`No paint for "${material}"`);
      group.add(painted(o.geometry as BufferGeometry, paint));
    });
    return group;
  };
  const gun = (name: string, rest: Omit<Gun, 'object' | 'magazine'>): Gun => {
    const object = piece(name);
    const magazine = file.getObjectByName(`${name}_magazine`) ? piece(`${name}_magazine`) : null;
    if (magazine) object.add(magazine);
    return { object, magazine, ...rest };
  };
  const riot = piece('riot');
  riot.add(star(0.165));
  return {
    guns: {
      rifle: buildRifle(),
      carbine: gun('carbine', {
        muzzle: 0.47,
        trigger: TRIGGER_HAND,
        support: underneath(0.21, 0.03),
        reload: magazineGrip(0.12, -0.1),
      }),
      smg: gun('smg', {
        muzzle: 0.34,
        trigger: TRIGGER_HAND,
        support: underneath(0.2, 0.055),
        reload: magazineGrip(0.125, -0.1),
      }),
      sniper: gun('sniper', {
        muzzle: 0.59,
        trigger: TRIGGER_HAND,
        support: underneath(0.21, -0.005),
        // Loaded from above, a round at a time.
        reload: {
          at: v(0.035, 0.065, 0),
          fingers: v(0.5, -0.2, 0.8),
          palm: v(0, -1, 0),
          pull: v(0, 0.08, 0),
        },
      }),
    },
    helmets: { pot: buildHelmet(), riot },
  };
}

/** A flat star for the top of a helmet, where the game's camera sees it. */
function star(height: number): Mesh {
  const points = Array.from({ length: 10 }, (_, i) => {
    const r = i % 2 ? 0.026 : 0.062;
    const a = (i / 10) * Math.PI * 2;
    return new Vector2(Math.cos(a) * r, Math.sin(a) * r);
  });
  const geometry = new ExtrudeGeometry(new Shape(points), { depth: 0.012, bevelEnabled: false });
  const mesh = painted(geometry, PAINT.patch);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = height - 0.012;
  return mesh;
}

/** Sits on the head with its opening at the origin. */
function buildHelmet(): Group {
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
  object.add(shell, band, star(0.162));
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
    // A badge on the back of the pack (seen when prone) and its flap (seen when standing).
    box([0.01, 0.07, 0.07], [-0.243, 0.05, 0], PAINT.patch),
    box([0.05, 0.01, 0.07], [-0.2, 0.152, 0], PAINT.patch),
    // Ammunition pouches across the front.
    ...[-0.1, 0, 0.1].map((z) => box([0.06, 0.1, 0.08], [0.16, -0.04, z], PAINT.webbing)),
  );
  return object;
}
