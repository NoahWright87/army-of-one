/**
 * Stand-ins for the vehicles, from simple shapes: enough to tell the bodies and weapons apart from
 * above and to have something to replace. Meters, +x ahead, +y up, +z right, middle at the origin.
 * To put in a real model, return it from `hull` or `gun` with `userData.paint` on its meshes.
 */
import {
  CapsuleGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  Mesh,
  Shape,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from 'three';
import type { VehicleRoleId } from '../../contracts/mission';
import type { BodyId, Rig, VehicleWeaponId } from '../../content/loadouts';
import { VEHICLE_LOOKS } from '../../content/vehicle-pack';
import {
  PAINT,
  box,
  buildLightMachineGun,
  buildMachineGun,
  painted,
  paintMaterial,
  tube,
  type Paint,
} from './gear';

type Triple = [number, number, number];

const paint = (slot: 'primary' | 'secondary' | 'tertiary', light = 1): Paint => ({ slot, light });
const HULL = paint('primary', 0.95);
const RAISED = paint('primary', 1.12);
const SUNK = paint('primary', 0.7);
const TRIM = paint('secondary', 0.95);
const MARK = paint('tertiary');
const RUBBER: Paint = { color: 0x2b2a29 };
const TREAD: Paint = { color: 0x4d4a46 };
const TRACK: Paint = { color: 0x35322f };
const LEATHER: Paint = { color: 0x7a4a2c };
const LAMP: Paint = { color: 0xe6dcb0 };

function can(radius: number, height: number, at: Triple, p: Paint, sides = 20): Mesh {
  const mesh = painted(new CylinderGeometry(radius, radius, height, sides), p);
  mesh.position.set(...at);
  return mesh;
}
function ball(size: Triple, at: Triple, p: Paint): Mesh {
  const mesh = painted(new SphereGeometry(1, 20, 14), p);
  mesh.scale.set(...size);
  mesh.position.set(...at);
  return mesh;
}
function limb(from: Triple, to: Triple, radius: number, p: Paint): Mesh {
  const [a, b] = [new Vector3(...from), new Vector3(...to)];
  const along = b.clone().sub(a);
  const mesh = painted(new CapsuleGeometry(radius, along.length(), 4, 10), p);
  mesh.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), along.clone().normalize());
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  return mesh;
}
/** The army's star, lying flat. */
function star(radius: number, at: Triple): Mesh {
  const shape = new Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? radius * 0.42 : radius;
    const turn = (i / 10) * Math.PI * 2;
    shape[i ? 'lineTo' : 'moveTo'](Math.cos(turn) * r, Math.sin(turn) * r);
  }
  const mesh = painted(new ExtrudeGeometry(shape, { depth: 0.008, bevelEnabled: false }), MARK);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(...at);
  return mesh;
}
/** Bars that travel along the top of a track or wheel; `roll` is 0 to 1 per loop. */
function treads(
  roll: number,
  pitch: number,
  [from, to]: [number, number],
  y: number,
  z: number,
  width: number,
): Mesh[] {
  const bars: Mesh[] = [];
  for (let x = Math.floor(from / pitch) * pitch + roll * pitch; x < to; x += pitch)
    if (x - 0.022 > from && x + 0.022 < to) bars.push(box([0.044, 0.02, width], [x, y, z], TREAD));
  return bars;
}
/** Someone sitting, arms out to `hands`. */
function rider(at: Triple, hands: readonly Triple[]): Mesh[] {
  const [x, y, z] = at;
  return [
    ball([0.11, 0.12, 0.2], [x, y, z], PAINT.uniform),
    ...hands.flatMap(([hx, hy, hz], i) => {
      const side = i ? 1 : -1;
      const elbow: Triple = [(x + hx) / 2, (y + hy) / 2 - 0.03, (z + hz) / 2 + side * 0.06];
      return [
        limb([x, y, z + side * 0.17], elbow, 0.045, PAINT.uniform),
        limb(elbow, [hx, hy, hz], 0.036, PAINT.uniform),
        ball([0.036, 0.034, 0.036], [hx, hy, hz], PAINT.skin),
      ];
    }),
    ball([0.135, 0.12, 0.12], [x + 0.02, y + 0.2, z], PAINT.helmet),
    star(0.05, [x + 0.02, y + 0.32, z]),
  ];
}

