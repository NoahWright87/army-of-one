/** Ragged leaves for a ghillie suit, grown out of any mesh so they move with it. */
import {
  BufferGeometry,
  Float32BufferAttribute,
  Uint16BufferAttribute,
  Vector3,
  type BufferAttribute,
} from 'three';
import type { Paint } from './gear';

/**
 * The army colors as highlights and lowlights: mostly the primary at three strengths, streaked
 * with the secondary and flecked with the tertiary. Weights add up to 1.
 */
const LEAF_PAINTS: readonly { paint: Paint; weight: number }[] = [
  { paint: { slot: 'primary', light: 0.72 }, weight: 0.22 },
  { paint: { slot: 'primary', light: 1.05 }, weight: 0.26 },
  { paint: { slot: 'primary', light: 1.45 }, weight: 0.2 },
  { paint: { slot: 'secondary', light: 0.8 }, weight: 0.1 },
  { paint: { slot: 'secondary', light: 1.1 }, weight: 0.14 },
  { paint: { slot: 'tertiary', light: 0.95 }, weight: 0.08 },
];

/** The same leaves every time: sprites must not change between renders. */
function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Scatter `count` leaves over some triangles of a mesh, evenly by area. Skinned meshes give each
 * leaf the bones of the spot it grows from.
 */
export function growLeaves(
  source: BufferGeometry,
  tris: readonly number[],
  count: number,
  seed: number,
): { paint: Paint; geometry: BufferGeometry }[] {
  const random = seeded(seed);
  const position = source.attributes.position as BufferAttribute;
  const normal = source.attributes.normal as BufferAttribute;
  const { skinIndex, skinWeight } = source.attributes;
  const [a, b, c, n] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
  const areas: number[] = [];
  let total = 0;
  for (let i = 0; i < tris.length; i += 3) {
    a.fromBufferAttribute(position, tris[i]!);
    b.fromBufferAttribute(position, tris[i + 1]!).sub(a);
    c.fromBufferAttribute(position, tris[i + 2]!).sub(a);
    total += b.cross(c).length();
    areas.push(total);
  }

  const bunches = LEAF_PAINTS.map(({ paint }) => ({
    paint,
    position: [] as number[],
    normal: [] as number[],
    skinIndex: [] as number[],
    skinWeight: [] as number[],
  }));
  for (let leaf = 0; leaf < count; leaf++) {
    // Evenly spaced picks with a little jitter cover better than independent ones.
    const pick = ((leaf + random()) / count) * total;
    const t =
      Math.max(
        0,
        areas.findIndex((area) => area >= pick),
      ) * 3;
    const corner = tris[t]!;
    let [u, w] = [random(), random()];
    if (u + w > 1) [u, w] = [1 - u, 1 - w];
    a.fromBufferAttribute(position, corner);
    b.fromBufferAttribute(position, tris[t + 1]!).sub(a);
    c.fromBufferAttribute(position, tris[t + 2]!).sub(a);
    n.fromBufferAttribute(normal, corner).normalize();
    const root = a.clone().addScaledVector(b, u).addScaledVector(c, w).addScaledVector(n, 0.02);

    const along = new Vector3(random() - 0.5, random() - 0.5, random() - 0.5).cross(n).normalize();
    along.addScaledVector(n, 0.1 + random() * 0.4).normalize();
    const across = along.clone().cross(n).normalize();
    const length = 0.12 + random() * 0.07;
    const width = 0.032 + random() * 0.014;
    const middle = root.clone().addScaledVector(along, length * 0.45);
    const points = [
      root,
      middle.clone().addScaledVector(across, width),
      root.clone().addScaledVector(along, length),
      middle.clone().addScaledVector(across, -width),
    ];
    const face = along.clone().cross(across).normalize();

    let share = random();
    const bunch = bunches[LEAF_PAINTS.findIndex(({ weight }) => (share -= weight) <= 0)]!;
    // Both sides, so a leaf shows whichever way the soldier turns it.
    for (const [order, sign] of [
      [[0, 1, 2, 0, 2, 3], -1],
      [[0, 2, 1, 0, 3, 2], 1],
    ] as const)
      for (const p of order) {
        bunch.position.push(...points[p]!.toArray());
        bunch.normal.push(face.x * sign, face.y * sign, face.z * sign);
        if (skinIndex && skinWeight)
          for (let k = 0; k < 4; k++) {
            bunch.skinIndex.push(skinIndex.getComponent(corner, k));
            bunch.skinWeight.push(skinWeight.getComponent(corner, k));
          }
      }
  }
  return bunches
    .filter((bunch) => bunch.position.length)
    .map((bunch) => {
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new Float32BufferAttribute(bunch.position, 3));
      geometry.setAttribute('normal', new Float32BufferAttribute(bunch.normal, 3));
      if (bunch.skinIndex.length) {
        geometry.setAttribute('skinIndex', new Uint16BufferAttribute(bunch.skinIndex, 4));
        geometry.setAttribute('skinWeight', new Float32BufferAttribute(bunch.skinWeight, 4));
      }
      return { paint: bunch.paint, geometry };
    });
}
