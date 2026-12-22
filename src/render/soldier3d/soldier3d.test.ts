import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { SOLDIER_CLIP_IDS, frameTimes, sheetFrameSize } from '../../content/soldier-clips';
import { SOLDIER_LAYERS, SOLDIER_POSES } from '../../content/soldier-poses';
import { inkOutline, shrink, snapMask, type Pixels } from './ink';
import { bendLimb, turn } from './pose-math';

const blank = (size: number): Pixels => ({
  width: size,
  height: size,
  data: new Uint8ClampedArray(size * size * 4),
});

describe('pose math', () => {
  it('keeps bone lengths and bends toward the pole', () => {
    const root = new Vector3(0, 1, 0);
    const bend = bendLimb(root, new Vector3(0, 0.4, 0), new Vector3(1, 0, 0), 0.4, 0.43);
    expect(bend.joint.distanceTo(root)).toBeCloseTo(0.4);
    expect(bend.joint.distanceTo(bend.end)).toBeCloseTo(0.43);
    expect(bend.end.y).toBeCloseTo(0.4);
    expect(bend.joint.x).toBeGreaterThan(0.1);
  });

  it('pulls an out-of-reach target in rather than stretching the limb', () => {
    const root = new Vector3();
    const bend = bendLimb(root, new Vector3(5, 0, 0), new Vector3(0, 1, 0), 0.3, 0.3);
    expect(bend.joint.distanceTo(root)).toBeCloseTo(0.3);
    expect(bend.end.x).toBeLessThan(0.6);
  });

  it('turns one direction and pole onto another', () => {
    const [x, y, z] = [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)];
    const q = turn(x, y, y, z);
    expect(x.clone().applyQuaternion(q).distanceTo(y)).toBeCloseTo(0);
    expect(y.clone().applyQuaternion(q).distanceTo(z)).toBeCloseTo(0);
  });
});

describe('sprite ink', () => {
  it('outlines outside the shape and leaves the shape alone', () => {
    const p = blank(9);
    p.data.set([200, 100, 50, 255], (4 * 9 + 4) * 4);
    inkOutline(p, 1);
    expect([...p.data.slice((4 * 9 + 4) * 4, (4 * 9 + 4) * 4 + 4)]).toEqual([200, 100, 50, 255]);
    expect(p.data[(4 * 9 + 5) * 4 + 3]).toBe(255);
    expect(p.data[(4 * 9 + 7) * 4 + 3]).toBe(0);
  });

  it('shrinks without darkening edges against transparency', () => {
    const p = blank(2);
    p.data.set([200, 100, 50, 255], 0);
    const small = shrink(p, 2);
    expect([...small.data.slice(0, 3)]).toEqual([200, 100, 50]);
    expect(small.data[3]).toBe(64);
  });

  it('snaps masks to the pure colors the paint code expects', () => {
    const p = blank(2);
    p.data.set([240, 10, 0, 255, 20, 180, 0, 255, 0, 0, 0, 255, 255, 0, 0, 40]);
    snapMask(p);
    expect([...p.data]).toEqual([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255]);
  });
});

it('every pose stacks every layer once', () => {
  for (const pose of Object.values(SOLDIER_POSES))
    expect([...pose.layers].sort()).toEqual([...SOLDIER_LAYERS].sort());
});

describe('animations', () => {
  it('lists exactly the clips in the animation file', () => {
    const file = readFileSync('assets/models/quaternius/animations.glb');
    const header = JSON.parse(file.toString('utf8', 20, 20 + file.readUInt32LE(12))) as {
      animations: { name: string }[];
    };
    expect(header.animations.map((a) => a.name).sort()).toEqual([...SOLDIER_CLIP_IDS].sort());
  });

  it('samples loops without repeating the first frame, and others to the end', () => {
    expect(frameTimes(1, 4, true)).toEqual([0, 0.25, 0.5, 0.75]);
    expect(frameTimes(1, 5, false)).toEqual([0, 0.25, 0.5, 0.75, 1]);
    expect(frameTimes(0.05, 8, false)).toEqual([0, 0.05]);
  });

  it('picks the smallest frame that fits', () => {
    expect(sheetFrameSize(60)).toBe(128);
    expect(sheetFrameSize(65)).toBe(192);
    expect(sheetFrameSize(999)).toBe(384);
  });
});
