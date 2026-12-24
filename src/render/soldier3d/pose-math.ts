import { Matrix4, Quaternion, Vector3 } from 'three';
import type { Vec3 } from '../../content/soldier-poses';

export const vec = (v: Vec3): Vector3 => new Vector3(v[0], v[1], v[2]);

/** The rotation whose x axis is `dir`, with y as close to `pole` as it can be. */
export function basis(dir: Vector3, pole: Vector3): Quaternion {
  const x = dir.clone().normalize();
  const z = x.clone().cross(pole);
  if (z.lengthSq() < 1e-8) throw new Error('Pose direction and pole are parallel');
  z.normalize();
  const y = z.clone().cross(x);
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, z));
}

/** The world rotation that carries one (direction, pole) pair onto another. */
export function turn(fromDir: Vector3, fromPole: Vector3, dir: Vector3, pole: Vector3): Quaternion {
  return basis(dir, pole).multiply(basis(fromDir, fromPole).invert());
}

export interface Bend {
  joint: Vector3;
  end: Vector3;
  /** From the straight line out toward the joint: the way a knee or elbow points. */
  out: Vector3;
}

/** Two-bone IK: where the elbow or knee goes. A target out of reach is pulled in to the limit. */
export function bendLimb(
  root: Vector3,
  target: Vector3,
  pole: Vector3,
  upper: number,
  lower: number,
): Bend {
  const line = target.clone().sub(root);
  const reach = Math.min(
    Math.max(line.length(), Math.abs(upper - lower) + 1e-3),
    (upper + lower) * 0.999,
  );
  line.normalize();
  const out = pole.clone().addScaledVector(line, -pole.dot(line));
  if (out.lengthSq() < 1e-8) throw new Error('Limb pole is parallel to the limb');
  out.normalize();
  const along = (upper * upper - lower * lower + reach * reach) / (2 * reach);
  const off = Math.sqrt(Math.max(0, upper * upper - along * along));
  return {
    joint: root.clone().addScaledVector(line, along).addScaledVector(out, off),
    end: root.clone().addScaledVector(line, reach),
    out,
  };
}
