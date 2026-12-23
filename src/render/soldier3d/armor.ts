/**
 * The four armors' hard parts and headgear. From straight above, at 32 px, only the outline and
 * the big color blocks survive, so each has one of its own:
 *
 * - light: a beret worn to one side, bare forearms, no pack
 * - medium: a helmet cut away over headphones, and a small pack
 * - heavy: slabs on the shoulders and back, a big ridged helmet, pads on elbows and knees
 * - ghillie: leaves, with no clean edge anywhere
 *
 * Everything is in soldier axes (+x ahead, +y up, +z right), measured from the joint it rides on.
 */
import {
  CylinderGeometry,
  Group,
  LatheGeometry,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  type Mesh,
} from 'three';
import type { ArmorId } from '../../content/soldier-gear';
import { PAINT, box, painted, star, type Paint } from './gear';
import { growLeaves } from './leaves';

const PLATE: Paint = { color: 0x50575a };
const PLATE_EDGE: Paint = { color: 0x737b7d };
const HAIR: Paint = { color: 0x3d2c1e };
const PAD: Paint = { color: 0x34383a };

type Triple = [number, number, number];

function ball(size: Triple, at: Triple, paint: Paint): Mesh {
  const mesh = painted(new SphereGeometry(1, 24, 16), paint);
  mesh.scale.set(...size);
  mesh.position.set(...at);
  return mesh;
}

function group(...parts: Mesh[]): Group {
  const g = new Group();
  g.add(...parts);
  return g;
}

/** A dome, open at the bottom, from (radius, height) pairs. */
function dome(profile: readonly (readonly [number, number])[], paint: Paint): Mesh {
  return painted(
    new LatheGeometry(
      profile.map(([r, y]) => new Vector2(r, y)),
      40,
    ),
    paint,
  );
}

// --- On the head. The origin is a little above the ears. ---

/** Soft, flat, and hanging over the right ear; hair shows on the left. */
export function buildBeret(): Group {
  const cloth = ball([0.15, 0.04, 0.115], [-0.03, 0.085, 0.062], {
    slot: 'secondary',
    light: 0.9,
  });
  cloth.rotation.set(0.42, 0.35, 0);
  // The stiff front, pulled up over the badge.
  const front = ball([0.075, 0.05, 0.085], [0.05, 0.085, -0.02], { slot: 'secondary', light: 1.1 });
  const band = painted(new CylinderGeometry(0.114, 0.117, 0.035, 32, 1, true), PAD);
  band.position.y = 0.045;
  const badge = ball([0.03, 0.03, 0.034], [0.095, 0.115, -0.04], PAINT.patch);
  return group(
    ball([0.12, 0.105, 0.115], [-0.012, 0.015, -0.006], HAIR),
    band,
    cloth,
    front,
    badge,
  );
}

/** Close-fitting and cut high at the sides, with headphones filling the gap. */
export function buildCutaway(): Group {
  const shell = dome(
    [
      [0.138, 0.0],
      [0.14, 0.04],
      [0.126, 0.09],
      [0.092, 0.128],
      [0.05, 0.148],
      [0, 0.154],
    ],
    PAINT.helmet,
  );
  shell.scale.set(1.14, 1, 0.9);
  const cups = [-1, 1].flatMap((side) => {
    const cup = painted(new CylinderGeometry(0.052, 0.058, 0.05, 20), PAD);
    cup.rotation.x = Math.PI / 2;
    cup.position.set(-0.005, 0.01, side * 0.142);
    return [
      cup,
      // A rail above each, to break up the shell.
      box([0.13, 0.016, 0.018], [0, 0.07, side * 0.122], PAINT.webbing),
    ];
  });
  return group(shell, ...cups, box([0.03, 0.05, 0.06], [0.15, 0.06, 0], PAD), star(0.158));
}

/** Half as big again, with three thick ridges and a brow plate. */
export function buildRidged(): Group {
  const shell = dome(
    [
      [0.205, -0.03],
      [0.21, -0.015],
      [0.196, 0.0],
      [0.19, 0.06],
      [0.166, 0.115],
      [0.12, 0.155],
      [0.06, 0.175],
      [0, 0.18],
    ],
    { slot: 'primary', light: 0.7 },
  );
  shell.scale.set(1.06, 1, 0.98);
  const ridges = [-0.085, 0, 0.085].map((z) => {
    const ridge = painted(
      new TorusGeometry(1, 0.13, 8, 28, Math.PI),
      z ? { slot: 'primary', light: 1.1 } : PAINT.patch,
    );
    // Follows the shell from brow to nape, lower toward the sides.
    const reach = Math.sqrt(1 - (z / 0.2) ** 2);
    ridge.scale.set(0.2 * reach, 0.178 * reach, 0.13);
    ridge.position.set(0, 0.004, z);
    return ridge;
  });
  return group(shell, ...ridges, box([0.05, 0.05, 0.13], [0.2, 0, 0], PLATE));
}

