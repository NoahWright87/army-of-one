import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { FALLS, FALL_IDS, FALL_SECONDS } from '../../content/soldier-deaths';
import { RAGDOLL_POINTS, Ragdoll, type RagdollPose } from './ragdoll';

/** Roughly how the rig stands. */
function standing(): RagdollPose {
  const at = (x: number, y: number, z: number) => new Vector3(x, y, z);
  const pose: RagdollPose = {
    pelvis: at(-0.1, 0.87, 0),
    chest: at(-0.05, 1.2, 0),
    neck: at(-0.02, 1.42, 0),
    head: at(0, 1.52, 0),
  };
  for (const id of ['pelvis', 'chest', 'head']) {
    pose[`${id}F`] = pose[id]!.clone().add(at(0.1, 0, 0));
    pose[`${id}U`] = pose[id]!.clone().add(at(0, 0.1, 0));
  }
  for (const [s, z] of [
    ['L', -1],
    ['R', 1],
  ] as const) {
    pose[`shoulder${s}`] = at(-0.05, 1.4, 0.17 * z);
    pose[`elbow${s}`] = at(-0.1, 1.14, 0.24 * z);
    pose[`wrist${s}`] = at(0.14, 1.2, 0.18 * z);
    pose[`hip${s}`] = at(-0.1, 0.86, 0.09 * z);
    pose[`knee${s}`] = at(0, 0.48, 0.13 * z);
    pose[`ankle${s}`] = at(-0.07, 0.09, 0.15 * z);
    pose[`toe${s}`] = at(0.07, 0.03, 0.15 * z);
  }
  return pose;
}

describe('the ragdoll', () => {
  it.each(FALL_IDS)('%s: ends up on the ground in one piece, the way it should', (id) => {
    const fall = () => new Ragdoll(standing(), FALLS[id].shoves, FALLS[id].stiff);
    const start = standing();
    const end = fall().run(FALL_SECONDS);
    for (const p of RAGDOLL_POINTS) {
      expect(end[p]!.y, p).toBeGreaterThanOrEqual(0);
      expect(Math.hypot(end[p]!.x, end[p]!.z), p).toBeLessThan(2.4);
    }
    for (const p of ['pelvis', 'chest', 'head']) expect(end[p]!.y, p).toBeLessThan(0.55);
    for (const [a, b] of [
      ['hipL', 'kneeL'],
      ['kneeR', 'ankleR'],
      ['shoulderL', 'elbowL'],
      ['neck', 'head'],
    ] as const) {
      const long = start[a]!.distanceTo(start[b]!);
      expect(Math.abs(end[a]!.distanceTo(end[b]!) - long) / long, `${a}-${b}`).toBeLessThan(0.15);
    }
    if (FALLS[id].way === 'ahead') expect(end.head!.x).toBeGreaterThan(0.3);
    if (FALLS[id].way === 'back') expect(end.head!.x).toBeLessThan(-0.5);
    expect(fall().run(FALL_SECONDS)).toEqual(end);
  });
});
