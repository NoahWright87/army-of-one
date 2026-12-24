/**
 * The loadouts' gear, where the camera above can see it: mostly along the back, each in a spot of
 * its own so any two or three go together. Measured from the chest joint, in soldier axes. Boots
 * are clothing, so they are cut from the body in `rig.ts`.
 */
import { CylinderGeometry, Group, SphereGeometry, TorusGeometry, type Mesh } from 'three';
import type { WornId } from '../../content/soldier-gear';
import { PAINT, box, painted, type Paint } from './gear';

const CANVAS: Paint = { color: 0xb59d6a };
const WHITE: Paint = { color: 0xdedcd2 };
const RED: Paint = { color: 0xb3362c };
const GLASS: Paint = { color: 0x4f7a4a };

type Triple = [number, number, number];

function ball(size: Triple, at: Triple, paint: Paint): Mesh {
  const mesh = painted(new SphereGeometry(1, 20, 14), paint);
  mesh.scale.set(...size);
  mesh.position.set(...at);
  return mesh;
}

/** An upright cylinder. */
function can(radius: number, height: number, at: Triple, paint: Paint): Mesh {
  const mesh = painted(new CylinderGeometry(radius, radius, height, 18), paint);
  mesh.position.set(...at);
  return mesh;
}

function detector(): Mesh[] {
  const disc = painted(new TorusGeometry(0.075, 0.022, 8, 24), PAINT.black);
  disc.rotation.x = Math.PI / 2;
  disc.position.set(-0.42, 0.12, -0.17);
  return [
    disc,
    can(0.03, 0.03, [-0.42, 0.12, -0.17], PAINT.steel),
    box([0.36, 0.022, 0.022], [-0.2, 0.13, -0.17], PAINT.steel),
    box([0.07, 0.035, 0.035], [-0.05, 0.135, -0.17], PAINT.black),
  ];
}

function bandolier(): Mesh[] {
  // Over the left shoulder and down across the back.
  return Array.from({ length: 11 }, (_, i) => {
    const t = i / 10;
    const round = painted(new CylinderGeometry(0.012, 0.014, 0.075, 8), PAINT.brass);
    round.rotation.x = Math.PI / 2;
    round.rotation.z = 0.35;
    round.position.set(0.17 - t * 0.47, 0.225 - (t - 0.35) ** 2 * 0.25, -0.17 + t * 0.12);
    return round;
  });
}

const PIECES: Record<Exclude<WornId, 'boots'>, () => Mesh[]> = {
  frag: () =>
    [0, 1].flatMap((i) => [
      ball([0.042, 0.05, 0.042], [-0.12 - i * 0.095, -0.1, -0.255], PAINT.rocket),
      can(0.016, 0.03, [-0.12 - i * 0.095, -0.045, -0.255], PAINT.steel),
    ]),
  molotov: () => [
    can(0.042, 0.13, [-0.24, -0.06, 0.235], GLASS),
    can(0.018, 0.06, [-0.24, 0.03, 0.235], GLASS),
    ball([0.026, 0.03, 0.026], [-0.24, 0.065, 0.235], WHITE),
  ],
  sandbags: () => [
    ball([0.065, 0.06, 0.13], [-0.35, 0.02, 0.0], CANVAS),
    ball([0.06, 0.055, 0.12], [-0.34, 0.1, 0.0], CANVAS),
    box([0.135, 0.13, 0.014], [-0.345, 0.055, 0.05], PAINT.webbing),
    box([0.135, 0.13, 0.014], [-0.345, 0.055, -0.05], PAINT.webbing),
  ],
  medkit: () => [
    box([0.12, 0.2, 0.19], [-0.345, 0.04, 0.02], WHITE),
    box([0.035, 0.012, 0.12], [-0.345, 0.142, 0.02], RED),
    box([0.09, 0.012, 0.04], [-0.345, 0.142, 0.02], RED),
    box([0.012, 0.13, 0.04], [-0.407, 0.04, 0.02], RED),
    box([0.012, 0.04, 0.12], [-0.407, 0.04, 0.02], RED),
  ],
  mineDetector: detector,
  binoculars: () => [
    ...[-0.032, 0.032].flatMap((x) => [
      can(0.03, 0.11, [-0.26 + x, 0.0, 0.225], PAINT.black),
      can(0.02, 0.114, [-0.26 + x, 0.0, 0.225], PAINT.glass),
    ]),
    box([0.03, 0.03, 0.02], [-0.26, 0.02, 0.225], PAINT.steel),
  ],
  bandolier,
};

export function buildWorn(): { id: WornId; object: Group }[] {
  return Object.entries(PIECES).map(([id, build]) => {
    const object = new Group();
    object.add(...build());
    return { id: id as WornId, object };
  });
}