/** A hood with no edge to it. */
export function buildHood(): Group {
  const base = ball([0.165, 0.15, 0.15], [-0.015, 0.02, 0], { slot: 'primary', light: 0.55 });
  const top = new SphereGeometry(1, 24, 16);
  top.scale(0.165, 0.15, 0.15).translate(-0.015, 0.02, 0);
  const upper: number[] = [];
  const index = top.index!;
  for (let i = 0; i < index.count; i += 3) {
    const tri = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    if (tri.every((v) => top.attributes.position!.getY(v) > -0.03)) upper.push(...tri);
  }
  return group(base, ...growLeaves(top, upper, 62, 7).map((l) => painted(l.geometry, l.paint)));
}

// --- On the body. ---

export interface Attachment {
  bone: string;
  /** The layer it belongs to: with the trunk and legs, the vest, or the arms. */
  part: 'body' | 'vest' | 'arms';
  armors: readonly ArmorId[];
  object: Group;
}

/** Things strapped to a joint. `side` is -1 for the soldier's left. */
export function buildAttachments(): Attachment[] {
  const list: Attachment[] = [];
  const on = (
    armors: ArmorId[],
    part: Attachment['part'],
    bone: string,
    ...parts: Mesh[]
  ): void => {
    list.push({ armors, part, bone, object: group(...parts) });
  };
  const V = PAINT.vest;
  const W = PAINT.webbing;

  // Medium: a small pack with its straps, a badge on its back (seen when prone) and one on its flap
  // (seen when standing), and pouches in front.
  on(
    ['medium'],
    'vest',
    'spine_03',
    box([0.1, 0.24, 0.25], [-0.19, 0.03, 0], V),
    box([0.104, 0.244, 0.026], [-0.191, 0.03, -0.07], W),
    box([0.104, 0.244, 0.026], [-0.191, 0.03, 0.07], W),
    box([0.01, 0.07, 0.07], [-0.243, 0.05, 0], PAINT.patch),
    box([0.05, 0.01, 0.07], [-0.2, 0.152, 0], PAINT.patch),
    ...[-0.1, 0, 0.1].map((z) => box([0.06, 0.1, 0.08], [0.16, -0.04, z], W)),
  );

  // Light: flat pockets, nothing on the back but a badge.
  on(
    ['light'],
    'vest',
    'spine_03',
    ...[-0.09, 0.09].flatMap((z) => [
      box([0.035, 0.09, 0.1], [0.15, -0.05, z], W),
      box([0.04, 0.02, 0.105], [0.152, 0, z], V),
      box([0.03, 0.1, 0.09], [-0.148, -0.08, z], W),
    ]),
    box([0.012, 0.06, 0.09], [-0.142, 0.06, 0], PAINT.patch),
  );

  // Heavy: slabs front and back, a high collar, and a roll of kit across the shoulders.
  const collar = painted(new TorusGeometry(0.14, 0.04, 10, 28), PLATE_EDGE);
  collar.rotation.x = Math.PI / 2;
  collar.scale.set(1, 1.15, 1.6);
  collar.position.set(-0.01, 0.2, 0);
  on(
    ['heavy'],
    'vest',
    'spine_03',
    box([0.11, 0.4, 0.4], [-0.2, 0.0, 0], PLATE),
    box([0.03, 0.3, 0.3], [-0.262, 0.0, 0], PLATE_EDGE),
    box([0.035, 0.06, 0.32], [-0.263, 0.1, 0], W),
    box([0.012, 0.08, 0.1], [-0.281, 0, 0], PAINT.patch),
    box([0.1, 0.34, 0.36], [0.17, -0.02, 0], PLATE),
    box([0.03, 0.24, 0.26], [0.228, -0.03, 0], PLATE_EDGE),
    ...[-0.12, 0, 0.12].map((z) => box([0.06, 0.1, 0.09], [0.24, -0.16, z], W)),
    collar,
  );
  for (const side of [-1, 1] as const) {
    const s = side < 0 ? 'l' : 'r';
    // Two overlapping plates over each shoulder, wider than the body.
    on(
      ['heavy'],
      'arms',
      `upperarm_${s}`,
      ball([0.15, 0.1, 0.12], [0, 0.035, side * 0.02], PLATE_EDGE),
      ball([0.138, 0.09, 0.11], [0, 0.02, side * 0.115], PLATE),
      box([0.17, 0.024, 0.032], [0, 0.098, side * 0.105], PAINT.webbing),
    );
    on(['heavy'], 'arms', `lowerarm_${s}`, ball([0.07, 0.068, 0.085], [-0.03, 0, 0], PAD));
    on(
      ['heavy'],
      'arms',
      `lowerarm_${s}`,
      box([0.07, 0.085, 0.13], [-0.025, 0, side * 0.14], PLATE),
    );
    on(['heavy'], 'body', `calf_${s}`, ball([0.075, 0.095, 0.08], [0.045, 0.01, 0], PAD));
    on(['heavy'], 'body', `thigh_${s}`, box([0.07, 0.2, 0.13], [0.07, -0.2, side * 0.01], PLATE));
    on(['heavy'], 'body', `calf_${s}`, box([0.06, 0.2, 0.11], [0.05, -0.2, 0], PLATE));
  }
  return list;
}