function tankHull(body: BodyId, roll: number): Mesh[] {
  const heavy = body === 'heavy';
  const half = heavy ? 1.08 : 0.98;
  const wide = heavy ? 0.3 : 0.22;
  const track = heavy ? 0.58 : 0.5;
  const pitch = VEHICLE_LOOKS.tank.rollMeters;
  const mesh = [
    ...[-1, 1].flatMap((side) => [
      box([half * 2, 0.42, wide], [0, 0.23, side * track], TRACK),
      ...treads(roll, pitch, [-half, half], 0.45, side * track, wide),
      // Mudguards cover the inner part of the tracks.
      box([half * 1.8, 0.03, 0.1], [0, 0.5, side * (track - wide / 2 + 0.02)], TRIM),
    ]),
    box([half * 1.72, 0.4, (track - wide / 2) * 2], [-0.04, 0.38, 0], HULL),
    box([0.5, 0.1, (track - wide / 2) * 1.75], [-half * 0.68, 0.6, 0], SUNK),
    ...[-0.16, -0.08, 0, 0.08, 0.16].map((x) =>
      box([0.035, 0.03, 0.5], [-half * 0.68 + x, 0.655, 0], PAINT.black),
    ),
    ...[-1, 1].flatMap((side) => [
      can(0.055, 0.03, [half * 0.86, 0.5, side * 0.27], LAMP),
      can(0.1, 0.04, [half * 0.56, 0.6, side * 0.17], RAISED),
      tubeAcross(0.055, 0.3, [-half * 0.98, 0.5, side * 0.18], TRIM),
    ]),
  ];
  const slope = box([0.34, 0.05, (track - wide / 2) * 1.95], [half * 0.86, 0.5, 0], RAISED);
  slope.rotation.z = -0.5;
  mesh.push(slope);
  if (heavy)
    for (const side of [-1, 1])
      for (const x of [-0.72, -0.24, 0.24, 0.72])
        mesh.push(box([0.42, 0.34, 0.06], [x, 0.36, side * (track + wide / 2 + 0.035)], RAISED));
  else mesh.push(box([0.24, 0.12, 0.34], [-half * 0.3, 0.63, 0], TRIM)); // a bedroll in the open
  return mesh;
}
function tubeAcross(radius: number, length: number, at: Triple, p: Paint): Mesh {
  const mesh = can(radius, length, at, p);
  mesh.rotation.x = Math.PI / 2;
  return mesh;
}

const CANNON_REACH: Partial<Record<VehicleWeaponId, number>> = { cannon: 1.28, lightCannon: 1.02 };

function cannon(weapon: VehicleWeaponId, recoil: number): (Mesh | Group)[] {
  const big = weapon === 'cannon';
  const size = big ? 0.4 : 0.32;
  const turret = can(size, 0.26, [0, 0.8, 0], HULL, 8);
  turret.rotation.y = Math.PI / 8;
  const roof = can(size * 0.84, 0.03, [0, 0.94, 0], RAISED, 8);
  roof.rotation.y = Math.PI / 8;
  const gun = new Group();
  const muzzle = CANNON_REACH[weapon]!;
  if (big)
    gun.add(
      tube(0.062, 0.25, 0.75, 0.82, HULL),
      tube(0.046, 0.7, muzzle - 0.06, 0.82, HULL),
      box([0.13, 0.09, 0.14], [muzzle - 0.065, 0.82, 0], PAINT.black),
      box([0.02, 0.095, 0.15], [muzzle - 0.09, 0.82, 0], PAINT.steel),
    );
  else
    gun.add(
      tube(0.042, 0.2, 0.55, 0.82, HULL),
      tube(0.027, 0.5, muzzle, 0.82, PAINT.gunmetal),
      tube(0.036, muzzle - 0.07, muzzle, 0.82, PAINT.black),
    );
  gun.position.x = -recoil * cannonRecoil(weapon);
  return [
    gun,
    turret,
    roof,
    box([0.16, 0.16, big ? 0.34 : 0.24], [size - 0.02, 0.82, 0], RAISED),
    box([0.2, 0.18, size * 1.35], [-size - 0.04, 0.82, 0], TRIM),
    can(0.14, 0.04, [-0.08, 0.97, 0.12], PAINT.black),
    ball([0.1, 0.05, 0.15], [-0.08, 0.98, 0.12], PAINT.uniform),
    ball([0.1, 0.1, 0.095], [-0.07, 1.07, 0.12], PAINT.helmet),
    star(big ? 0.11 : 0.08, [0.06, 0.96, -0.15]),
  ];
}

