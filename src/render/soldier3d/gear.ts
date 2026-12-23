/**
 * The first pieces of kit, built from simple shapes: enough to judge pose, size and layering.
 * Each is a stand-in for a real model. Guns are in soldier axes with the trigger at the origin.
 */
import {
  BoxGeometry,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  LatheGeometry,
  Mesh,
  MeshLambertMaterial,
  Shape,
  TorusGeometry,
  Vector2,
  Vector3,
  type BufferGeometry,
  type Material,
  type Object3D,
} from 'three';
import type { PaintSlot } from '../../content/army-colors';
import type { GunId, HelmetId } from '../../content/soldier-gear';
import { buildBeret, buildCutaway, buildHood, buildRidged } from './armor';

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
  brass: { color: 0xc09a45 },
  rocket: { color: 0x59613f },
  hot: { color: 0xc8642e },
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

export function box(size: Triple, at: Triple, paint: Paint): Mesh {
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

// Simple stand-ins, like the rifle, drawn to read from above.

function buildShotgun(): Gun {
  const shell = box([0.055, 0.03, 0.03], [0.09, -0.05, 0], PAINT.hot);
  const object = new Group();
  object.add(
    box([0.2, 0.09, 0.05], [-0.16, -0.035, 0], PAINT.wood),
    box([0.2, 0.06, 0.055], [0.05, 0.01, 0], PAINT.gunmetal),
    shell,
    tube(0.026, 0.14, 0.45, 0.025, PAINT.steel),
    tube(0.02, 0.14, 0.38, -0.015, PAINT.gunmetal),
    box([0.13, 0.055, 0.075], [0.25, -0.012, 0], PAINT.wood),
  );
  return {
    object,
    magazine: shell,
    muzzle: 0.45,
    trigger: TRIGGER_HAND,
    support: underneath(0.23, -0.03),
    reload: magazineGrip(0.09, -0.08),
  };
}

function buildMachineGun(): Gun {
  const magazine = new Group();
  magazine.add(box([0.15, 0.13, 0.12], [0.07, -0.03, -0.1], PAINT.stock));
  // The belt, over the top where it shows.
  for (let i = 0; i < 4; i++)
    magazine.add(box([0.018, 0.022, 0.085], [0.025 + i * 0.03, 0.045, -0.055], PAINT.brass));
  const object = new Group();
  object.add(
    box([0.19, 0.09, 0.06], [-0.17, -0.02, 0], PAINT.black),
    box([0.29, 0.085, 0.085], [0.07, 0.005, 0], PAINT.gunmetal),
    magazine,
    tube(0.036, 0.2, 0.42, 0.015, PAINT.steel),
    tube(0.019, 0.42, 0.6, 0.015, PAINT.gunmetal),
    tube(0.028, 0.56, 0.61, 0.015, PAINT.black),
  );
  for (const side of [-1, 1]) {
    const leg = box([0.2, 0.018, 0.022], [0.47, -0.02, side * 0.075], PAINT.black);
    leg.rotation.y = -side * 0.75;
    object.add(leg);
  }
  return {
    object,
    magazine,
    muzzle: 0.61,
    trigger: TRIGGER_HAND,
    support: underneath(0.26, -0.03),
    reload: { ...magazineGrip(0.07, -0.1), at: v(0.07, -0.09, -0.12), pull: v(0, -0.08, -0.12) },
  };
}

/** On the shoulder; the rocket goes in at the front, where the left hand reaches. */
function buildBazooka(): Gun {
  const magazine = new Group();
  magazine.add(
    tube(0.036, 0.36, 0.56, 0.085, PAINT.rocket),
    tube(0.02, 0.55, 0.62, 0.085, PAINT.hot),
  );
  const object = new Group();
  object.add(
    tube(0.055, -0.5, 0.45, 0.085, PAINT.rocket),
    tube(0.07, -0.54, -0.44, 0.085, PAINT.black),
    tube(0.065, 0.4, 0.47, 0.085, PAINT.black),
    box([0.03, 0.09, 0.035], [0, -0.01, 0], PAINT.wood),
    box([0.06, 0.07, 0.03], [0.12, 0.13, -0.07], PAINT.black),
    magazine,
  );
  return {
    object,
    magazine,
    muzzle: 0.62,
    trigger: TRIGGER_HAND,
    support: underneath(0.23, 0.01),
    reload: { ...magazineGrip(0.5, 0.04), pull: v(0.1, 0, 0) },
  };
}

function buildFlamethrower(): Gun {
  const magazine = tube(0.05, 0.03, 0.22, -0.07, PAINT.hot);
  const object = new Group();
  object.add(
    box([0.16, 0.08, 0.05], [-0.14, -0.03, 0], PAINT.black),
    box([0.14, 0.06, 0.06], [0.03, 0.01, 0], PAINT.gunmetal),
    magazine,
    tube(0.026, 0.1, 0.46, 0.025, PAINT.steel),
    tube(0.045, 0.42, 0.53, 0.025, PAINT.black),
    tube(0.028, 0.53, 0.55, 0.025, PAINT.hot),
    tube(0.018, -0.3, 0.05, 0.06, PAINT.black),
  );
  return {
    object,
    magazine,
    muzzle: 0.55,
    trigger: TRIGGER_HAND,
    support: underneath(0.3, -0.01),
    reload: magazineGrip(0.12, -0.13),
  };
}

/** The left hand holds the shield up in front, the right a pistol past its edge. */
function buildShield(): Gun {
  const object = new Group();
  const plate = painted(
    new CylinderGeometry(0.62, 0.62, 0.95, 20, 1, true, Math.PI / 2 - 0.55, 1.1),
    PAINT.steel,
  );
  (plate.material as MeshLambertMaterial).side = DoubleSide;
  plate.position.set(-0.26, -0.3, -0.12);
  const rim = painted(new TorusGeometry(0.62, 0.02, 6, 24, 1.1), PAINT.black);
  rim.rotation.x = Math.PI / 2;
  rim.rotation.z = -0.55;
  rim.position.set(-0.26, 0.175, -0.12);
  const magazine = box([0.03, 0.07, 0.025], [-0.01, -0.06, 0], PAINT.metal);
  object.add(
    plate,
    rim,
    box([0.02, 0.16, 0.02], [0.27, -0.02, -0.16], PAINT.black),
    box([0.03, 0.09, 0.03], [-0.01, -0.03, 0], PAINT.black),
    magazine,
    box([0.17, 0.038, 0.034], [0.06, 0.03, 0], PAINT.gunmetal),
  );
  return {
    object,
    magazine,
    muzzle: 0.38,
    trigger: TRIGGER_HAND,
    support: { at: v(0.25, 0, -0.16), fingers: v(0.6, 0.1, 0.75), palm: v(1, 0, -0.2) },
    reload: magazineGrip(-0.01, -0.1),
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
      shotgun: buildShotgun(),
      mg: buildMachineGun(),
      bazooka: buildBazooka(),
      flamethrower: buildFlamethrower(),
      shield: buildShield(),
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
    helmets: {
      beret: buildBeret(),
      cutaway: buildCutaway(),
      ridged: buildRidged(),
      hood: buildHood(),
      pot: buildHelmet(),
      riot,
    },
  };
}

/** A flat star for the top of a helmet, where the game's camera sees it. */
export function star(height: number): Mesh {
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
