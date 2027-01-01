import { readFileSync } from 'node:fs';
import { PlaneGeometry, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { PAINT_WHITE, paintArmy } from '../../content/army-colors';
import { SOLDIER_ACTION_IDS, actionAt, actionSeconds } from '../../content/soldier-actions';
import {
  OWN_CLIPS,
  SOLDIER_CLIP_IDS,
  frameTimes,
  sheetFrameSize,
} from '../../content/soldier-clips';
import { SOLDIER_LAYERS, SOLDIER_POSES, dropPose } from '../../content/soldier-poses';
import { inkOutline, shrink, flattenMask, type Pixels } from './ink';
import { growLeaves } from './leaves';
import { bendLimb, turn } from './pose-math';

const blank = (size: number): Pixels => ({
  width: size,
  height: size,
  data: new Uint8ClampedArray(size * size * 4),
});

/** What a model file says is in it. */
function contents(name: string): Record<'animations' | 'materials', { name: string }[]> {
  const file = readFileSync(`assets/models/quaternius/${name}.glb`);
  return JSON.parse(file.toString('utf8', 20, 20 + file.readUInt32LE(12))) as never;
}

it('keeps the parts of the guns and helmet apart, so each gets its own paint', () => {
  const names = contents('gear').materials.map((m) => m.name);
  expect(names.sort()).toEqual(['black', 'glass', 'gunmetal', 'shell', 'steel', 'stock']);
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

  it('makes a mask say how much of each pixel is paint', () => {
    const p = blank(1);
    p.data.set([255, 0, 0, 102]);
    flattenMask(p);
    expect([...p.data]).toEqual([102, 0, 0, 255]);
  });
});

it('every pose stacks every layer once', () => {
  for (const pose of Object.values(SOLDIER_POSES))
    expect([...pose.layers].sort()).toEqual([...SOLDIER_LAYERS].sort());
});

it('goes from standing to prone, always downward', () => {
  expect(dropPose(0)).toEqual(SOLDIER_POSES.standing);
  expect(dropPose(1)).toEqual(SOLDIER_POSES.prone);
  let last = Infinity;
  for (let at = 0; at <= 1.001; at += 0.05) {
    const height = dropPose(at).pelvis.at[1];
    expect(height).toBeLessThanOrEqual(last);
    last = height;
  }
});

describe('animations', () => {
  it('lists exactly the clips in the animation files', () => {
    const animations = ['animations', 'climb'].flatMap((n) => contents(n).animations);
    expect(animations.map((a) => a.name).sort()).toEqual(
      SOLDIER_CLIP_IDS.filter((id) => !OWN_CLIPS.includes(id)).sort(),
    );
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

describe('army colors', () => {
  const colors = { primary: 0xff0000, secondary: 0x00ff00, tertiary: 0x0000ff };
  const paint = (pixel: number[], mask: number[]): number[] => {
    const data = Uint8ClampedArray.from(pixel);
    paintArmy(data, Uint8ClampedArray.from(mask), colors);
    return [...data];
  };

  it('paints each slot, keeping light and shade', () => {
    const lit = [PAINT_WHITE, PAINT_WHITE, PAINT_WHITE, 255];
    expect(paint(lit, [255, 0, 0, 255])).toEqual([255, 0, 0, 255]);
    expect(paint(lit, [0, 255, 0, 255])).toEqual([0, 255, 0, 255]);
    expect(paint(lit, [0, 0, 255, 255])).toEqual([0, 0, 255, 255]);
    expect(paint([50, 50, 50, 255], [255, 0, 0, 255])[0]).toBeCloseTo(127, -1);
  });

  it('leaves everything outside the mask alone, and blends its edges', () => {
    expect(paint([200, 154, 116, 255], [0, 0, 0, 255])).toEqual([200, 154, 116, 255]);
    const [r, g] = paint([100, 100, 100, 255], [128, 0, 0, 255]);
    expect(r).toBeGreaterThan(170);
    expect(g).toBeCloseTo(50, -1);
  });
});

describe('actions', () => {
  it('start and end holding the gun normally, magazine in', () => {
    for (const id of SOLDIER_ACTION_IDS)
      for (const at of [0, actionSeconds(id)])
        expect(actionAt(id, at)).toMatchObject({
          back: 0,
          roll: 0,
          hand: { from: 'support' },
          magazine: 'gun',
        });
  });

  it('take the old magazine away before bringing a new one', () => {
    const seen: string[] = [];
    for (let at = 0; at < actionSeconds('reload'); at += 0.02) {
      const { magazine } = actionAt('reload', at);
      if (seen.at(-1) !== magazine) seen.push(magazine);
    }
    expect(seen).toEqual(['gun', 'hand', 'gone', 'hand', 'gun']);
  });
});

describe('ghillie leaves', () => {
  const patch = new PlaneGeometry(1, 1);
  const grow = () => growLeaves(patch, Array.from(patch.index!.array), 200, 3);

  it('are the same every time', () => {
    const points = () => grow().map((l) => Array.from(l.geometry.attributes.position!.array));
    expect(points()).toEqual(points());
  });

  it('use all three army colors, the primary most', () => {
    const count = { primary: 0, secondary: 0, tertiary: 0 };
    for (const { paint, geometry } of grow())
      if ('slot' in paint) count[paint.slot] += geometry.attributes.position!.count;
    expect(count.primary).toBeGreaterThan(count.secondary);
    expect(count.secondary).toBeGreaterThan(count.tertiary);
    expect(count.tertiary).toBeGreaterThan(0);
  });
});