function truckHull(body: BodyId, roll: number): Mesh[] {
  const heavy = body === 'heavy';
  const pitch = VEHICLE_LOOKS.truck.rollMeters;
  const mesh = [
    ...[0.6, -0.62].flatMap((x) =>
      [-1, 1].flatMap((side) => {
        const z = side * (heavy ? 0.5 : 0.46);
        const wheel = tubeAcross(0.22, 0.17, [x, 0.22, z], RUBBER);
        return [wheel, ...treads(roll, pitch, [x - 0.17, x + 0.17], 0.42, z, 0.17)];
      }),
    ),
    box([1.8, 0.16, 0.7], [-0.02, 0.38, 0], SUNK),
    // Bonnet, with its louvres and lamps.
    box([0.46, 0.24, 0.6], [0.72, 0.52, 0], HULL),
    box([0.42, 0.03, 0.3], [0.71, 0.655, 0], RAISED),
    ...[0.6, 0.68, 0.76].map((x) => box([0.03, 0.02, 0.2], [x, 0.68, 0], PAINT.black)),
    ...[-1, 1].flatMap((side) => [
      box([0.42, 0.05, 0.16], [0.6, 0.5, side * 0.38], TRIM),
      box([0.4, 0.05, 0.16], [-0.62, 0.5, side * 0.38], TRIM),
      can(0.05, 0.05, [0.92, 0.6, side * 0.22], LAMP),
    ]),
    box([0.05, 0.12, 0.78], [0.985, 0.36, 0], PAINT.black),
    // The bed behind the gun, with its load.
    box([0.52, 0.05, 0.66], [-0.68, 0.5, 0], PAINT.wood),
    ...[-0.2, 0, 0.2].map((z) => box([0.52, 0.056, 0.015], [-0.68, 0.5, z], PAINT.sole)),
    ...[-1, 1].map((side) => box([0.56, 0.2, 0.05], [-0.68, 0.6, side * 0.35], HULL)),
    box([0.05, 0.2, 0.74], [-0.95, 0.6, 0], HULL),
    box([0.2, 0.18, 0.24], [-0.74, 0.61, -0.16], TRIM),
    can(0.075, 0.24, [-0.72, 0.64, 0.17], PAINT.rocket),
    // The ring the gun turns on.
    can(0.33, 0.04, [VEHICLE_LOOKS.truck.mount[0], 0.49, 0], SUNK, 28),
  ];
  const ring = painted(new TorusGeometry(0.3, 0.03, 8, 32), PAINT.steel);
  ring.rotation.x = Math.PI / 2;
  ring.position.set(VEHICLE_LOOKS.truck.mount[0], 0.52, 0);
  mesh.push(ring);
  if (heavy) {
    mesh.push(
      box([0.3, 0.06, 0.72], [0.34, 0.92, 0], RAISED), // an armored roof over the driver
      box([0.03, 0.32, 0.7], [0.5, 0.76, 0], HULL),
      star(0.1, [0.34, 0.955, 0]),
      ...[-1, 1].flatMap((side) => [
        box([0.86, 0.36, 0.05], [0.08, 0.62, side * 0.44], RAISED),
        box([0.4, 0.3, 0.05], [0.72, 0.58, side * 0.36], RAISED),
      ]),
      box([0.05, 0.3, 0.72], [1.05, 0.5, 0], RAISED),
      box([0.05, 0.05, 0.86], [1.09, 0.62, 0], PAINT.steel),
    );
  } else {
    const glass = box([0.02, 0.2, 0.6], [0.47, 0.76, 0], PAINT.glass);
    glass.rotation.z = 0.45;
    mesh.push(
      glass,
      box([0.03, 0.03, 0.64], [0.43, 0.86, 0], PAINT.black),
      ...rider(
        [0.27, 0.72, -0.17],
        [
          [0.42, 0.72, -0.27],
          [0.42, 0.72, -0.08],
        ],
      ),
      box([0.16, 0.08, 0.24], [0.26, 0.54, 0.17], LEATHER),
      star(0.09, [0.86, 0.675, 0]),
    );
  }
  return mesh;
}

/** How far ahead of the post its trigger is, and how far it kicks back. */
const MOUNTED = 0.15;
const MG_RECOIL = 0.04;
const cannonRecoil = (weapon: VehicleWeaponId): number => (weapon === 'cannon' ? 0.16 : 0.09);

/** Meters from the mount to the end of the barrel. */
export function mountMuzzle(
  vehicle: VehicleRoleId,
  weapon: VehicleWeaponId,
  recoil: number,
): number {
  if (vehicle === 'tank') return CANNON_REACH[weapon]! - recoil * cannonRecoil(weapon);
  const { muzzle } = weapon === 'mg' ? buildMachineGun() : buildLightMachineGun();
  return MOUNTED + muzzle - recoil * MG_RECOIL;
}

/** A machine gun on its post, and whoever fires it. */
function machineGun(weapon: VehicleWeaponId, recoil: number, height: number): (Mesh | Group)[] {
  const gun = (weapon === 'mg' ? buildMachineGun() : buildLightMachineGun()).object;
  gun.position.set(MOUNTED - recoil * MG_RECOIL, height, 0);
  return [
    can(0.05, 0.5, [0.17, height - 0.28, 0], PAINT.steel),
    gun,
    ...rider(
      [-0.13, height - 0.03, 0],
      [
        [0.26, height - 0.02, -0.07],
        [0.12, height - 0.02, 0.06],
      ],
    ),
    // A small shield on either side of the barrel.
    ...(weapon === 'mg'
      ? [-1, 1].map((side) => box([0.035, 0.26, 0.15], [0.4, height, side * 0.13], RAISED))
      : []),
  ];
}

function sidecarHull(body: BodyId, roll: number): Mesh[] {
  const heavy = body === 'heavy';
  const pitch = VEHICLE_LOOKS.sidecar.rollMeters;
  const [ahead, right] = VEHICLE_LOOKS.sidecar.mount;
  const bike = -0.27;
  const wheel = (x: number, z: number, r: number, w: number): Mesh[] => [
    tubeAcross(r, w, [x, r, z], RUBBER),
    ...treads(roll, pitch, [x - r * 0.8, x + r * 0.8], r * 1.94, z, w * 0.9),
  ];
  const mesh = [
    ...wheel(0.56, bike, 0.2, 0.1),
    ...wheel(-0.54, bike, 0.2, 0.11),
    ...wheel(-0.12, 0.6, 0.18, 0.1),
    box([0.24, 0.04, 0.13], [0.56, 0.42, bike], TRIM),
    box([0.26, 0.04, 0.15], [-0.56, 0.42, bike], TRIM),
    box([0.26, 0.04, 0.14], [-0.12, 0.38, 0.6], TRIM),
    box([0.7, 0.12, 0.1], [0, 0.34, bike], PAINT.gunmetal),
    ball([0.17, 0.1, 0.1], [0.14, 0.56, bike], HULL),
    ball([0.17, 0.05, 0.11], [-0.18, 0.55, bike], LEATHER),
    can(0.06, 0.1, [0.42, 0.56, bike], LAMP),
    limb([0.3, 0.66, bike - 0.24], [0.36, 0.64, bike], 0.02, PAINT.black),
    limb([0.36, 0.64, bike], [0.3, 0.66, bike + 0.2], 0.02, PAINT.black),
    limb([0.2, 0.3, bike], [0.2, 0.3, right], 0.025, PAINT.steel),
    limb([-0.3, 0.3, bike], [-0.3, 0.3, right], 0.025, PAINT.steel),
    ...rider(
      [-0.12, 0.78, bike],
      [
        [0.27, 0.68, bike - 0.2],
        [0.27, 0.68, bike + 0.16],
      ],
    ),
    // The tub, open where the gunner sits.
    ball([0.52, 0.2, 0.23], [ahead + 0.12, 0.34, right], HULL),
    can(0.17, 0.05, [ahead - 0.08, 0.5, right], PAINT.sole),
    star(0.08, [ahead + 0.44, 0.5, right]),
    box([0.14, 0.14, 0.3], [ahead - 0.42, 0.44, right], TRIM),
  ];
  if (heavy)
    mesh.push(
      box([0.05, 0.36, 0.5], [ahead + 0.6, 0.5, right], RAISED),
      box([0.66, 0.26, 0.045], [ahead + 0.16, 0.46, right + 0.23], RAISED),
      box([0.05, 0.34, 0.4], [0.44, 0.72, bike], RAISED),
      box([0.3, 0.22, 0.045], [0.02, 0.5, bike - 0.17], RAISED),
    );
  return mesh;
}

export function buildHull({ vehicle, body }: Rig, roll: number): Group {
  const build = { tank: tankHull, truck: truckHull, sidecar: sidecarHull }[vehicle];
  const group = new Group();
  group.add(...build(body, roll));
  return group;
}

/** Whatever turns with the aim, its pivot at the origin. `recoil`: 0 to 1. */
export function buildMount(vehicle: VehicleRoleId, weapon: VehicleWeaponId, recoil: number): Group {
  const group = new Group();
  group.add(
    ...(vehicle === 'tank'
      ? cannon(weapon, recoil)
      : machineGun(weapon, recoil, vehicle === 'truck' ? 1.05 : 0.8)),
  );
  return group;
}

const BURNT = [0x3a342f, 0x4b3b2f, 0x2a2725, 0x5a4331].map((color): Paint => ({ color }));

/** Everyone out, the gun hanging, the paint gone. */
export function buildWreck(rig: Rig): Group {
  const hull = buildHull(rig, 0);
  const mount = buildMount(rig.vehicle, rig.weapon, 0);
  const [ahead, right] = VEHICLE_LOOKS[rig.vehicle].mount;
  mount.position.set(ahead - 0.04, -0.06, right + 0.03);
  mount.rotation.set(0.06, 0.55, -0.1);
  const group = new Group();
  group.add(hull, mount);
  const crew = new Set<Paint>([PAINT.uniform, PAINT.helmet, PAINT.skin]);
  const gone: Mesh[] = [];
  let n = 0;
  group.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const own = o.userData.paint as Paint;
    if (crew.has(own) || own === MARK) return void gone.push(o);
    const burnt = BURNT[(n++ * 7) % BURNT.length]!;
    o.userData.paint = burnt;
    o.material = paintMaterial(burnt);
  });
  for (const mesh of gone) mesh.removeFromParent();
  for (const [x, z, r] of [
    [0.45, 0.1, 0.13],
    [-0.4, -0.16, 0.16],
    [-0.1, 0.24, 0.1],
  ] as const)
    group.add(can(r, 0.01, [x, 1.3, z], { color: 0x191716 }, 7));
  return group;
}
